// Messages exchanged with backend/server.js. Commands are validated in backend/protocol.js.
export const MAX_TASK_LENGTH = 2000;

export type RunStatus =
  | "running" | "paused" | "waiting" | "takeover" | "stopping"
  | "completed" | "incomplete" | "stopped" | "failed";
export type BrowserState = "ready" | "restarting" | "failed";
export type Stage = "navigating" | "reading" | "acting" | "verifying";
export type Decision = "approve" | "skip" | "takeover";
export type ListStatus = "loading" | "ready" | "failed";

export interface LoginField { id: string; kind: "username" | "password" | "code" | "text"; label: string; required: boolean }
export interface LoginRequest {
  kind: "login"; runId: string; loginId: string; origin: string; fields: LoginField[];
  choices: { id: string; label: string; username: string }[]; error?: string;
}
export interface ConfirmRequest {
  kind: "confirm"; runId: string; actionId: string; description: string; origin: string; risk: string; confidence: string;
}
export type Pending = LoginRequest | ConfirmRequest;

export interface StepEntry { id: string; action: string; status: "running" | "done" | "failed" | "skipped"; detail: string }
export interface Confidence { level: string; risk: string }
export interface Memory { pagesVisited: string[]; keyFacts: string[] }
export interface RunSummary { actions: string[]; pages: string[]; facts: string[] }

type EventBase = { runId: string; seq: number; at: number };
export type RunEvent = EventBase & (
  | { kind: "task" | "message" | "plan" | "thinking"; content: string }
  | { kind: "error"; message: string }
  | { kind: "stage"; stage: Stage }
  | ({ kind: "confidence" } & Confidence)
  | ({ kind: "memory" } & Memory)
  | { kind: "correction" | "takeover"; reason: string }
  | { kind: "partial"; data: string; url: string }
  | ({ kind: "summary" } & RunSummary)
  | ({ kind: "action" } & StepEntry)
  | { kind: "decision"; actionId: string; decision: Decision }
);

export interface RunRecord {
  id: string; instruction: string; startedAt: string; endedAt: string | null; outcome: string | null;
  steps: StepEntry[]; summary: RunSummary | null;
}
export interface Macro { id: string; title: string; prompt: string }
export interface SavedLogin { id: string; origin: string; label: string; username: string; fields: string[] }
export interface Target { text: string; bbox: { x: number; y: number; width: number; height: number } }
export interface Frame {
  image: string; url: string; generation: number; elements: Target[];
  tabs: { title: string; url: string }[]; activeTabIndex: number;
}
export interface Snapshot {
  epoch: string; seq: number; browser: { state: BrowserState; generation: number };
  run: { id: string; goal: string; status: RunStatus } | null; pending: Pending | null; events: RunEvent[];
}

export type ServerMessage =
  | ({ type: "snapshot" } & Snapshot)
  | ({ type: "run_event" } & RunEvent)
  | { type: "run_status"; runId: string; goal: string; status: RunStatus; pending: Pending | null }
  | { type: "browser_state"; state: BrowserState; generation: number; tabCrashed?: boolean }
  | ({ type: "screenshot" } & Frame)
  | { type: "run_history"; status: ListStatus; runs: RunRecord[]; error?: string }
  | { type: "macros_list"; status: ListStatus; macros: Macro[]; error?: string }
  | { type: "vault_list"; status: ListStatus; credentials: SavedLogin[] }
  | { type: "ack"; requestId: string; runId?: string }
  | { type: "rejected"; requestId?: string; message: string }
  | { type: "pong" };

const FINISHED: RunStatus[] = ["completed", "incomplete", "stopped", "failed"];
export const isFinished = (status: RunStatus) => FINISHED.includes(status);

export function hostOf(url: string) {
  try { return new URL(url).host.replace(/^www\./, "") || url; } catch { return url; }
}
