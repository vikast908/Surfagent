"use client";

import { createContext, useCallback, useContext, useEffect, useMemo, useReducer, useRef, useState } from "react";
import type { ReactNode } from "react";
import { useWebSocket } from "@/hooks/useWebSocket";
import { isFinished } from "@/lib/protocol";
import type { BrowserState, Decision, Frame, ListStatus, Macro, RunRecord, SavedLogin, ServerMessage } from "@/lib/protocol";
import { agentReducer, initialState, parseSaved } from "@/lib/runState";
import { playDone, playTick } from "@/lib/sound";
import { readStored, writeStored } from "@/lib/storage";
import { T, track } from "@/lib/telemetry";

export type Theme = "auto" | "light" | "dark";
export type ControlAction = "pause" | "resume" | "stop" | "takeover" | "handback" | "restart_browser" | "clear_session";
export type BrowserInput =
  | { action: "navigate"; url: string }
  | { action: "click"; x: number; y: number }
  | { action: "scroll"; deltaY: number; x?: number; y?: number }
  | { action: "type"; text: string }
  | { action: "press"; key: string }
  | { action: "switch_tab"; index: number };
interface Stored<Item> { status: ListStatus; items: Item[] }

const CHAT_KEY = "surfagent_chat";
const STALL_MS = 12000;
const CONTROL_EVENTS: Record<ControlAction, string> = {
  pause: T.pause, resume: T.resume, stop: T.stop, takeover: T.takeover, handback: T.handback,
  restart_browser: T.restartBrowser, clear_session: T.clearSession,
};

function useAgentState() {
  const [state, dispatch] = useReducer(agentReducer, initialState);
  const [restored, setRestored] = useState(false);
  const [frame, setFrame] = useState<Frame | null>(null);
  const [browser, setBrowser] = useState<{ state: BrowserState; generation: number }>({ state: "ready", generation: 0 });
  const [history, setHistory] = useState<Stored<RunRecord>>({ status: "loading", items: [] });
  const [macros, setMacros] = useState<Stored<Macro>>({ status: "loading", items: [] });
  const [logins, setLogins] = useState<Stored<SavedLogin>>({ status: "loading", items: [] });
  const [notice, setNotice] = useState<string | null>(null);
  const [busy, setBusy] = useState<ControlAction | "task" | null>(null);
  const [idleControl, setIdleControl] = useState(false);
  const [isStalled, setIsStalled] = useState(false);
  const [soundEnabled, setSoundEnabled] = useState(true);
  const [theme, setTheme] = useState<Theme>("auto");
  const [systemDark, setSystemDark] = useState(false);
  const isDark = theme === "dark" || (theme === "auto" && systemDark);

  const { connectionState, request, reconnect, pair, pairError, dismissPairError } = useWebSocket(useCallback((message: ServerMessage) => {
    switch (message.type) {
      case "snapshot":
        dispatch(message);
        setBrowser(message.browser);
        break;
      case "run_event":
      case "run_status":
        dispatch(message);
        break;
      case "browser_state":
        setBrowser({ state: message.state, generation: message.generation });
        if (message.tabCrashed) setNotice("A browser tab crashed and was closed. The other tabs are still open.");
        break;
      case "screenshot":
        setFrame((current) => (current && message.generation < current.generation ? current : message));
        break;
      case "run_history": setHistory({ status: message.status, items: message.runs }); break;
      case "macros_list": setMacros({ status: message.status, items: message.macros }); break;
      case "vault_list": setLogins({ status: message.status, items: message.credentials }); break;
    }
  }, []));

  const { run, messages, epoch, lastSeq, finishedRunId } = state;
  const isConnected = connectionState === "connected";
  const isActive = Boolean(run && !isFinished(run.status));
  const isManualMode = isActive ? run!.status === "takeover" : idleControl;

  // ── Saved preferences and chat ─────────────────────────────────────
  useEffect(() => {
    const saved = parseSaved(readStored(CHAT_KEY));
    if (saved) dispatch({ type: "restore", saved });
    setSoundEnabled(readStored("surfagent_sound") !== "off");
    const savedTheme = readStored("surfagent_theme");
    if (savedTheme === "light" || savedTheme === "dark") setTheme(savedTheme);
    setRestored(true);
    const system = window.matchMedia("(prefers-color-scheme: dark)");
    const follow = () => setSystemDark(system.matches);
    follow();
    system.addEventListener("change", follow);
    return () => system.removeEventListener("change", follow);
  }, []);
  useEffect(() => {
    if (restored) writeStored(CHAT_KEY, JSON.stringify({ epoch, lastSeq, finishedRunId, messages }));
  }, [restored, epoch, lastSeq, finishedRunId, messages]);
  useEffect(() => {
    if (restored) writeStored("surfagent_sound", soundEnabled ? "on" : "off");
  }, [restored, soundEnabled]);
  useEffect(() => {
    if (!restored) return;
    document.documentElement.setAttribute("data-theme", isDark ? "dark" : "light");
    writeStored("surfagent_theme", theme);
    const channels = getComputedStyle(document.documentElement).getPropertyValue("--bg").trim();
    document.querySelector('meta[name="theme-color"]')?.setAttribute("content", `rgb(${channels.split(" ").join(",")})`);
  }, [restored, theme, isDark]);

  // ── Connection ─────────────────────────────────────────────────────
  const wasConnected = useRef(false);
  useEffect(() => {
    if (isConnected) {
      if (wasConnected.current) track(T.connectionRestored);
      wasConnected.current = true;
      setNotice(null);
      request("macros_list").catch(() => {});
      request("vault_list").catch(() => {});
    } else if (wasConnected.current) {
      track(T.connectionLost);
    }
  }, [isConnected, request]);

  // ── Run feedback ───────────────────────────────────────────────────
  const status = run?.status;
  const pendingKind = run?.pending?.kind;
  const previous = useRef<{ id?: string; status?: string }>({});
  useEffect(() => {
    const before = previous.current;
    previous.current = { id: run?.id, status };
    if (before.id !== run?.id || before.status === status || !status) return;
    if (isFinished(status)) {
      track(status === "completed" ? T.taskComplete : T.taskEnded, { outcome: status });
      if (soundEnabled) playDone();
    }
    if (status === "waiting" || status === "takeover") {
      if (pendingKind === "confirm") track(T.confirmActionShown);
      if (soundEnabled) playTick();
    }
  }, [run?.id, status, pendingKind, soundEnabled]);

  // Only agent events count as progress. Screenshots keep arriving during a stall.
  const lastEventAt = run?.lastEventAt ?? 0;
  useEffect(() => {
    setIsStalled(false);
    if (status !== "running") return;
    const timer = setTimeout(() => {
      setIsStalled(true);
      track(T.taskStall);
    }, STALL_MS);
    return () => clearTimeout(timer);
  }, [status, lastEventAt]);

  // ── Commands ───────────────────────────────────────────────────────
  const attempt = useCallback(async (work: Promise<unknown>) => {
    try {
      await work;
      setNotice(null);
      return true;
    } catch (err) {
      setNotice((err as Error).message);
      return false;
    }
  }, []);

  const startTask = useCallback(async (instruction: string, replace = false) => {
    setBusy("task");
    setIdleControl(false);
    const ok = await attempt(request("task", { instruction, replace }));
    setBusy(null);
    if (ok) track(T.taskSubmit, { replace });
    return ok;
  }, [attempt, request]);

  const runId = isActive ? run!.id : undefined;
  const control = useCallback(async (action: ControlAction) => {
    setBusy(action);
    const ok = await attempt(request("control", { action, runId }));
    setBusy(null);
    if (!ok) return false;
    track(CONTROL_EVENTS[action]);
    if (!runId) setIdleControl(action === "takeover");
    return true;
  }, [attempt, request, runId]);

  const sendInput = useCallback((input: BrowserInput) => attempt(request("browser_action", { ...input })), [attempt, request]);

  const pending = run?.pending ?? null;
  const decide = useCallback((decision: Decision) => {
    if (pending?.kind !== "confirm") return;
    track(T.actionDecision, { decision });
    void attempt(request("action_decision", { runId: pending.runId, actionId: pending.actionId, decision }));
  }, [attempt, request, pending]);

  // These reject with a readable message so the form that sent them can show it.
  const submitLogin = useCallback(async (fields: { id: string; value: string }[], save: boolean) => {
    if (pending?.kind !== "login") return;
    await request("credentials", { runId: pending.runId, loginId: pending.loginId, fields, save });
    track(T.credentialSubmit);
  }, [request, pending]);
  const chooseLogin = useCallback(async (credentialId: string) => {
    if (pending?.kind !== "login") return;
    await request("credential_choice", { runId: pending.runId, loginId: pending.loginId, credentialId });
    track(T.credentialSubmit);
  }, [request, pending]);

  const clearChat = useCallback(() => { dispatch({ type: "clear" }); track(T.clearChat); }, []);
  const undoClearChat = useCallback(() => { dispatch({ type: "undo_clear" }); track(T.clearChatUndo); }, []);

  const exportChat = useCallback(() => {
    const data = { goal: run?.goal ?? "", exportedAt: new Date().toISOString(), messages };
    const url = URL.createObjectURL(new Blob([JSON.stringify(data, null, 2)], { type: "application/json" }));
    const link = document.createElement("a");
    link.href = url;
    link.download = `surfagent-session-${Date.now()}.json`;
    link.click();
    URL.revokeObjectURL(url);
    track(T.exportLog, { count: messages.length });
  }, [messages, run?.goal]);

  return useMemo(() => ({
    run, messages, frame, browser, history, macros, logins, notice, setNotice, busy, isActive, isManualMode, isStalled,
    connectionState, isConnected, reconnect, pair, pairError, dismissPairError, request, soundEnabled, setSoundEnabled, theme, isDark, setTheme,
    startTask, control, sendInput, decide, submitLogin, chooseLogin, clearChat, undoClearChat, exportChat,
  }), [
    run, messages, frame, browser, history, macros, logins, notice, busy, isActive, isManualMode, isStalled,
    connectionState, isConnected, reconnect, pair, pairError, dismissPairError, request, soundEnabled, theme, isDark,
    startTask, control, sendInput, decide, submitLogin, chooseLogin, clearChat, undoClearChat, exportChat,
  ]);
}

const AgentContext = createContext<ReturnType<typeof useAgentState> | null>(null);

export function AgentProvider({ children }: { children: ReactNode }) {
  return <AgentContext.Provider value={useAgentState()}>{children}</AgentContext.Provider>;
}

export function useAgent() {
  const context = useContext(AgentContext);
  if (!context) throw new Error("useAgent must be used within an AgentProvider");
  return context;
}
