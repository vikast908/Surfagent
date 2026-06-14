"use client";

import React, { createContext, useContext, useState, useEffect, useCallback, useRef, ReactNode } from "react";
import { ChatMessage, StepEntry, SavedCredential } from "@/components/ChatPanel";
import { useWebSocket } from "@/hooks/useWebSocket";
import { track, T } from "@/lib/telemetry";

export type AgentStatus = "idle" | "running" | "paused" | "error" | "completed" | "takeover";

export interface TabInfo {
  title: string;
  url: string;
}

export interface Macro {
  id: string;
  title: string;
  prompt: string;
}

export interface InteractiveElement {
  text: string;
  bbox: { x: number; y: number; width: number; height: number; };
}

export type Theme = "dark" | "light";
export interface Confidence { level: "high" | "medium" | "low" | string; risk: string; }
export interface AgentMemory { pagesVisited: string[]; keyFacts: string[]; }
export type AgentStage = "navigating" | "reading" | "acting" | "verifying";
export interface AgentSummary { actions: string[]; pages: string[]; facts: string[]; }
export interface PartialResult { data: string; url?: string }
export interface ConfirmActionRequest { description: string; risk: string; confidence: string; }
export interface RunStep { action: string; status: string; detail: string; }
export interface RunRecord { id: string; instruction: string; startedAt: string; endedAt: string | null; outcome: string | null; steps: RunStep[]; summary: AgentSummary | null; }
export type ActionDecision = "approve" | "skip" | "takeover";

interface AgentContextType {
  messages: ChatMessage[];
  steps: StepEntry[];
  screenshot: string | null;
  currentUrl: string;
  tabs: TabInfo[];
  activeTabIndex: number;
  elements: InteractiveElement[];
  currentAction: string;
  agentStatus: AgentStatus;
  isManualMode: boolean;
  currentGoal: string;
  credentialRequest: { fields: string[] } | null;
  savedCredentials: SavedCredential[];
  macros: Macro[];
  isConnected: boolean;
  connectionState: string;
  toast: string | null;
  setToast: (msg: string | null) => void;
  soundEnabled: boolean;
  setSoundEnabled: (on: boolean) => void;
  theme: Theme;
  setTheme: (t: Theme) => void;
  currentPlan: string;
  confidence: Confidence | null;
  memory: AgentMemory | null;
  isStalled: boolean;
  isRestarting: boolean;
  stage: AgentStage | null;
  partialResults: PartialResult[];
  selfCorrection: string | null;
  summary: AgentSummary | null;
  runHistory: RunRecord[];
  confirmAction: ConfirmActionRequest | null;
  provideActionDecision: (decision: ActionDecision) => void;
  pendingTask: string | null;
  confirmPendingTask: () => void;
  cancelPendingTask: () => void;
  reconnect: () => void;
  handleSendMessage: (content: string) => void;
  handleCredentialSubmit: (creds: Record<string, string>) => void;
  handleClearChat: () => void;
  undoClearChat: () => void;
  handlePause: () => void;
  handleResume: () => void;
  handleStop: () => void;
  handleToggleManual: () => void;
  handleHandBack: () => void;
  handleBrowserClick: (x: number, y: number) => void;
  handleBrowserScroll: (deltaY: number) => void;
  handleBrowserType: (text: string) => void;
  handleBrowserKeyPress: (key: string) => void;
  handleNavigate: (url: string) => void;
  handleSwitchTab: (index: number) => void;
  handleRestartBrowser: () => void;
  handleExportLog: () => void;
  handleVaultSave: (domain: string, user: string, pass: string, editingId: string | null) => void;
  handleVaultDelete: (id: string) => void;
  handleMacroSave: (title: string, prompt: string) => void;
  handleMacroDelete: (id: string) => void;
  setCredentialRequest: (req: { fields: string[] } | null) => void;
  setCurrentGoal: (goal: string) => void;
  send: (type: string, payload?: Record<string, unknown>) => void;
}

const AgentContext = createContext<AgentContextType | undefined>(undefined);

function genId() { return Math.random().toString(36).slice(2, 10); }

function loadMessages(): ChatMessage[] {
  if (typeof window === "undefined") return [];
  try {
    const raw = localStorage.getItem("surfagent_messages");
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return (parsed as ChatMessage[]).map((m: ChatMessage) => ({ ...m, timestamp: new Date(m.timestamp) }));
  } catch { return []; }
}

function saveMessages(msgs: ChatMessage[]) {
  try { localStorage.setItem("surfagent_messages", JSON.stringify(msgs.slice(-100))); } catch { /* ignore */ }
}

// One shared AudioContext reused for every tone. Creating a new context per
// sound (the old approach) leaks contexts and silently dies once the browser's
// ~6-context limit is hit, killing audio mid-task.
let _audioCtx: AudioContext | null = null;
function getAudioCtx(): AudioContext | null {
  if (typeof window === "undefined") return null;
  try {
    const Ctor = window.AudioContext || (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (!Ctor) return null;
    if (!_audioCtx) _audioCtx = new Ctor();
    if (_audioCtx.state === "suspended") void _audioCtx.resume();
    return _audioCtx;
  } catch { return null; }
}

function playTone(freq: number, gainVal: number, duration: number) {
  const ctx = getAudioCtx();
  if (!ctx) return;
  try {
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.connect(gain);
    gain.connect(ctx.destination);
    osc.frequency.value = freq;
    osc.type = "sine";
    gain.gain.value = gainVal;
    gain.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + duration);
    osc.start(ctx.currentTime);
    osc.stop(ctx.currentTime + duration);
  } catch { /* ignore */ }
}

const playNotificationSound = () => playTone(800, 0.08, 0.3);
const playTickSound = () => playTone(1200, 0.02, 0.05);

export function AgentProvider({ children }: { children: ReactNode }) {
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [steps, setSteps] = useState<StepEntry[]>([]);
  const stepsRef = useRef<StepEntry[]>([]);
  const [screenshot, setScreenshot] = useState<string | null>(null);
  const [currentUrl, setCurrentUrl] = useState("");
  const [tabs, setTabs] = useState<TabInfo[]>([]);
  const [activeTabIndex, setActiveTabIndex] = useState(0);
  const [elements, setElements] = useState<InteractiveElement[]>([]);
  const [currentAction, setCurrentAction] = useState("");
  const [agentStatus, setAgentStatus] = useState<AgentStatus>("idle");
  const [isManualMode, setIsManualMode] = useState(false);
  const [currentGoal, setCurrentGoal] = useState("");
  const [credentialRequest, setCredentialRequest] = useState<{ fields: string[] } | null>(null);
  const [savedCredentials, setSavedCredentials] = useState<SavedCredential[]>([]);
  const [macros, setMacros] = useState<Macro[]>([]);
  const [toast, setToast] = useState<string | null>(null);
  const [soundEnabled, setSoundEnabledState] = useState(true);
  const soundEnabledRef = useRef(true);
  const [theme, setThemeState] = useState<Theme>("dark");
  const [currentPlan, setCurrentPlan] = useState("");
  const [confidence, setConfidence] = useState<Confidence | null>(null);
  const [memory, setMemory] = useState<AgentMemory | null>(null);
  const [pendingTask, setPendingTask] = useState<string | null>(null);
  const [isStalled, setIsStalled] = useState(false);
  const [isRestarting, setIsRestarting] = useState(false);
  const [stage, setStage] = useState<AgentStage | null>(null);
  const [partialResults, setPartialResults] = useState<PartialResult[]>([]);
  const [selfCorrection, setSelfCorrection] = useState<string | null>(null);
  const [summary, setSummary] = useState<AgentSummary | null>(null);
  const [runHistory, setRunHistory] = useState<RunRecord[]>([]);
  const [confirmAction, setConfirmAction] = useState<ConfirmActionRequest | null>(null);
  const selfCorrectTimer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const lastActivityRef = useRef<number>(0);
  const stalledRef = useRef(false);
  const clearedBufferRef = useRef<ChatMessage[] | null>(null);
  const prevConnectionRef = useRef<string>("connecting");

  const wsUrl = process.env.NEXT_PUBLIC_WS_URL || "ws://localhost:8080";
  const { isConnected, connectionState, send, on, reconnect } = useWebSocket(wsUrl);
  const handleReconnect = useCallback(() => { track(T.reconnect); reconnect(); }, [reconnect]);

  // Sound preference — persisted, read by WebSocket callbacks via a ref.
  useEffect(() => {
    const saved = typeof window !== "undefined" ? localStorage.getItem("surfagent_sound") : null;
    const enabled = saved !== "off";
    setSoundEnabledState(enabled);
    soundEnabledRef.current = enabled;
  }, []);
  const setSoundEnabled = useCallback((enabled: boolean) => {
    setSoundEnabledState(enabled);
    soundEnabledRef.current = enabled;
    try { localStorage.setItem("surfagent_sound", enabled ? "on" : "off"); } catch { /* ignore */ }
  }, []);

  // Theme — read persisted value (the no-FOUC script already applied it to <html>)
  useEffect(() => {
    const saved = typeof window !== "undefined" ? localStorage.getItem("surfagent_theme") : null;
    if (saved === "light" || saved === "dark") setThemeState(saved);
  }, []);
  const setTheme = useCallback((t: Theme) => {
    setThemeState(t);
    if (typeof document !== "undefined") document.documentElement.setAttribute("data-theme", t);
    try { localStorage.setItem("surfagent_theme", t); } catch { /* ignore */ }
  }, []);

  useEffect(() => { setMessages(loadMessages()); }, []);
  useEffect(() => { if (messages.length > 0) saveMessages(messages); }, [messages]);

  useEffect(() => {
    const prev = prevConnectionRef.current;
    if (prev === "reconnecting" && connectionState === "connected") {
      setToast("Reconnected");
      track(T.connectionRestored);
    }
    if (prev !== "disconnected" && connectionState === "disconnected") {
      track(T.connectionLost);
    }
    prevConnectionRef.current = connectionState;
  }, [connectionState]);

  const addAgentMessage = useCallback((content: string) => {
    setMessages((prev) => [...prev, { id: genId(), role: "agent", content, timestamp: new Date() }]);
  }, []);
  const addErrorMessage = useCallback((content: string) => {
    setMessages((prev) => [...prev, { id: genId(), role: "error", content, timestamp: new Date() }]);
  }, []);

  useEffect(() => {
    on("screenshot", (data: Record<string, unknown>) => {
      lastActivityRef.current = Date.now();
      setIsRestarting(false);
      setScreenshot(data.image as string);
      setCurrentUrl(data.url as string); 
      if (data.tabs) setTabs(data.tabs as TabInfo[]);
      if (typeof data.activeTabIndex === "number") setActiveTabIndex(data.activeTabIndex);
      if (data.elements) setElements(data.elements as InteractiveElement[]);
    });
    on("agent_message", (data: Record<string, unknown>) => {
      lastActivityRef.current = Date.now();
      const currentSteps = stepsRef.current;
      const content = data.content as string;
      // Route the per-step plan into the Plan layer instead of the chat stream.
      if (typeof content === "string" && content.startsWith("**Plan:** ")) {
        setCurrentPlan(content.replace("**Plan:** ", ""));
        return;
      }
      if (currentSteps.length > 0) {
        const finalized = currentSteps.map((s) => s.status === "running" ? { ...s, status: "done" as const } : s);
        setMessages((msgs) => [...msgs, { id: genId(), role: "agent", content, timestamp: new Date(), steps: finalized }]);
        setSteps([]);
        stepsRef.current = [];
      } else {
        setMessages((msgs) => [...msgs, { id: genId(), role: "agent", content, timestamp: new Date() }]);
      }
    });
    on("action", (data: Record<string, unknown>) => {
      lastActivityRef.current = Date.now();
      const label = (data.detail as string) || (data.action as string);
      const status = data.status as StepEntry["status"];
      if (status === "done" && soundEnabledRef.current) playTickSound();
      setCurrentAction(label);
      setSteps((prev) => {
        let next;
        if (status !== "running") {
          const last = prev.findLastIndex((s) => s.status === "running");
          if (last >= 0) { next = [...prev]; next[last] = { ...next[last], status, detail: data.detail as string }; }
        }
        if (!next) {
          const updated = prev.map((s) => s.status === "running" && s.label.startsWith("Planning step") ? { ...s, status: "done" as const } : s);
          next = [...updated, { id: genId(), label, status }];
        }
        stepsRef.current = next;
        return next;
      });
    });
    on("status", (data: Record<string, unknown>) => {
      const status = data.status as AgentStatus;
      setAgentStatus(status);
      if (status === "completed" || status === "error" || status === "idle") {
        setCurrentAction(""); setIsManualMode(false); setCurrentPlan(""); setConfidence(null);
        setStage(null); setConfirmAction(null); setSelfCorrection(null);
        setSteps((prev) => {
          const next = prev.map((s) => s.status === "running" ? { ...s, status: status === "error" ? "failed" as const : "done" as const } : s);
          stepsRef.current = next;
          return next;
        });
        if (status === "completed") { if (soundEnabledRef.current) playNotificationSound(); setToast("Task completed"); track(T.taskComplete); }
        if (status === "error") { if (soundEnabledRef.current) playNotificationSound(); setToast("Task failed"); track(T.taskError); }
        if (status !== "idle") setCurrentGoal("");
      }
    });
    on("error", (data: Record<string, unknown>) => addErrorMessage(data.message as string));
    on("thinking", (data: Record<string, unknown>) => {
      lastActivityRef.current = Date.now();
      const content = data.content as string;
      setCurrentAction(content);
      setSteps((prev) => {
        const updated = prev.map((s) => s.status === "running" && s.label.startsWith("Planning step") ? { ...s, status: "done" as const } : s);
        const next = [...updated, { id: genId(), label: content, status: "running" as const }];
        stepsRef.current = next;
        return next;
      });
    });
    on("takeover_ready", () => {
      setAgentStatus("takeover"); setIsManualMode(true);
      setCurrentAction("Manual control");
      addAgentMessage("Blocker detected! Click directly on the browser to resolve it. Click \"Hand Back\" when done.");
    });
    on("login_detected", (data: Record<string, unknown>) => {
      setCredentialRequest({ fields: data.fields as string[] });
      addAgentMessage("Login form detected. Enter your credentials below.");
    });
    on("vault_list", (data: Record<string, unknown>) => {
      setSavedCredentials((data.credentials as SavedCredential[]) || []);
    });
    on("macros_list", (data: Record<string, unknown>) => {
      setMacros((data.macros as Macro[]) || []);
    });
    on("confidence", (data: Record<string, unknown>) => {
      setConfidence({ level: (data.level as string) || "medium", risk: (data.risk as string) || "" });
    });
    on("memory", (data: Record<string, unknown>) => {
      setMemory({
        pagesVisited: (data.pagesVisited as string[]) || [],
        keyFacts: (data.keyFacts as string[]) || [],
      });
    });
    on("stage", (data: Record<string, unknown>) => {
      lastActivityRef.current = Date.now();
      setStage((data.stage as AgentStage) || null);
    });
    on("self_correction", (data: Record<string, unknown>) => {
      lastActivityRef.current = Date.now();
      setSelfCorrection((data.reason as string) || null);
      if (selfCorrectTimer.current) clearTimeout(selfCorrectTimer.current);
      selfCorrectTimer.current = setTimeout(() => setSelfCorrection(null), 6000);
      track(T.selfCorrection);
    });
    on("partial_result", (data: Record<string, unknown>) => {
      lastActivityRef.current = Date.now();
      setPartialResults((prev) => [...prev, { data: data.data as string, url: data.url as string | undefined }]);
    });
    on("summary", (data: Record<string, unknown>) => {
      setSummary({
        actions: (data.actions as string[]) || [],
        pages: (data.pages as string[]) || [],
        facts: (data.facts as string[]) || [],
      });
    });
    on("run_history", (data: Record<string, unknown>) => {
      setRunHistory((data.runs as RunRecord[]) || []);
    });
    on("confirm_action", (data: Record<string, unknown>) => {
      setConfirmAction({
        description: data.description as string,
        risk: (data.risk as string) || "",
        confidence: (data.confidence as string) || "low",
      });
      track(T.confirmActionShown);
    });
  }, [on, addAgentMessage, addErrorMessage]);

  useEffect(() => {
    if (isConnected) {
      send("vault_list", {});
      send("macros_list", {});
    }
  }, [isConnected, send]);

  // Latency threshold — if the agent goes quiet mid-run (no screenshot/step/message
  // for 12s), surface "still working" so silence never reads as a freeze.
  useEffect(() => {
    if (agentStatus !== "running" || isManualMode) {
      stalledRef.current = false; setIsStalled(false); return;
    }
    lastActivityRef.current = Date.now();
    stalledRef.current = false; setIsStalled(false);
    const STALL_MS = 12000;
    const iv = setInterval(() => {
      const idle = Date.now() - lastActivityRef.current;
      const stalled = idle > STALL_MS;
      if (stalled !== stalledRef.current) {
        stalledRef.current = stalled;
        setIsStalled(stalled);
        if (stalled) track(T.taskStall, { idleMs: idle });
      }
    }, 2000);
    return () => clearInterval(iv);
  }, [agentStatus, isManualMode]);

  const dispatchTask = useCallback((content: string, replacing: boolean) => {
    if (replacing) send("control", { action: "stop" });
    setSteps([]); stepsRef.current = []; setIsManualMode(false); setCurrentGoal(content); setCredentialRequest(null);
    setCurrentPlan(""); setConfidence(null); setMemory(null);
    setStage(null); setPartialResults([]); setSummary(null); setSelfCorrection(null); setConfirmAction(null);
    setMessages((prev) => [...prev, { id: genId(), role: "user", content, timestamp: new Date() }]);
    const fire = () => { send("task", { instruction: content }); setAgentStatus("running"); setCurrentAction("Starting task..."); lastActivityRef.current = Date.now(); track(T.taskSubmit, { replacing }); };
    // Only delay when we just told the backend to stop a running task.
    if (replacing) setTimeout(fire, 300); else fire();
  }, [send]);

  const handleSendMessage = useCallback((content: string) => {
    const active = agentStatus === "running" || agentStatus === "paused" || agentStatus === "takeover";
    // Don't silently kill an in-flight task — ask first (error prevention).
    if (active) { setPendingTask(content); return; }
    dispatchTask(content, false);
  }, [agentStatus, dispatchTask]);

  const confirmPendingTask = useCallback(() => {
    if (pendingTask) { track(T.taskReplaceConfirm); dispatchTask(pendingTask, true); setPendingTask(null); }
  }, [pendingTask, dispatchTask]);
  const cancelPendingTask = useCallback(() => setPendingTask(null), []);

  const provideActionDecision = useCallback((decision: ActionDecision) => {
    send("action_decision", { decision });
    setConfirmAction(null);
    track(T.actionDecision, { decision });
  }, [send]);

  const handleCredentialSubmit = useCallback((creds: Record<string, string>) => {
    send("credentials", creds); setCredentialRequest(null);
    addAgentMessage("Credentials received. Filling the form...");
    track(T.credentialSubmit);
  }, [send, addAgentMessage]);

  const handleClearChat = useCallback(() => {
    setMessages((prev) => { clearedBufferRef.current = prev.length ? prev : null; return []; });
    setSteps([]); stepsRef.current = []; setCurrentAction(""); setCurrentGoal(""); setCredentialRequest(null);
    setCurrentPlan(""); setConfidence(null); setMemory(null);
    setStage(null); setPartialResults([]); setSummary(null); setSelfCorrection(null); setConfirmAction(null);
    try { localStorage.removeItem("surfagent_messages"); } catch { /* ignore */ }
    track(T.clearChat);
  }, []);

  // Soft-undo — restore the snapshot taken at clear time (paired with the "Undo" toast).
  const undoClearChat = useCallback(() => {
    const buf = clearedBufferRef.current;
    if (!buf || buf.length === 0) return;
    setMessages(buf);
    saveMessages(buf);
    clearedBufferRef.current = null;
    track(T.clearChatUndo);
  }, []);

  const handlePause = useCallback(() => { send("control", { action: "pause" }); setAgentStatus("paused"); track(T.pause); }, [send]);
  const handleResume = useCallback(() => { send("control", { action: "resume" }); setIsManualMode(false); setAgentStatus("running"); track(T.resume); }, [send]);
  const handleStop = useCallback(() => { send("control", { action: "stop" }); setAgentStatus("idle"); setCurrentAction(""); setSteps([]); stepsRef.current = []; setIsManualMode(false); setCurrentGoal(""); setCredentialRequest(null); setCurrentPlan(""); setConfidence(null); setStage(null); setConfirmAction(null); setSelfCorrection(null); setPartialResults([]); setSummary(null); track(T.stop); }, [send]);
  const handleToggleManual = useCallback(() => { send("control", { action: "takeover" }); setIsManualMode(true); setAgentStatus("takeover"); setCurrentAction("Manual control"); track(T.takeover); }, [send]);
  const handleHandBack = useCallback(() => { send("control", { action: "handback" }); setIsManualMode(false); setAgentStatus("running"); track(T.handback); }, [send]);
  const handleBrowserClick = useCallback((x: number, y: number) => { send("browser_action", { action: "click", x, y }); track(T.manualClick); }, [send]);
  const handleBrowserScroll = useCallback((deltaY: number) => send("browser_action", { action: "scroll", deltaY }), [send]);
  const handleBrowserType = useCallback((text: string) => send("browser_action", { action: "type", text }), [send]);
  const handleBrowserKeyPress = useCallback((key: string) => send("browser_action", { action: "press", key }), [send]);
  const handleNavigate = useCallback((url: string) => { send("browser_action", { action: "navigate", url }); track(T.navigate); }, [send]);
  const handleSwitchTab = useCallback((index: number) => {
    send("browser_action", { action: "switch_tab", index }); track(T.switchTab);
  }, [send]);

  // Restart keeps the last frame frozen (dimmed by BrowserView) until a fresh
  // screenshot arrives — never blank the workspace (perceived-performance rule).
  const handleRestartBrowser = useCallback(() => { send("control", { action: "restart_browser" }); setIsRestarting(true); setAgentStatus("idle"); setCurrentAction(""); setSteps([]); stepsRef.current = []; setIsManualMode(false); setCurrentGoal(""); setCredentialRequest(null); setCurrentPlan(""); setConfidence(null); setMemory(null); setStage(null); setPartialResults([]); setSummary(null); setSelfCorrection(null); setConfirmAction(null); track(T.restartBrowser); }, [send]);

  const handleExportLog = useCallback(() => {
    const data = { messages, goal: currentGoal, timestamp: new Date().toISOString() };
    const blob = new Blob([JSON.stringify(data, null, 2)], { type: "application/json" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a"); a.href = url; a.download = `surfagent-session-${Date.now()}.json`; a.click();
    URL.revokeObjectURL(url);
    track(T.exportLog, { count: messages.length });
  }, [messages, currentGoal]);

  const handleVaultSave = useCallback((domain: string, user: string, pass: string, editingId: string | null) => {
    if (editingId) send("vault_delete", { id: editingId });
    send("vault_save", { domain, label: domain, fields: { username: user, password: pass } });
  }, [send]);

  const handleVaultDelete = useCallback((id: string) => {
    send("vault_delete", { id });
  }, [send]);

  const handleMacroSave = useCallback((title: string, prompt: string) => {
    send("macro_save", { title, prompt });
  }, [send]);

  const handleMacroDelete = useCallback((id: string) => {
    send("macro_delete", { id });
  }, [send]);

  // Escape to hand back
  useEffect(() => {
    const handler = (e: KeyboardEvent) => {
      if (e.key === "Escape" && isManualMode && (e.target as HTMLElement)?.tagName !== "INPUT") {
        handleHandBack();
      }
    };
    window.addEventListener("keydown", handler);
    return () => window.removeEventListener("keydown", handler);
  }, [isManualMode, handleHandBack]);

  const value = {
    messages, steps, screenshot, currentUrl, tabs, activeTabIndex, elements, currentAction, agentStatus, isManualMode, currentGoal,
    credentialRequest, savedCredentials, macros, isConnected, connectionState, toast, setToast,
    soundEnabled, setSoundEnabled, theme, setTheme, currentPlan, confidence, memory,
    isStalled, isRestarting,
    stage, partialResults, selfCorrection, summary, runHistory, confirmAction, provideActionDecision,
    pendingTask, confirmPendingTask, cancelPendingTask, reconnect: handleReconnect,
    handleSendMessage, handleCredentialSubmit, handleClearChat, undoClearChat, handlePause, handleResume,
    handleStop, handleToggleManual, handleHandBack, handleBrowserClick, handleBrowserScroll,
    handleBrowserType, handleBrowserKeyPress, handleNavigate, handleSwitchTab, handleRestartBrowser,
    handleExportLog, handleVaultSave, handleVaultDelete, handleMacroSave, handleMacroDelete, 
    setCredentialRequest, setCurrentGoal, send
  };

  return <AgentContext.Provider value={value}>{children}</AgentContext.Provider>;
}

export function useAgent() {
  const context = useContext(AgentContext);
  if (context === undefined) {
    throw new Error("useAgent must be used within an AgentProvider");
  }
  return context;
}
