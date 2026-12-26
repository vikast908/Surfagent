import { nameStep } from "./plainSteps";
import { isFinished } from "./protocol";
import type { Confidence, ConfirmRequest, Memory, Pending, RunEvent, RunStatus, RunSummary, ServerMessage, Snapshot, Stage, StepEntry } from "./protocol";

const MAX_MESSAGES = 100;

export interface ChatMessage {
  id: string;
  role: "user" | "agent" | "plan" | "data" | "error";
  content: string;
  at: number;
  url?: string;
  steps?: StepEntry[];
}

export interface RunView {
  id: string;
  goal: string;
  status: RunStatus;
  pending: Pending | null;
  steps: StepEntry[];
  plan: string;
  activity: string;
  stage: Stage | null;
  confidence: Confidence | null;
  memory: Memory | null;
  correction: string;
  takeoverReason: string;
  // The step the user was asked to approve, until the agent moves on to another one.
  asked: ConfirmRequest | null;
  summary: RunSummary | null;
  lastEventAt: number;
}

export interface AgentState {
  epoch: string;
  lastSeq: number;
  finishedRunId: string;
  messages: ChatMessage[];
  cleared: ChatMessage[] | null;
  run: RunView | null;
}

export type AgentAction =
  | Extract<ServerMessage, { type: "run_event" | "run_status" }>
  | ({ type: "snapshot" } & Snapshot)
  | { type: "restore"; saved: Pick<AgentState, "epoch" | "lastSeq" | "finishedRunId" | "messages"> }
  | { type: "clear" }
  | { type: "undo_clear" };

export const initialState: AgentState = { epoch: "", lastSeq: 0, finishedRunId: "", messages: [], cleared: null, run: null };

export const OUTCOME: Partial<Record<RunStatus, string>> = {
  completed: "Task completed.",
  incomplete: "Task not finished.",
  stopped: "Task stopped.",
  failed: "The task ended because of an error.",
};

const newRun = (id: string, goal: string): RunView => ({
  id, goal, status: "running", pending: null, steps: [], plan: "", activity: "Starting…", stage: null, confidence: null,
  memory: null, correction: "", takeoverReason: "", asked: null, summary: null, lastEventAt: Date.now(),
});

function toMessage(event: RunEvent): ChatMessage | null {
  const base = { id: `${event.runId}-${event.seq}`, at: event.at };
  switch (event.kind) {
    case "task": return { ...base, role: "user", content: event.content };
    case "message": return { ...base, role: "agent", content: event.content };
    case "plan": return { ...base, role: "plan", content: event.content };
    case "error": return { ...base, role: "error", content: event.message };
    case "partial": return { ...base, role: "data", content: event.data, url: event.url };
    default: return null;
  }
}

function updateRun(run: RunView, event: RunEvent): RunView {
  const next = { ...run, lastEventAt: event.at };
  switch (event.kind) {
    case "thinking": return { ...next, activity: event.content };
    case "stage": return { ...next, stage: event.stage };
    case "plan": return { ...next, plan: event.content, correction: "", asked: null };
    case "confidence": return { ...next, confidence: { level: event.level, risk: event.risk } };
    case "memory": return { ...next, memory: { pagesVisited: event.pagesVisited, keyFacts: event.keyFacts } };
    case "correction": return { ...next, correction: event.reason };
    case "takeover": return { ...next, takeoverReason: nameStep(event.reason, run.asked) };
    case "summary": return { ...next, summary: { actions: event.actions, pages: event.pages, facts: event.facts } };
    case "action": {
      const step = { id: event.id, action: event.action, status: event.status, detail: (event.id === run.asked?.actionId ? nameStep(event.detail, run.asked) : event.detail) };
      const known = run.steps.some((s) => s.id === step.id);
      return {
        ...next,
        asked: event.id === run.asked?.actionId ? run.asked : null,
        activity: step.status === "running" ? step.detail : next.activity,
        steps: known ? run.steps.map((s) => (s.id === step.id ? step : s)) : [...run.steps, step],
      };
    }
    default: return next;
  }
}

function applyEvent(state: AgentState, event: RunEvent): AgentState {
  const run = state.run?.id === event.runId ? state.run : event.kind === "task" ? newRun(event.runId, event.content) : null;
  if (!run) return state;
  const message = event.seq > state.lastSeq ? toMessage(event) : null;
  return {
    ...state,
    lastSeq: Math.max(state.lastSeq, event.seq),
    run: updateRun(run, event),
    messages: message ? [...state.messages, message].slice(-MAX_MESSAGES) : state.messages,
  };
}

function applyStatus(state: AgentState, runId: string, goal: string, status: RunStatus, pending: Pending | null): AgentState {
  const run = { ...(state.run?.id === runId ? state.run : newRun(runId, goal)), status, pending };
  if (status !== "takeover") run.takeoverReason = "";
  if (pending?.kind === "confirm") run.asked = pending;
  if (!isFinished(status)) return { ...state, run };
  run.steps = run.steps.map((s) => (s.status === "running" ? { ...s, status: "failed" } : s));
  if (state.finishedRunId === runId) return { ...state, run };
  const end: ChatMessage = {
    id: `${runId}-end`, role: status === "failed" ? "error" : "agent", content: OUTCOME[status]!, at: Date.now(), steps: run.steps,
  };
  return { ...state, run, finishedRunId: runId, messages: [...state.messages, end].slice(-MAX_MESSAGES) };
}

export function agentReducer(state: AgentState, action: AgentAction): AgentState {
  switch (action.type) {
    case "restore": return { ...state, ...action.saved };
    case "clear": return { ...state, cleared: state.messages, messages: [] };
    // Messages that arrived after clearing stay below the restored ones.
    case "undo_clear":
      return state.cleared
        ? { ...state, messages: [...state.cleared, ...state.messages].slice(-MAX_MESSAGES), cleared: null }
        : state;
    case "run_event": return applyEvent(state, action);
    case "run_status": return applyStatus(state, action.runId, action.goal, action.status, action.pending);
    case "snapshot": {
      const { run, events, pending, epoch } = action;
      const base = { ...state, epoch, lastSeq: epoch === state.epoch ? state.lastSeq : 0, run: run && newRun(run.id, run.goal) };
      if (!run) return base;
      return applyStatus(events.reduce(applyEvent, base), run.id, run.goal, run.status, pending);
    }
  }
}

export function parseSaved(raw: string | null) {
  try {
    const saved = JSON.parse(raw || "");
    if (typeof saved.epoch !== "string" || !Number.isFinite(saved.lastSeq) || !Array.isArray(saved.messages)) return null;
    const messages = (saved.messages as ChatMessage[]).filter((m) => typeof m?.id === "string" && typeof m.content === "string" && Number.isFinite(m.at));
    return { epoch: saved.epoch as string, lastSeq: saved.lastSeq as number, finishedRunId: String(saved.finishedRunId || ""), messages };
  } catch {
    return null;
  }
}
