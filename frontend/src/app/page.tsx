"use client";

import { useState, useEffect, useCallback, useRef } from "react";
import ChatPanel, { ChatMessage, StepEntry, SavedCredential } from "@/components/ChatPanel";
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
  const [savedCredentials, setSavedCredentials] = useState<SavedCredential[]>([]);
  const [showSettings, setShowSettings] = useState(false);
  const [showAddCred, setShowAddCred] = useState(false);
  const [newCredDomain, setNewCredDomain] = useState("");
  const [newCredUser, setNewCredUser] = useState("");
  const [newCredPass, setNewCredPass] = useState("");
  const [editingCredId, setEditingCredId] = useState<string | null>(null);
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
    on("vault_list", (data: { credentials: SavedCredential[] }) => {
      setSavedCredentials(data.credentials || []);
    });
  }, [on, addAgentMessage, addErrorMessage]);

  // Request saved credentials on connect
  useEffect(() => {
    if (isConnected) send("vault_list", {});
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

  const handleDeleteCredential = useCallback((id: string) => {
    send("vault_delete", { id });
  }, [send]);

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
      <div style={{ width: chatWidth }} className="flex-shrink-0 bg-bg-surface flex flex-col min-h-0">
        <div className="flex items-center gap-2 px-4 py-2.5 border-b border-border-subtle">
          <div className="w-6 h-6 rounded-lg bg-accent/10 border border-accent/20 flex items-center justify-center flex-shrink-0">
            <svg className="w-3.5 h-3.5 text-accent" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
              <path strokeLinecap="round" strokeLinejoin="round" d="M21 12a9 9 0 01-9 9m9-9a9 9 0 00-9-9m9 9H3m9 9a9 9 0 01-9-9m9 9c1.657 0 3-4.03 3-9s-1.343-9-3-9m0 18c-1.657 0-3-4.03-3-9s1.343-9 3-9" />
            </svg>
          </div>
          <span className="text-sm font-bold text-text-primary">SurfAgent</span>
          {currentGoal && (
            <>
              <span className="text-text-muted">·</span>
              <span className="text-[10px] text-text-secondary truncate">{currentGoal}</span>
            </>
          )}

          <div className="flex items-center gap-1 ml-auto flex-shrink-0">
            <div className={`w-1.5 h-1.5 rounded-full ${statusColor}`} />
            <span className="text-[10px] text-text-muted mr-1">{statusLabel}</span>

            {/* New Chat */}
            <button onClick={handleClearChat} title="New Chat"
              style={{ padding: "4px 8px", fontSize: 10, fontWeight: 600, borderRadius: 5, background: "rgba(79,70,229,0.15)", color: "#6366F1", border: "1px solid rgba(79,70,229,0.3)", cursor: "pointer" }}>
              + New
            </button>

            {/* Settings — toggle credential manager */}
            <button onClick={() => setShowSettings(!showSettings)} title="Settings"
              style={{ padding: "4px 6px", borderRadius: 5, background: showSettings ? "rgba(79,70,229,0.2)" : "transparent", color: "#9CA3AF", border: "1px solid #374151", cursor: "pointer" }}>
              <svg style={{ width: 13, height: 13 }} fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
                <path strokeLinecap="round" strokeLinejoin="round" d="M10.325 4.317c.426-1.756 2.924-1.756 3.35 0a1.724 1.724 0 002.573 1.066c1.543-.94 3.31.826 2.37 2.37a1.724 1.724 0 001.066 2.573c1.756.426 1.756 2.924 0 3.35a1.724 1.724 0 00-1.066 2.573c.94 1.543-.826 3.31-2.37 2.37a1.724 1.724 0 00-2.573 1.066c-.426 1.756-2.924 1.756-3.35 0a1.724 1.724 0 00-2.573-1.066c-1.543.94-3.31-.826-2.37-2.37a1.724 1.724 0 00-1.066-2.573c-1.756-.426-1.756-2.924 0-3.35a1.724 1.724 0 001.066-2.573c-.94-1.543.826-3.31 2.37-2.37.996.608 2.296.07 2.572-1.065z" />
                <path strokeLinecap="round" strokeLinejoin="round" d="M15 12a3 3 0 11-6 0 3 3 0 016 0z" />
              </svg>
            </button>
          </div>
        </div>

        {/* Settings panel — saved credentials + add new */}
        {showSettings && (
          <div className="px-4 py-3 border-b border-border-subtle bg-bg-elevated/30 space-y-3 animate-slide-in">
            <div className="flex items-center justify-between">
              <span className="text-xs font-semibold text-text-primary">Saved Logins</span>
              <button onClick={() => { setShowAddCred(!showAddCred); if (showAddCred) { setEditingCredId(null); setNewCredDomain(""); setNewCredUser(""); setNewCredPass(""); } }}
                style={{ fontSize: 10, padding: "2px 8px", borderRadius: 4, background: "rgba(79,70,229,0.15)", color: "#6366F1", border: "1px solid rgba(79,70,229,0.3)", cursor: "pointer" }}>
                {showAddCred ? "Cancel" : "+ Add"}
              </button>
            </div>

            {/* Add credential form */}
            {showAddCred && (
              <div className="space-y-2">
                <input type="text" placeholder="Domain (e.g. linkedin.com)" value={newCredDomain} onChange={(e) => setNewCredDomain(e.target.value)}
                  className="w-full bg-bg-elevated text-text-primary text-[11px] rounded px-3 py-1.5 border border-border-subtle focus:outline-none focus:border-accent placeholder:text-text-muted" />
                <input type="text" placeholder="Username / Email" value={newCredUser} onChange={(e) => setNewCredUser(e.target.value)}
                  className="w-full bg-bg-elevated text-text-primary text-[11px] rounded px-3 py-1.5 border border-border-subtle focus:outline-none focus:border-accent placeholder:text-text-muted" />
                <input type="password" placeholder="Password" value={newCredPass} onChange={(e) => setNewCredPass(e.target.value)}
                  className="w-full bg-bg-elevated text-text-primary text-[11px] rounded px-3 py-1.5 border border-border-subtle focus:outline-none focus:border-accent placeholder:text-text-muted" />
                <button onClick={() => {
                  if (newCredDomain && newCredUser && newCredPass) {
                    if (editingCredId) send("vault_delete", { id: editingCredId });
                    send("vault_save", { domain: newCredDomain, label: newCredDomain, fields: { username: newCredUser, password: newCredPass } });
                    setNewCredDomain(""); setNewCredUser(""); setNewCredPass(""); setShowAddCred(false); setEditingCredId(null);
                  }
                }} style={{ width: "100%", padding: "6px", fontSize: 11, fontWeight: 600, borderRadius: 6, background: "#4F46E5", color: "#fff", border: "none", cursor: "pointer" }}>
                  {editingCredId ? "Update Credentials" : "Save Credentials"}
                </button>
              </div>
            )}

            {/* List saved credentials */}
            {savedCredentials.length === 0 && !showAddCred && (
              <p className="text-[11px] text-text-muted">No saved logins. Add one or save during login.</p>
            )}
            {savedCredentials.map((c) => (
              <div key={c.id} className="flex items-center gap-2 bg-bg-elevated rounded-md px-3 py-2 border border-border-subtle group">
                <svg className="w-3.5 h-3.5 text-success flex-shrink-0" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
                  <path strokeLinecap="round" strokeLinejoin="round" d="M12 15v2m-6 4h12a2 2 0 002-2v-6a2 2 0 00-2-2H6a2 2 0 00-2 2v6a2 2 0 002 2zm10-10V7a4 4 0 00-8 0v4h8z" />
                </svg>
                <div className="flex-1 min-w-0">
                  <p className="text-[11px] text-text-primary font-medium">{c.domain}</p>
                  <p className="text-[10px] text-text-muted">{c.fields.join(", ")}</p>
                </div>
                <button onClick={() => { setNewCredDomain(c.domain); setNewCredUser(""); setNewCredPass(""); setShowAddCred(true); setEditingCredId(c.id); }} title="Edit"
                  style={{ padding: 4, borderRadius: 4, background: "transparent", color: "#6B7280", border: "none", cursor: "pointer", opacity: 0 }}
                  className="group-hover:!opacity-100 hover:!text-accent transition-opacity">
                  <svg style={{ width: 12, height: 12 }} fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
                    <path strokeLinecap="round" strokeLinejoin="round" d="M11 5H6a2 2 0 00-2 2v11a2 2 0 002 2h11a2 2 0 002-2v-5m-1.414-9.414a2 2 0 112.828 2.828L11.828 15H9v-2.828l8.586-8.586z" />
                  </svg>
                </button>
                <button onClick={() => { send("vault_delete", { id: c.id }); }} title="Delete"
                  style={{ padding: 4, borderRadius: 4, background: "transparent", color: "#6B7280", border: "none", cursor: "pointer", opacity: 0 }}
                  className="group-hover:!opacity-100 hover:!text-red-400 transition-opacity">
                  <svg style={{ width: 12, height: 12 }} fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
                    <path strokeLinecap="round" strokeLinejoin="round" d="M19 7l-.867 12.142A2 2 0 0116.138 21H7.862a2 2 0 01-1.995-1.858L5 7m5 4v6m4-6v6m1-10V4a1 1 0 00-1-1h-4a1 1 0 00-1 1v3M4 7h16" />
                  </svg>
                </button>
              </div>
            ))}
          </div>
        )}

        <ChatPanel
          messages={messages} steps={steps}
          onSendMessage={handleSendMessage} onClearChat={handleClearChat} onExportLog={handleExportLog}
          isConnected={isConnected} isRunning={agentStatus === "running"} agentStatus={agentStatus}
          credentialRequest={credentialRequest} onCredentialSubmit={handleCredentialSubmit}
          savedCredentials={savedCredentials} onDeleteCredential={handleDeleteCredential}
          onManageSavedCredentials={() => send("vault_list", {})} currentUrl={currentUrl}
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
