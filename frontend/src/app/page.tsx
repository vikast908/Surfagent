"use client";

import { useState, useEffect, useCallback, useRef } from "react";
import ChatPanel, { ChatMessage, StepEntry } from "@/components/ChatPanel";
import BrowserView from "@/components/BrowserView";
import { useWebSocket } from "@/hooks/useWebSocket";

type AgentStatus = "idle" | "running" | "paused" | "error" | "completed" | "takeover";

function genId() { return Math.random().toString(36).slice(2, 10); }

// Persist messages to localStorage
function loadMessages(): ChatMessage[] {
  if (typeof window === "undefined") return [];
  try {
    const raw = localStorage.getItem("surfagent_messages");
    if (!raw) return [];
    return JSON.parse(raw).map((m: any) => ({ ...m, timestamp: new Date(m.timestamp) }));
  } catch { return []; }
}
function saveMessages(msgs: ChatMessage[]) {
  try { localStorage.setItem("surfagent_messages", JSON.stringify(msgs.slice(-100))); } catch { /* ignore */ }
}

// Play a subtle notification sound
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
  } catch { /* ignore if AudioContext unavailable */ }
}

// Toast notification component
function Toast({ message, onDone }: { message: string; onDone: () => void }) {
  const [exiting, setExiting] = useState(false);
  useEffect(() => {
    const t = setTimeout(() => setExiting(true), 2500);
    const t2 = setTimeout(onDone, 2800);
    return () => { clearTimeout(t); clearTimeout(t2); };
  }, [onDone]);
  return (
    <div className={`fixed top-4 left-1/2 -translate-x-1/2 z-50 px-4 py-2 rounded-lg bg-bg-elevated border border-border-subtle text-sm text-text-primary shadow-lg ${exiting ? "toast-exit" : "toast-enter"}`}>
      {message}
    </div>
  );
}

export default function Home() {
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [steps, setSteps] = useState<StepEntry[]>([]);
  const stepsRef = useRef<StepEntry[]>([]);
  const [screenshot, setScreenshot] = useState<string | null>(null);
  const [currentUrl, setCurrentUrl] = useState("");
  const [currentAction, setCurrentAction] = useState("");
  const [agentStatus, setAgentStatus] = useState<AgentStatus>("idle");
  const [isManualMode, setIsManualMode] = useState(false);
  const [currentGoal, setCurrentGoal] = useState("");
  const [credentialRequest, setCredentialRequest] = useState<{ fields: string[] } | null>(null);
  const [chatWidth, setChatWidth] = useState(460);
  const [toast, setToast] = useState<string | null>(null);
  const prevConnectionRef = useRef<string>("connecting");
  const isDragging = useRef(false);

  const wsUrl = process.env.NEXT_PUBLIC_WS_URL || "ws://localhost:8080";
  const { isConnected, connectionState, send, on } = useWebSocket(wsUrl);

  // Load persisted messages on mount
  useEffect(() => { setMessages(loadMessages()); }, []);
  // Save messages on change
  useEffect(() => { if (messages.length > 0) saveMessages(messages); }, [messages]);

  // Reconnection toast
  useEffect(() => {
    if (prevConnectionRef.current === "reconnecting" && connectionState === "connected") {
      setToast("Reconnected");
    }
    prevConnectionRef.current = connectionState;
  }, [connectionState]);

  // Load persisted chat width
  useEffect(() => {
    const saved = localStorage.getItem("surfagent_chatwidth");
    if (saved) setChatWidth(Math.max(340, Math.min(700, parseInt(saved))));
  }, []);

  const addAgentMessage = useCallback((content: string) => {
    setMessages((prev) => [...prev, { id: genId(), role: "agent", content, timestamp: new Date() }]);
  }, []);
  const addErrorMessage = useCallback((content: string) => {
    setMessages((prev) => [...prev, { id: genId(), role: "error", content, timestamp: new Date() }]);
  }, []);

  useEffect(() => {
    on("screenshot", (data: { image: string; url: string }) => { setScreenshot(data.image); setCurrentUrl(data.url); });
    on("agent_message", (data: { content: string }) => {
      // Read steps from ref (avoids nesting setMessages inside setSteps which causes duplicates)
      const currentSteps = stepsRef.current;
      if (currentSteps.length > 0) {
        const finalized = currentSteps.map((s) => s.status === "running" ? { ...s, status: "done" as const } : s);
        setMessages((msgs) => [...msgs, { id: genId(), role: "agent", content: data.content, timestamp: new Date(), steps: finalized }]);
        setSteps([]);
        stepsRef.current = [];
      } else {
        setMessages((msgs) => [...msgs, { id: genId(), role: "agent", content: data.content, timestamp: new Date() }]);
      }
    });
    on("action", (data: { action: string; status: string; detail?: string }) => {
      const label = data.detail || data.action;
      const status = data.status as StepEntry["status"];
      setCurrentAction(label);
      setSteps((prev) => {
        let next;
        if (status !== "running") {
          const last = prev.findLastIndex((s) => s.status === "running");
          if (last >= 0) { next = [...prev]; next[last] = { ...next[last], status, detail: data.detail }; }
        }
        if (!next) {
          const updated = prev.map((s) => s.status === "running" && s.label.startsWith("Planning step") ? { ...s, status: "done" as const } : s);
          next = [...updated, { id: genId(), label, status }];
        }
        stepsRef.current = next;
        return next;
      });
    });
    on("status", (data: { status: AgentStatus }) => {
      setAgentStatus(data.status);
      if (data.status === "completed" || data.status === "error" || data.status === "idle") {
        setCurrentAction(""); setIsManualMode(false);
        setSteps((prev) => {
          const next = prev.map((s) => s.status === "running" ? { ...s, status: data.status === "error" ? "failed" as const : "done" as const } : s);
          stepsRef.current = next;
          return next;
        });
        if (data.status === "completed") { playNotificationSound(); setToast("Task completed"); }
        if (data.status === "error") { playNotificationSound(); setToast("Task failed"); }
        if (data.status !== "idle") setCurrentGoal("");
      }
    });
    on("error", (data: { message: string }) => addErrorMessage(data.message));
    on("thinking", (data: { content: string }) => {
      setCurrentAction(data.content);
      setSteps((prev) => {
        const updated = prev.map((s) => s.status === "running" && s.label.startsWith("Planning step") ? { ...s, status: "done" as const } : s);
        const next = [...updated, { id: genId(), label: data.content, status: "running" as const }];
        stepsRef.current = next;
        return next;
      });
    });
    on("takeover_ready", () => {
      setAgentStatus("takeover"); setIsManualMode(true);
      setCurrentAction("Manual control");
      addAgentMessage("Blocker detected! Click directly on the browser to resolve it. Click \"Hand Back\" when done.");
    });
    on("login_detected", (data: { fields: string[] }) => {
      setCredentialRequest({ fields: data.fields });
      addAgentMessage("Login form detected. Enter your credentials below.");
    });
  }, [on, addAgentMessage, addErrorMessage]);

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
  const handleRestartBrowser = useCallback(() => { send("control", { action: "restart_browser" }); setAgentStatus("idle"); setScreenshot(null); setCurrentUrl(""); setCurrentAction(""); setSteps([]); setIsManualMode(false); setCurrentGoal(""); setCredentialRequest(null); }, [send]);

  const handleExportLog = useCallback(() => {
    const data = { messages, goal: currentGoal, timestamp: new Date().toISOString() };
    const blob = new Blob([JSON.stringify(data, null, 2)], { type: "application/json" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a"); a.href = url; a.download = `surfagent-session-${Date.now()}.json`; a.click();
    URL.revokeObjectURL(url);
  }, [messages, currentGoal]);

  // Keyboard shortcut: Escape to hand back
  useEffect(() => {
    const handler = (e: KeyboardEvent) => {
      if (e.key === "Escape" && isManualMode && (e.target as HTMLElement)?.tagName !== "INPUT") {
        handleHandBack();
      }
    };
    window.addEventListener("keydown", handler);
    return () => window.removeEventListener("keydown", handler);
  }, [isManualMode, handleHandBack]);

  // Resizable panel drag
  const handleDragStart = useCallback((e: React.MouseEvent) => {
    e.preventDefault();
    isDragging.current = true;
    const startX = e.clientX;
    const startW = chatWidth;
    const onMove = (e: MouseEvent) => {
      if (!isDragging.current) return;
      const newW = Math.max(340, Math.min(700, startW + (e.clientX - startX)));
      setChatWidth(newW);
    };
    const onUp = () => {
      isDragging.current = false;
      localStorage.setItem("surfagent_chatwidth", String(chatWidth));
      window.removeEventListener("mousemove", onMove);
      window.removeEventListener("mouseup", onUp);
    };
    window.addEventListener("mousemove", onMove);
    window.addEventListener("mouseup", onUp);
  }, [chatWidth]);

  const statusLabel = isManualMode ? "Manual" :
    connectionState === "reconnecting" ? "Reconnecting..." :
    connectionState !== "connected" ? (connectionState === "disconnected" ? "Disconnected" : "Connecting...") :
    agentStatus === "idle" ? "Ready" : agentStatus === "running" ? "Running" :
    agentStatus === "paused" ? "Paused" : agentStatus === "completed" ? "Done" : "Error";

  const statusColor = isManualMode ? "bg-warning" :
    agentStatus === "running" ? "bg-accent animate-pulse" : agentStatus === "paused" ? "bg-warning" :
    agentStatus === "completed" ? "bg-success" : agentStatus === "error" ? "bg-error" :
    isConnected ? "bg-text-muted" : "bg-error";

  return (
    <div className="h-screen flex bg-bg overflow-hidden">
      {toast && <Toast message={toast} onDone={() => setToast(null)} />}

      {/* Left — Chat (resizable) */}
      <div style={{ width: chatWidth }} className="flex-shrink-0 bg-bg-surface flex flex-col">
        <div className="flex items-center gap-2.5 px-5 py-2.5 border-b border-border-subtle">
          <div className="w-6 h-6 rounded-lg bg-accent/10 border border-accent/20 flex items-center justify-center">
            <svg className="w-3.5 h-3.5 text-accent" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
              <path strokeLinecap="round" strokeLinejoin="round" d="M21 12a9 9 0 01-9 9m9-9a9 9 0 00-9-9m9 9H3m9 9a9 9 0 01-9-9m9 9c1.657 0 3-4.03 3-9s-1.343-9-3-9m0 18c-1.657 0-3-4.03-3-9s1.343-9 3-9" />
            </svg>
          </div>
          <span className="text-sm font-bold text-text-primary">SurfAgent</span>
          {currentGoal && (
            <>
              <span className="text-text-muted">·</span>
              <span className="text-xs text-text-secondary truncate flex-1">{currentGoal}</span>
            </>
          )}
          <div className="flex items-center gap-1.5 ml-auto flex-shrink-0">
            <div className={`w-1.5 h-1.5 rounded-full ${statusColor}`} />
            <span className="text-[11px] text-text-muted">{statusLabel}</span>
          </div>
        </div>

        <ChatPanel
          messages={messages} steps={steps}
          onSendMessage={handleSendMessage} onClearChat={handleClearChat} onExportLog={handleExportLog}
          isConnected={isConnected} isRunning={agentStatus === "running"} agentStatus={agentStatus}
          credentialRequest={credentialRequest} onCredentialSubmit={handleCredentialSubmit}
        />
      </div>

      {/* Resize handle */}
      <div onMouseDown={handleDragStart} className="w-1 resize-handle bg-border-subtle hover:bg-accent/30 transition-colors flex-shrink-0" />

      {/* Right — Browser */}
      <div className="flex-1 p-2 min-w-0 bg-bg">
        <BrowserView
          screenshot={screenshot} currentUrl={currentUrl}
          isConnected={isConnected} connectionState={connectionState}
          currentAction={currentAction} agentStatus={agentStatus} isManualMode={isManualMode}
          onBrowserClick={handleBrowserClick} onBrowserScroll={handleBrowserScroll} onBrowserType={handleBrowserType} onBrowserKeyPress={handleBrowserKeyPress}
          onToggleManual={handleToggleManual} onHandBack={handleHandBack} onNavigate={handleNavigate}
          onPause={handlePause} onResume={handleResume} onStop={handleStop} onRestartBrowser={handleRestartBrowser}
        />
      </div>
    </div>
  );
}
