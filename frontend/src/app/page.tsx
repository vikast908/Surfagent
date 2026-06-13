"use client";

import { useState, useEffect, useCallback, useRef } from "react";
import ChatPanel from "@/components/ChatPanel";
import BrowserView from "@/components/BrowserView";
import { useAgent } from "@/context/AgentContext";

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
  const {
    messages, steps, screenshot, currentUrl, currentAction, agentStatus, isManualMode, currentGoal,
    credentialRequest, savedCredentials, macros, isConnected, connectionState, toast, setToast,
    handleSendMessage, handleCredentialSubmit, handleClearChat, handlePause, handleResume,
    handleStop, handleToggleManual, handleHandBack, handleBrowserClick, handleBrowserScroll,
    handleBrowserType, handleBrowserKeyPress, handleNavigate, handleRestartBrowser,
    handleExportLog, handleVaultSave, handleVaultDelete, handleMacroSave, handleMacroDelete
  } = useAgent();

  const [showSettings, setShowSettings] = useState(false);
  const [showMacros, setShowMacros] = useState(false);
  const [showAddCred, setShowAddCred] = useState(false);
  const [showAddMacro, setShowAddMacro] = useState(false);
  const [newCredDomain, setNewCredDomain] = useState("");
  const [newCredUser, setNewCredUser] = useState("");
  const [newCredPass, setNewCredPass] = useState("");
  const [newMacroTitle, setNewMacroTitle] = useState("");
  const [newMacroPrompt, setNewMacroPrompt] = useState("");
  const [editingCredId, setEditingCredId] = useState<string | null>(null);
  const [chatWidth, setChatWidth] = useState(460);
  const isDragging = useRef(false);

  // Load persisted chat width
  useEffect(() => {
    const saved = localStorage.getItem("surfagent_chatwidth");
    if (saved) setChatWidth(Math.max(340, Math.min(700, parseInt(saved))));
  }, []);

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
      <div style={{ width: chatWidth }} className="flex-shrink-0 bg-bg-surface flex flex-col min-h-0 relative z-10 border-r border-border-subtle shadow-[2px_0_15px_rgba(0,0,0,0.2)]">
        <div className="flex items-center gap-2 px-4 py-3 border-b border-border-subtle bg-bg-surface/90 backdrop-blur">
          <div className="w-6 h-6 rounded-md bg-accent/10 border border-accent/20 flex items-center justify-center flex-shrink-0">
            <svg className="w-3.5 h-3.5 text-accent" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2.5}>
              <path strokeLinecap="round" strokeLinejoin="round" d="M13 10V3L4 14h7v7l9-11h-7z" />
            </svg>
          </div>
          <span className="text-sm font-bold text-text-primary tracking-tight">SurfAgent</span>

          <div className="flex items-center gap-1.5 ml-auto flex-shrink-0">
            <div className={`w-1.5 h-1.5 rounded-full ${statusColor}`} />
            <span className="text-[10px] text-text-muted mr-2 font-medium tracking-wide uppercase">{statusLabel}</span>

            {/* New Chat */}
            <button onClick={handleClearChat} title="New Chat"
              className="px-2 py-1 text-[10px] font-semibold rounded bg-accent/10 text-accent border border-accent/20 hover:bg-accent/20 transition-colors">
              + New
            </button>

            {/* Macros toggle */}
            <button onClick={() => { setShowMacros(!showMacros); setShowSettings(false); }} title="Macros"
              className={`p-1.5 rounded border transition-colors ${showMacros ? "bg-accent/10 text-accent border-accent/30" : "bg-transparent text-text-muted border-border-strong hover:bg-bg-elevated hover:text-text-primary"}`}>
              <svg className="w-3.5 h-3.5" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
                <path strokeLinecap="round" strokeLinejoin="round" d="M13 10V3L4 14h7v7l9-11h-7z" />
              </svg>
            </button>

            {/* Settings toggle */}
            <button onClick={() => { setShowSettings(!showSettings); setShowMacros(false); }} title="Settings"
              className={`p-1.5 rounded border transition-colors ${showSettings ? "bg-accent/10 text-accent border-accent/30" : "bg-transparent text-text-muted border-border-strong hover:bg-bg-elevated hover:text-text-primary"}`}>
              <svg className="w-3.5 h-3.5" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
                <path strokeLinecap="round" strokeLinejoin="round" d="M10.325 4.317c.426-1.756 2.924-1.756 3.35 0a1.724 1.724 0 002.573 1.066c1.543-.94 3.31.826 2.37 2.37a1.724 1.724 0 001.066 2.573c1.756.426 1.756 2.924 0 3.35a1.724 1.724 0 00-1.066 2.573c.94 1.543-.826 3.31-2.37 2.37a1.724 1.724 0 00-2.573 1.066c-.426 1.756-2.924 1.756-3.35 0a1.724 1.724 0 00-2.573-1.066c-1.543.94-3.31-.826-2.37-2.37a1.724 1.724 0 00-1.066-2.573c-1.756-.426-1.756-2.924 0-3.35a1.724 1.724 0 001.066-2.573c-.94-1.543.826-3.31 2.37-2.37.996.608 2.296.07 2.572-1.065z" />
                <path strokeLinecap="round" strokeLinejoin="round" d="M15 12a3 3 0 11-6 0 3 3 0 016 0z" />
              </svg>
            </button>
          </div>
        </div>

        {/* The Intent Layer (Sticky Goal) */}
        {currentGoal && (
          <div className="px-4 py-2.5 bg-bg border-b border-border-subtle shadow-sm z-10 animate-slide-in">
            <div className="flex items-start gap-2">
              <svg className="w-4 h-4 text-accent mt-0.5 flex-shrink-0" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
                <path strokeLinecap="round" strokeLinejoin="round" d="M9 12l2 2 4-4m6 2a9 9 0 11-18 0 9 9 0 0118 0z" />
              </svg>
              <div>
                <span className="text-[10px] font-bold text-accent uppercase tracking-wider block mb-0.5">Current Task</span>
                <span className="text-xs font-medium text-text-primary leading-snug">{currentGoal}</span>
              </div>
            </div>
          </div>
        )}

        {/* Macros panel */}
        {showMacros && (
          <div className="px-4 py-3 border-b border-border-subtle bg-bg-elevated/30 space-y-3 animate-slide-in">
            <div className="flex items-center justify-between">
              <span className="text-xs font-semibold text-text-primary">Saved Macros</span>
              <button onClick={() => { setShowAddMacro(!showAddMacro); if (showAddMacro) { setNewMacroTitle(""); setNewMacroPrompt(""); } }}
                style={{ fontSize: 10, padding: "2px 8px", borderRadius: 4, background: "rgba(79,70,229,0.15)", color: "#6366F1", border: "1px solid rgba(79,70,229,0.3)", cursor: "pointer" }}>
                {showAddMacro ? "Cancel" : "+ Add"}
              </button>
            </div>

            {showAddMacro && (
              <div className="space-y-2">
                <input type="text" placeholder="Title (e.g. Daily Report)" value={newMacroTitle} onChange={(e) => setNewMacroTitle(e.target.value)}
                  className="w-full bg-bg-elevated text-text-primary text-[11px] rounded px-3 py-1.5 border border-border-subtle focus:outline-none focus:border-accent placeholder:text-text-muted" />
                <textarea placeholder="Prompt instructions..." value={newMacroPrompt} onChange={(e) => setNewMacroPrompt(e.target.value)} rows={3}
                  className="w-full bg-bg-elevated text-text-primary text-[11px] rounded px-3 py-1.5 border border-border-subtle focus:outline-none focus:border-accent placeholder:text-text-muted resize-none" />
                <button onClick={() => {
                  if (newMacroTitle && newMacroPrompt) {
                    handleMacroSave(newMacroTitle, newMacroPrompt);
                    setNewMacroTitle(""); setNewMacroPrompt(""); setShowAddMacro(false);
                  }
                }} style={{ width: "100%", padding: "6px", fontSize: 11, fontWeight: 600, borderRadius: 6, background: "#4F46E5", color: "#fff", border: "none", cursor: "pointer" }}>
                  Save Macro
                </button>
              </div>
            )}

            {!showAddMacro && macros.map((m) => (
              <div key={m.id} className="flex items-start gap-2 bg-bg-elevated rounded-md px-3 py-2 border border-border-subtle group">
                <div className="flex-1 min-w-0">
                  <p className="text-[11px] text-text-primary font-medium">{m.title}</p>
                  <p className="text-[10px] text-text-muted line-clamp-2">{m.prompt}</p>
                </div>
                <button onClick={() => { handleSendMessage(m.prompt); setShowMacros(false); }} title="Run Macro"
                  style={{ padding: 4, borderRadius: 4, background: "rgba(34,197,94,0.15)", color: "#22C55E", border: "1px solid rgba(34,197,94,0.3)", cursor: "pointer", opacity: 0 }}
                  className="group-hover:!opacity-100 transition-opacity">
                  <svg style={{ width: 12, height: 12 }} fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
                    <path strokeLinecap="round" strokeLinejoin="round" d="M14.752 11.168l-3.197-2.132A1 1 0 0010 9.87v4.263a1 1 0 001.555.832l3.197-2.132a1 1 0 000-1.664z" />
                    <path strokeLinecap="round" strokeLinejoin="round" d="M21 12a9 9 0 11-18 0 9 9 0 0118 0z" />
                  </svg>
                </button>
                <button onClick={() => { handleMacroDelete(m.id); }} title="Delete"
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
                    handleVaultSave(newCredDomain, newCredUser, newCredPass, editingCredId);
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
                <button onClick={() => { handleVaultDelete(c.id); }} title="Delete"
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
          isConnected={isConnected}
          credentialRequest={credentialRequest} onCredentialSubmit={handleCredentialSubmit}
          currentUrl={currentUrl}
        />
      </div>

      {/* Resize handle */}
      <div onMouseDown={handleDragStart} className="w-1 resize-handle bg-border-subtle hover:bg-accent/30 transition-colors flex-shrink-0" />

      {/* Right — Browser */}
      <div className="flex-1 p-2 min-w-0 bg-bg">
        <BrowserView
          screenshot={screenshot} currentUrl={currentUrl}
          tabs={useAgent().tabs} activeTabIndex={useAgent().activeTabIndex}
          elements={useAgent().elements || []}
          isConnected={isConnected} connectionState={connectionState}
          currentAction={currentAction} agentStatus={agentStatus} isManualMode={isManualMode}
          onBrowserClick={handleBrowserClick} onBrowserScroll={handleBrowserScroll} onBrowserType={handleBrowserType} onBrowserKeyPress={handleBrowserKeyPress}
          onToggleManual={handleToggleManual} onHandBack={handleHandBack} onNavigate={handleNavigate}
          onSwitchTab={useAgent().handleSwitchTab}
          onPause={handlePause} onResume={handleResume} onStop={handleStop} onRestartBrowser={handleRestartBrowser}
        />
      </div>
    </div>
  );
}
