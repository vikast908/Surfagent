"use client";

import React, { createContext, useContext, useState, useEffect, useCallback, useRef, ReactNode } from "react";
import { ChatMessage, StepEntry, SavedCredential } from "@/components/ChatPanel";
import { useWebSocket } from "@/hooks/useWebSocket";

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
  handleSendMessage: (content: string) => void;
  handleCredentialSubmit: (creds: Record<string, string>) => void;
  handleClearChat: () => void;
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

function playNotificationSound() {
  try {
    const ctx = new AudioContext();
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.connect(gain);
    gain.connect(ctx.destination);
    osc.frequency.value = 800;
    osc.type = "sine";
    gain.gain.value = 0.08;
    gain.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + 0.3);
    osc.start(ctx.currentTime);
    osc.stop(ctx.currentTime + 0.3);
  } catch { /* ignore */ }
}

function playTickSound() {
  try {
    const ctx = new AudioContext();
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.connect(gain);
    gain.connect(ctx.destination);
    osc.frequency.value = 1200;
    osc.type = "sine";
    gain.gain.value = 0.02;
    gain.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + 0.05);
    osc.start(ctx.currentTime);
    osc.stop(ctx.currentTime + 0.05);
  } catch { /* ignore */ }
}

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
  const prevConnectionRef = useRef<string>("connecting");

  const wsUrl = process.env.NEXT_PUBLIC_WS_URL || "ws://localhost:8080";
  const { isConnected, connectionState, send, on } = useWebSocket(wsUrl);

  useEffect(() => { setMessages(loadMessages()); }, []);
  useEffect(() => { if (messages.length > 0) saveMessages(messages); }, [messages]);

  useEffect(() => {
    if (prevConnectionRef.current === "reconnecting" && connectionState === "connected") {
      setToast("Reconnected");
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
      setScreenshot(data.image as string); 
      setCurrentUrl(data.url as string); 
      if (data.tabs) setTabs(data.tabs as TabInfo[]);
      if (typeof data.activeTabIndex === "number") setActiveTabIndex(data.activeTabIndex);
      if (data.elements) setElements(data.elements as InteractiveElement[]);
    });
    on("agent_message", (data: Record<string, unknown>) => {
      const currentSteps = stepsRef.current;
      const content = data.content as string;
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
      const label = (data.detail as string) || (data.action as string);
      const status = data.status as StepEntry["status"];
      if (status === "done") playTickSound();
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
        setCurrentAction(""); setIsManualMode(false);
        setSteps((prev) => {
          const next = prev.map((s) => s.status === "running" ? { ...s, status: status === "error" ? "failed" as const : "done" as const } : s);
          stepsRef.current = next;
          return next;
        });
        if (status === "completed") { playNotificationSound(); setToast("Task completed"); }
        if (status === "error") { playNotificationSound(); setToast("Task failed"); }
        if (status !== "idle") setCurrentGoal("");
      }
    });
    on("error", (data: Record<string, unknown>) => addErrorMessage(data.message as string));
    on("thinking", (data: Record<string, unknown>) => {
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
  }, [on, addAgentMessage, addErrorMessage]);

  useEffect(() => {
    if (isConnected) {
      send("vault_list", {});
      send("macros_list", {});
    }
  }, [isConnected, send]);

  const handleSendMessage = useCallback((content: string) => {
    if (agentStatus === "running" || agentStatus === "paused" || agentStatus === "takeover") send("control", { action: "stop" });
    setSteps([]); stepsRef.current = []; setIsManualMode(false); setCurrentGoal(content); setCredentialRequest(null);
    setMessages((prev) => [...prev, { id: genId(), role: "user", content, timestamp: new Date() }]);
    setTimeout(() => { send("task", { instruction: content }); setAgentStatus("running"); setCurrentAction("Starting task..."); }, 300);
  }, [send, agentStatus]);

  const handleCredentialSubmit = useCallback((creds: Record<string, string>) => {
    send("credentials", creds); setCredentialRequest(null);
    addAgentMessage("Credentials received. Filling the form...");
  }, [send, addAgentMessage]);

  const handleClearChat = useCallback(() => {
    setMessages([]); setSteps([]); stepsRef.current = []; setCurrentAction(""); setCurrentGoal(""); setCredentialRequest(null);
    localStorage.removeItem("surfagent_messages");
  }, []);

  const handlePause = useCallback(() => { send("control", { action: "pause" }); setAgentStatus("paused"); }, [send]);
  const handleResume = useCallback(() => { send("control", { action: "resume" }); setIsManualMode(false); setAgentStatus("running"); }, [send]);
  const handleStop = useCallback(() => { send("control", { action: "stop" }); setAgentStatus("idle"); setCurrentAction(""); setSteps([]); stepsRef.current = []; setIsManualMode(false); setCurrentGoal(""); setCredentialRequest(null); }, [send]);
  const handleToggleManual = useCallback(() => { send("control", { action: "takeover" }); setIsManualMode(true); setAgentStatus("takeover"); setCurrentAction("Manual control"); }, [send]);
  const handleHandBack = useCallback(() => { send("control", { action: "handback" }); setIsManualMode(false); setAgentStatus("running"); }, [send]);
  const handleBrowserClick = useCallback((x: number, y: number) => send("browser_action", { action: "click", x, y }), [send]);
  const handleBrowserScroll = useCallback((deltaY: number) => send("browser_action", { action: "scroll", deltaY }), [send]);
  const handleBrowserType = useCallback((text: string) => send("browser_action", { action: "type", text }), [send]);
  const handleBrowserKeyPress = useCallback((key: string) => send("browser_action", { action: "press", key }), [send]);
  const handleNavigate = useCallback((url: string) => send("browser_action", { action: "navigate", url }), [send]);
  const handleSwitchTab = useCallback((index: number) => {
    send("browser_action", { action: "switch_tab", index });
  }, [send]);

  const handleRestartBrowser = useCallback(() => { send("control", { action: "restart_browser" }); setAgentStatus("idle"); setScreenshot(null); setCurrentUrl(""); setCurrentAction(""); setSteps([]); setIsManualMode(false); setCurrentGoal(""); setCredentialRequest(null); }, [send]);

  const handleExportLog = useCallback(() => {
    const data = { messages, goal: currentGoal, timestamp: new Date().toISOString() };
    const blob = new Blob([JSON.stringify(data, null, 2)], { type: "application/json" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a"); a.href = url; a.download = `surfagent-session-${Date.now()}.json`; a.click();
    URL.revokeObjectURL(url);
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
    handleSendMessage, handleCredentialSubmit, handleClearChat, handlePause, handleResume,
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
