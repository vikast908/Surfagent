"use client";

import { useState, useEffect, useCallback, useRef } from "react";
import type { CSSProperties } from "react";
import ChatPanel from "@/components/ChatPanel";
import BrowserView from "@/components/BrowserView";
import { useAgent } from "@/context/AgentContext";
import type { Confidence, AgentMemory } from "@/context/AgentContext";

// Toast notification component
function Toast({ message, onDone }: { message: string; onDone: () => void }) {
  const [exiting, setExiting] = useState(false);
  useEffect(() => {
    const t = setTimeout(() => setExiting(true), 2500);
    const t2 = setTimeout(onDone, 2800);
    return () => { clearTimeout(t); clearTimeout(t2); };
  }, [onDone]);
  return (
    <div role="status" aria-live="polite"
      className={`fixed top-4 left-1/2 -translate-x-1/2 z-50 px-4 py-2 rounded-lg bg-bg-elevated border border-border-subtle text-sm text-text-primary shadow-lg ${exiting ? "toast-exit" : "toast-enter"}`}>
      {message}
    </div>
  );
}

// Reusable confirmation dialog for destructive / irreversible actions
function ConfirmDialog({ title, body, confirmLabel, danger, onConfirm, onCancel }: {
  title: string; body?: string; confirmLabel: string; danger?: boolean;
  onConfirm: () => void; onCancel: () => void;
}) {
  const confirmRef = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    confirmRef.current?.focus();
    const onKey = (e: KeyboardEvent) => { if (e.key === "Escape") onCancel(); };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onCancel]);
  return (
    <div className="fixed inset-0 z-[60] flex items-center justify-center p-4 bg-black/60" onClick={onCancel}>
      <div role="alertdialog" aria-modal="true" aria-label={title} onClick={(e) => e.stopPropagation()}
        className="w-full max-w-sm bg-bg-surface border border-border-strong rounded-card shadow-2xl p-5 animate-slide-in">
        <h2 className="text-base font-semibold text-text-primary mb-1.5">{title}</h2>
        {body && <p className="text-sm text-text-secondary mb-4 leading-relaxed">{body}</p>}
        <div className="flex justify-end gap-2 mt-4">
          <button onClick={onCancel}
            className="px-4 py-2 text-sm font-medium rounded-btn bg-bg-elevated text-text-secondary border border-border-strong hover:text-text-primary hover:border-border-strong transition-colors">
            Cancel
          </button>
          <button ref={confirmRef} onClick={onConfirm}
            className={`px-4 py-2 text-sm font-semibold rounded-btn text-white transition-colors ${danger ? "bg-error hover:bg-error/85" : "bg-accent hover:bg-accent-hover"}`}>
            {confirmLabel}
          </button>
        </div>
      </div>
    </div>
  );
}

// Confidence pill — maps the agent's self-assessment to a semantic color
function ConfidencePill({ level }: { level: string }) {
  const map: Record<string, string> = {
    high: "bg-success/15 text-success border-success/40",
    medium: "bg-warning/15 text-warning border-warning/40",
    low: "bg-error/15 text-error border-error/40",
  };
  const cls = map[level] || "bg-bg-elevated text-text-muted border-border-strong";
  return (
    <span className={`text-[10px] font-bold uppercase tracking-wider px-2 py-0.5 rounded-full border ${cls}`}>
      {level} confidence
    </span>
  );
}

// Cognitive layers — Plan (now), Confidence + Risk, and Memory (what it has seen).
// Collapsible to stay calm; surfaces the agent's reasoning per design.txt.
function CognitivePanel({ plan, confidence, memory }: { plan: string; confidence: Confidence | null; memory: AgentMemory | null }) {
  const [open, setOpen] = useState(true);
  const [memOpen, setMemOpen] = useState(false);
  const hasMemory = !!memory && (memory.pagesVisited.length > 0 || memory.keyFacts.length > 0);
  if (!plan && !confidence && !hasMemory) return null;

  return (
    <div className="px-4 py-2.5 bg-bg-surface border-b border-border-subtle animate-slide-in">
      <button onClick={() => setOpen(!open)} aria-expanded={open}
        className="flex items-center gap-2 w-full text-left group">
        <svg aria-hidden="true" className="w-3.5 h-3.5 text-accent-text flex-shrink-0" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
          <path strokeLinecap="round" strokeLinejoin="round" d="M9.663 17h4.673M12 3v1m6.364 1.636l-.707.707M21 12h-1M4 12H3m3.343-5.657l-.707-.707m2.828 9.9a5 5 0 117.072 0l-.548.547A3.374 3.374 0 0014 18.469V19a2 2 0 11-4 0v-.531c0-.895-.356-1.754-.988-2.386l-.548-.547z" />
        </svg>
        <span className="text-[11px] font-bold uppercase tracking-wider text-text-muted">Agent Reasoning</span>
        {confidence && <div className="ml-auto"><ConfidencePill level={confidence.level} /></div>}
        <span aria-hidden="true" className={`text-text-muted ${confidence ? "ml-1.5" : "ml-auto"}`}>{open ? "▾" : "▸"}</span>
      </button>

      {open && (
        <div className="mt-2 space-y-2">
          {plan && (
            <div>
              <span className="text-[10px] font-semibold uppercase tracking-wider text-text-muted block mb-0.5">Plan</span>
              <p className="text-xs text-text-secondary leading-snug">{plan}</p>
            </div>
          )}
          {confidence?.risk && (
            <div className="flex items-start gap-1.5">
              <svg aria-hidden="true" className="w-3.5 h-3.5 text-warning flex-shrink-0 mt-px" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
                <path strokeLinecap="round" strokeLinejoin="round" d="M12 9v2m0 4h.01m-6.938 4h13.856c1.54 0 2.502-1.667 1.732-3L13.732 4c-.77-1.333-2.694-1.333-3.464 0L3.34 16c-.77 1.333.192 3 1.732 3z" />
              </svg>
              <p className="text-[11px] text-warning leading-snug"><span className="font-semibold">Risk:</span> {confidence.risk}</p>
            </div>
          )}
          {hasMemory && (
            <div>
              <button onClick={() => setMemOpen(!memOpen)} aria-expanded={memOpen}
                className="flex items-center gap-1.5 text-[10px] font-semibold uppercase tracking-wider text-text-muted hover:text-text-secondary">
                <span aria-hidden="true">{memOpen ? "▾" : "▸"}</span>
                Memory · {memory!.pagesVisited.length} page{memory!.pagesVisited.length === 1 ? "" : "s"} visited
              </button>
              {memOpen && (
                <div className="mt-1.5 space-y-1.5 pl-3">
                  {memory!.keyFacts.length > 0 && (
                    <ul className="space-y-0.5">
                      {memory!.keyFacts.map((f, i) => (
                        <li key={i} className="text-[11px] text-text-secondary leading-snug flex gap-1.5">
                          <span aria-hidden="true" className="text-success">✓</span>{f}
                        </li>
                      ))}
                    </ul>
                  )}
                  {memory!.pagesVisited.length > 0 && (
                    <div className="flex flex-wrap gap-1">
                      {memory!.pagesVisited.map((u, i) => {
                        let host = u;
                        try { host = new URL(u).hostname.replace("www.", ""); } catch { /* keep raw */ }
                        return <span key={i} title={u} className="text-[10px] font-mono text-text-muted bg-bg-elevated rounded px-1.5 py-0.5 border border-border-subtle truncate max-w-[140px]">{host}</span>;
                      })}
                    </div>
                  )}
                </div>
              )}
            </div>
          )}
        </div>
      )}
    </div>
  );
}

type ConfirmState = { title: string; body?: string; confirmLabel: string; danger?: boolean; onConfirm: () => void } | null;

export default function Home() {
  const {
    messages, steps, screenshot, currentUrl, currentAction, agentStatus, isManualMode, currentGoal,
    credentialRequest, savedCredentials, macros, isConnected, connectionState, toast, setToast,
    soundEnabled, setSoundEnabled, theme, setTheme, currentPlan, confidence, memory,
    pendingTask, confirmPendingTask, cancelPendingTask, reconnect,
    tabs, activeTabIndex, elements, handleSwitchTab,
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
  const [mobileView, setMobileView] = useState<"chat" | "browser">("chat");
  const [confirm, setConfirm] = useState<ConfirmState>(null);
  const isDragging = useRef(false);
  const chatWidthRef = useRef(460);

  // Load persisted chat width
  useEffect(() => {
    const saved = localStorage.getItem("surfagent_chatwidth");
    if (saved) {
      const w = Math.max(340, Math.min(700, parseInt(saved)));
      setChatWidth(w); chatWidthRef.current = w;
    }
  }, []);

  // On small screens, jump to the browser when a run starts so the user can watch.
  const prevStatus = useRef(agentStatus);
  useEffect(() => {
    if (prevStatus.current !== "running" && agentStatus === "running") {
      if (typeof window !== "undefined" && window.innerWidth < 1024) setMobileView("browser");
    }
    prevStatus.current = agentStatus;
  }, [agentStatus]);

  // Resizable panel drag — width tracked in a ref so the persisted value is the
  // final dragged width (the previous closure saved the stale pre-drag value).
  const handleDragStart = useCallback((e: React.MouseEvent) => {
    e.preventDefault();
    isDragging.current = true;
    const startX = e.clientX;
    const startW = chatWidthRef.current;
    const onMove = (ev: MouseEvent) => {
      if (!isDragging.current) return;
      const newW = Math.max(340, Math.min(700, startW + (ev.clientX - startX)));
      chatWidthRef.current = newW;
      setChatWidth(newW);
    };
    const onUp = () => {
      isDragging.current = false;
      localStorage.setItem("surfagent_chatwidth", String(chatWidthRef.current));
      window.removeEventListener("mousemove", onMove);
      window.removeEventListener("mouseup", onUp);
    };
    window.addEventListener("mousemove", onMove);
    window.addEventListener("mouseup", onUp);
  }, []);

  // Keyboard-resizable separator
  const handleResizeKey = useCallback((e: React.KeyboardEvent) => {
    let next = chatWidthRef.current;
    if (e.key === "ArrowLeft") next -= 16;
    else if (e.key === "ArrowRight") next += 16;
    else return;
    e.preventDefault();
    next = Math.max(340, Math.min(700, next));
    chatWidthRef.current = next;
    setChatWidth(next);
    localStorage.setItem("surfagent_chatwidth", String(next));
  }, []);

  // Confirm helper for destructive actions
  const requestConfirm = useCallback((cfg: NonNullable<ConfirmState>) => setConfirm(cfg), []);
  const requestClearChat = useCallback(() => {
    if (messages.length === 0) { handleClearChat(); return; }
    requestConfirm({
      title: "Start a new chat?",
      body: "This clears the current conversation and history. Export it first if you want a copy.",
      confirmLabel: "Clear & start new", danger: true,
      onConfirm: () => { handleClearChat(); setConfirm(null); },
    });
  }, [messages.length, handleClearChat, requestConfirm]);

  const statusLabel = isManualMode ? "Manual" :
    connectionState === "reconnecting" ? "Reconnecting..." :
    connectionState !== "connected" ? (connectionState === "disconnected" ? "Disconnected" : "Connecting...") :
    agentStatus === "idle" ? "Ready" : agentStatus === "running" ? "Running" :
    agentStatus === "paused" ? "Paused" : agentStatus === "completed" ? "Done" : "Error";

  const statusColor = isManualMode ? "bg-warning" :
    agentStatus === "running" ? "bg-accent animate-pulse" : agentStatus === "paused" ? "bg-warning" :
    agentStatus === "completed" ? "bg-success" : agentStatus === "error" ? "bg-error" :
    isConnected ? "bg-text-muted" : "bg-error";

  const chatPanelStyle = { "--chatw": `${chatWidth}px` } as CSSProperties;

  return (
    <div className="h-[100dvh] flex flex-col lg:flex-row bg-bg overflow-hidden">
      {toast && <Toast message={toast} onDone={() => setToast(null)} />}

      {/* Visually-hidden live region: announces agent state to screen readers */}
      <div aria-live="polite" className="sr-only">
        {statusLabel}{currentAction ? `. ${currentAction}` : ""}
      </div>

      {confirm && (
        <ConfirmDialog title={confirm.title} body={confirm.body} confirmLabel={confirm.confirmLabel} danger={confirm.danger}
          onConfirm={confirm.onConfirm} onCancel={() => setConfirm(null)} />
      )}

      {/* Replace-running-task confirmation */}
      {pendingTask && (
        <ConfirmDialog
          title="Stop the current task?"
          body={`Starting "${pendingTask.length > 80 ? pendingTask.slice(0, 80) + "…" : pendingTask}" will stop the task that's running now.`}
          confirmLabel="Stop & start new" danger
          onConfirm={confirmPendingTask} onCancel={cancelPendingTask} />
      )}

      {/* Left — Chat (resizable on desktop, full-width pane on mobile) */}
      <div style={chatPanelStyle}
        className={`${mobileView === "chat" ? "flex" : "hidden"} lg:flex w-full lg:w-[var(--chatw)] flex-1 min-h-0 lg:flex-none lg:flex-shrink-0 bg-bg-surface flex-col relative z-10 lg:border-r border-border-subtle lg:shadow-[2px_0_15px_rgba(0,0,0,0.2)]`}>
        <header className="flex items-center gap-2 px-4 py-3 border-b border-border-subtle bg-bg-surface/90 backdrop-blur">
          <div className="w-6 h-6 rounded-md bg-accent/10 border border-accent/20 flex items-center justify-center flex-shrink-0">
            <svg aria-hidden="true" className="w-3.5 h-3.5 text-accent-text" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2.5}>
              <path strokeLinecap="round" strokeLinejoin="round" d="M13 10V3L4 14h7v7l9-11h-7z" />
            </svg>
          </div>
          <span className="text-sm font-bold text-text-primary tracking-tight">SurfAgent</span>

          <div className="flex items-center gap-1.5 ml-auto flex-shrink-0">
            <div className={`w-2 h-2 rounded-full ${statusColor}`} aria-hidden="true" />
            <span className="text-[11px] text-text-secondary mr-2 font-medium tracking-wide uppercase">{statusLabel}</span>

            {/* New Chat */}
            <button onClick={requestClearChat} aria-label="Start a new chat"
              className="px-2 py-1.5 text-[11px] font-semibold rounded bg-accent/10 text-accent-text border border-accent/30 hover:bg-accent/20 transition-colors min-h-[32px]">
              + New
            </button>

            {/* Macros toggle */}
            <button onClick={() => { setShowMacros(!showMacros); setShowSettings(false); }}
              aria-label="Saved macros" aria-expanded={showMacros} aria-pressed={showMacros}
              className={`p-2 rounded border transition-colors min-h-[32px] min-w-[32px] flex items-center justify-center ${showMacros ? "bg-accent/10 text-accent-text border-accent/40" : "bg-transparent text-text-secondary border-border-strong hover:bg-bg-elevated hover:text-text-primary"}`}>
              <svg aria-hidden="true" className="w-4 h-4" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
                <path strokeLinecap="round" strokeLinejoin="round" d="M5 5a2 2 0 012-2h10a2 2 0 012 2v16l-7-3.5L5 21V5z" />
              </svg>
            </button>

            {/* Settings toggle */}
            <button onClick={() => { setShowSettings(!showSettings); setShowMacros(false); }}
              aria-label="Settings" aria-expanded={showSettings} aria-pressed={showSettings}
              className={`p-2 rounded border transition-colors min-h-[32px] min-w-[32px] flex items-center justify-center ${showSettings ? "bg-accent/10 text-accent-text border-accent/40" : "bg-transparent text-text-secondary border-border-strong hover:bg-bg-elevated hover:text-text-primary"}`}>
              <svg aria-hidden="true" className="w-4 h-4" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
                <path strokeLinecap="round" strokeLinejoin="round" d="M10.325 4.317c.426-1.756 2.924-1.756 3.35 0a1.724 1.724 0 002.573 1.066c1.543-.94 3.31.826 2.37 2.37a1.724 1.724 0 001.066 2.573c1.756.426 1.756 2.924 0 3.35a1.724 1.724 0 00-1.066 2.573c.94 1.543-.826 3.31-2.37 2.37a1.724 1.724 0 00-2.573 1.066c-.426 1.756-2.924 1.756-3.35 0a1.724 1.724 0 00-2.573-1.066c-1.543.94-3.31-.826-2.37-2.37a1.724 1.724 0 00-1.066-2.573c-1.756-.426-1.756-2.924 0-3.35a1.724 1.724 0 001.066-2.573c-.94-1.543.826-3.31 2.37-2.37.996.608 2.296.07 2.572-1.065z" />
                <path strokeLinecap="round" strokeLinejoin="round" d="M15 12a3 3 0 11-6 0 3 3 0 016 0z" />
              </svg>
            </button>
          </div>
        </header>

        {/* The Intent Layer (Sticky Goal) */}
        {currentGoal && (
          <div className="px-4 py-2.5 bg-bg border-b border-border-subtle shadow-sm z-10 animate-slide-in">
            <div className="flex items-start gap-2">
              <svg aria-hidden="true" className="w-4 h-4 text-accent-text mt-0.5 flex-shrink-0" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
                <path strokeLinecap="round" strokeLinejoin="round" d="M9 12l2 2 4-4m6 2a9 9 0 11-18 0 9 9 0 0118 0z" />
              </svg>
              <div>
                <span className="text-[11px] font-bold text-accent-text uppercase tracking-wider block mb-0.5">Current Task</span>
                <span className="text-xs font-medium text-text-primary leading-snug">{currentGoal}</span>
              </div>
            </div>
          </div>
        )}

        {/* Cognitive layers — Plan / Confidence / Memory */}
        <CognitivePanel plan={currentPlan} confidence={confidence} memory={memory} />

        {/* Macros panel */}
        {showMacros && (
          <div className="px-4 py-3 border-b border-border-subtle bg-bg-elevated/30 space-y-3 animate-slide-in">
            <div className="flex items-center justify-between">
              <span className="text-sm font-semibold text-text-primary">Saved Macros</span>
              <button onClick={() => { setShowAddMacro(!showAddMacro); if (showAddMacro) { setNewMacroTitle(""); setNewMacroPrompt(""); } }}
                className="text-[11px] font-semibold px-2.5 py-1.5 rounded bg-accent/15 text-accent-text border border-accent/30 hover:bg-accent/25 transition-colors min-h-[32px]">
                {showAddMacro ? "Cancel" : "+ Add"}
              </button>
            </div>
            <p className="text-[11px] text-text-muted -mt-1">Saved prompts you can re-run with one click.</p>

            {showAddMacro && (
              <div className="space-y-2">
                <label className="block">
                  <span className="sr-only">Macro title</span>
                  <input type="text" placeholder="Title (e.g. Daily Report)" value={newMacroTitle} onChange={(e) => setNewMacroTitle(e.target.value)}
                    className="w-full bg-bg-elevated text-text-primary text-xs rounded px-3 py-2 border border-border-strong focus:outline-none focus:border-accent placeholder:text-text-muted" />
                </label>
                <label className="block">
                  <span className="sr-only">Macro prompt instructions</span>
                  <textarea placeholder="Prompt instructions..." value={newMacroPrompt} onChange={(e) => setNewMacroPrompt(e.target.value)} rows={3}
                    className="w-full bg-bg-elevated text-text-primary text-xs rounded px-3 py-2 border border-border-strong focus:outline-none focus:border-accent placeholder:text-text-muted resize-none" />
                </label>
                <button onClick={() => {
                  if (newMacroTitle && newMacroPrompt) {
                    handleMacroSave(newMacroTitle, newMacroPrompt);
                    setNewMacroTitle(""); setNewMacroPrompt(""); setShowAddMacro(false);
                  }
                }} disabled={!newMacroTitle || !newMacroPrompt}
                  className="w-full py-2.5 text-xs font-semibold rounded-btn bg-accent text-white hover:bg-accent-hover disabled:opacity-40 disabled:cursor-not-allowed transition-colors">
                  Save Macro
                </button>
              </div>
            )}

            {!showAddMacro && macros.length === 0 && (
              <p className="text-xs text-text-muted">No saved macros yet. Add one to reuse a prompt later.</p>
            )}
            {!showAddMacro && macros.map((m) => (
              <div key={m.id} className="flex items-start gap-2 bg-bg-elevated rounded-md px-3 py-2 border border-border-subtle">
                <div className="flex-1 min-w-0">
                  <p className="text-xs text-text-primary font-medium">{m.title}</p>
                  <p className="text-[11px] text-text-muted line-clamp-2">{m.prompt}</p>
                </div>
                <button onClick={() => { handleSendMessage(m.prompt); setShowMacros(false); }} aria-label={`Run macro ${m.title}`}
                  className="p-2 rounded bg-success/15 text-success border border-success/40 hover:bg-success/25 transition-colors min-h-[32px] min-w-[32px] flex items-center justify-center">
                  <svg aria-hidden="true" className="w-3.5 h-3.5" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
                    <path strokeLinecap="round" strokeLinejoin="round" d="M14.752 11.168l-3.197-2.132A1 1 0 0010 9.87v4.263a1 1 0 001.555.832l3.197-2.132a1 1 0 000-1.664z" />
                    <path strokeLinecap="round" strokeLinejoin="round" d="M21 12a9 9 0 11-18 0 9 9 0 0118 0z" />
                  </svg>
                </button>
                <button onClick={() => requestConfirm({ title: `Delete macro "${m.title}"?`, confirmLabel: "Delete", danger: true, onConfirm: () => { handleMacroDelete(m.id); setConfirm(null); } })}
                  aria-label={`Delete macro ${m.title}`}
                  className="p-2 rounded text-text-muted border border-transparent hover:text-error hover:border-error/30 transition-colors min-h-[32px] min-w-[32px] flex items-center justify-center">
                  <svg aria-hidden="true" className="w-3.5 h-3.5" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
                    <path strokeLinecap="round" strokeLinejoin="round" d="M19 7l-.867 12.142A2 2 0 0116.138 21H7.862a2 2 0 01-1.995-1.858L5 7m5 4v6m4-6v6m1-10V4a1 1 0 00-1-1h-4a1 1 0 00-1 1v3M4 7h16" />
                  </svg>
                </button>
              </div>
            ))}
          </div>
        )}

        {/* Settings panel — saved credentials + preferences */}
        {showSettings && (
          <div className="px-4 py-3 border-b border-border-subtle bg-bg-elevated/30 space-y-3 animate-slide-in">
            {/* Preferences */}
            <div className="flex items-center justify-between">
              <span className="text-sm font-semibold text-text-primary">Preferences</span>
            </div>
            <label className="flex items-center justify-between gap-2 cursor-pointer bg-bg-elevated rounded-md px-3 py-2 border border-border-subtle">
              <span className="text-xs text-text-secondary">Sound notifications</span>
              <input type="checkbox" checked={soundEnabled} onChange={(e) => setSoundEnabled(e.target.checked)}
                className="w-4 h-4 rounded accent-accent" />
            </label>
            <div className="flex items-center justify-between gap-2 bg-bg-elevated rounded-md px-3 py-2 border border-border-subtle">
              <span className="text-xs text-text-secondary">Theme</span>
              <div role="group" aria-label="Theme" className="flex rounded-md border border-border-strong overflow-hidden">
                <button onClick={() => setTheme("dark")} aria-pressed={theme === "dark"}
                  className={`px-3 py-1 text-[11px] font-semibold transition-colors ${theme === "dark" ? "bg-accent text-white" : "text-text-secondary hover:text-text-primary"}`}>Dark</button>
                <button onClick={() => setTheme("light")} aria-pressed={theme === "light"}
                  className={`px-3 py-1 text-[11px] font-semibold transition-colors ${theme === "light" ? "bg-accent text-white" : "text-text-secondary hover:text-text-primary"}`}>Light</button>
              </div>
            </div>

            <div className="flex items-center justify-between pt-1">
              <span className="text-sm font-semibold text-text-primary">Saved Logins</span>
              <button onClick={() => { setShowAddCred(!showAddCred); if (showAddCred) { setEditingCredId(null); setNewCredDomain(""); setNewCredUser(""); setNewCredPass(""); } }}
                className="text-[11px] font-semibold px-2.5 py-1.5 rounded bg-accent/15 text-accent-text border border-accent/30 hover:bg-accent/25 transition-colors min-h-[32px]">
                {showAddCred ? "Cancel" : "+ Add"}
              </button>
            </div>

            {/* Add credential form */}
            {showAddCred && (
              <div className="space-y-2">
                <label className="block">
                  <span className="block text-[11px] font-medium text-text-secondary mb-1">Domain</span>
                  <input type="text" placeholder="e.g. linkedin.com" value={newCredDomain} onChange={(e) => setNewCredDomain(e.target.value)}
                    className="w-full bg-bg-elevated text-text-primary text-xs rounded px-3 py-2 border border-border-strong focus:outline-none focus:border-accent placeholder:text-text-muted" />
                </label>
                <label className="block">
                  <span className="block text-[11px] font-medium text-text-secondary mb-1">Username / Email</span>
                  <input type="text" autoComplete="username" placeholder="Username or email" value={newCredUser} onChange={(e) => setNewCredUser(e.target.value)}
                    className="w-full bg-bg-elevated text-text-primary text-xs rounded px-3 py-2 border border-border-strong focus:outline-none focus:border-accent placeholder:text-text-muted" />
                </label>
                <label className="block">
                  <span className="block text-[11px] font-medium text-text-secondary mb-1">Password</span>
                  <input type="password" autoComplete="new-password" placeholder="Password" value={newCredPass} onChange={(e) => setNewCredPass(e.target.value)}
                    className="w-full bg-bg-elevated text-text-primary text-xs rounded px-3 py-2 border border-border-strong focus:outline-none focus:border-accent placeholder:text-text-muted" />
                </label>
                <button onClick={() => {
                  if (newCredDomain && newCredUser && newCredPass) {
                    handleVaultSave(newCredDomain, newCredUser, newCredPass, editingCredId);
                    setNewCredDomain(""); setNewCredUser(""); setNewCredPass(""); setShowAddCred(false); setEditingCredId(null);
                  }
                }} disabled={!newCredDomain || !newCredUser || !newCredPass}
                  className="w-full py-2.5 text-xs font-semibold rounded-btn bg-accent text-white hover:bg-accent-hover disabled:opacity-40 disabled:cursor-not-allowed transition-colors">
                  {editingCredId ? "Update Credentials" : "Save Credentials"}
                </button>
              </div>
            )}

            {/* List saved credentials */}
            {savedCredentials.length === 0 && !showAddCred && (
              <p className="text-xs text-text-muted">No saved logins. Add one or save during login.</p>
            )}
            {savedCredentials.map((c) => (
              <div key={c.id} className="flex items-center gap-2 bg-bg-elevated rounded-md px-3 py-2 border border-border-subtle">
                <svg aria-hidden="true" className="w-4 h-4 text-success flex-shrink-0" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
                  <path strokeLinecap="round" strokeLinejoin="round" d="M12 15v2m-6 4h12a2 2 0 002-2v-6a2 2 0 00-2-2H6a2 2 0 00-2 2v6a2 2 0 002 2zm10-10V7a4 4 0 00-8 0v4h8z" />
                </svg>
                <div className="flex-1 min-w-0">
                  <p className="text-xs text-text-primary font-medium">{c.domain}</p>
                  <p className="text-[11px] text-text-muted">{c.fields.join(", ")}</p>
                </div>
                <button onClick={() => { setNewCredDomain(c.domain); setNewCredUser(""); setNewCredPass(""); setShowAddCred(true); setEditingCredId(c.id); }}
                  aria-label={`Edit login for ${c.domain}`}
                  className="p-2 rounded text-text-muted border border-transparent hover:text-accent-text hover:border-accent/30 transition-colors min-h-[32px] min-w-[32px] flex items-center justify-center">
                  <svg aria-hidden="true" className="w-3.5 h-3.5" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
                    <path strokeLinecap="round" strokeLinejoin="round" d="M11 5H6a2 2 0 00-2 2v11a2 2 0 002 2h11a2 2 0 002-2v-5m-1.414-9.414a2 2 0 112.828 2.828L11.828 15H9v-2.828l8.586-8.586z" />
                  </svg>
                </button>
                <button onClick={() => requestConfirm({ title: `Delete login for ${c.domain}?`, body: "The saved username and password will be permanently removed.", confirmLabel: "Delete", danger: true, onConfirm: () => { handleVaultDelete(c.id); setConfirm(null); } })}
                  aria-label={`Delete login for ${c.domain}`}
                  className="p-2 rounded text-text-muted border border-transparent hover:text-error hover:border-error/30 transition-colors min-h-[32px] min-w-[32px] flex items-center justify-center">
                  <svg aria-hidden="true" className="w-3.5 h-3.5" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
                    <path strokeLinecap="round" strokeLinejoin="round" d="M19 7l-.867 12.142A2 2 0 0116.138 21H7.862a2 2 0 01-1.995-1.858L5 7m5 4v6m4-6v6m1-10V4a1 1 0 00-1-1h-4a1 1 0 00-1 1v3M4 7h16" />
                  </svg>
                </button>
              </div>
            ))}
          </div>
        )}

        <ChatPanel
          messages={messages} steps={steps}
          onSendMessage={handleSendMessage} onClearChat={requestClearChat} onExportLog={handleExportLog}
          isConnected={isConnected} onToast={setToast}
          credentialRequest={credentialRequest} onCredentialSubmit={handleCredentialSubmit}
          currentUrl={currentUrl}
        />
      </div>

      {/* Resize handle — keyboard-operable separator (desktop only) */}
      <div
        role="separator" aria-orientation="vertical" aria-label="Resize chat panel"
        aria-valuemin={340} aria-valuemax={700} aria-valuenow={chatWidth}
        tabIndex={0}
        onMouseDown={handleDragStart} onKeyDown={handleResizeKey}
        className="hidden lg:flex items-center justify-center w-2.5 resize-handle flex-shrink-0 group">
        <div className="w-px h-8 bg-border-strong group-hover:bg-accent rounded-full transition-colors" />
      </div>

      {/* Right — Browser */}
      <div className={`${mobileView === "browser" ? "flex" : "hidden"} lg:flex flex-1 min-h-0 min-w-0 p-2 bg-bg`}>
        <div className="flex-1 min-w-0">
          <BrowserView
            screenshot={screenshot} currentUrl={currentUrl}
            tabs={tabs} activeTabIndex={activeTabIndex}
            elements={elements || []}
            isConnected={isConnected} connectionState={connectionState}
            currentAction={currentAction} agentStatus={agentStatus} isManualMode={isManualMode}
            onBrowserClick={handleBrowserClick} onBrowserScroll={handleBrowserScroll} onBrowserType={handleBrowserType} onBrowserKeyPress={handleBrowserKeyPress}
            onToggleManual={handleToggleManual} onHandBack={handleHandBack} onNavigate={handleNavigate}
            onSwitchTab={handleSwitchTab} onReconnect={reconnect}
            onPause={handlePause} onResume={handleResume} onStop={handleStop} onRestartBrowser={() => requestConfirm({ title: "Restart the browser?", body: "This resets the browser session and stops any running task.", confirmLabel: "Restart", danger: true, onConfirm: () => { handleRestartBrowser(); setConfirm(null); } })}
          />
        </div>
      </div>

      {/* Mobile view switcher (hidden on desktop) */}
      <nav aria-label="Switch panel" className="lg:hidden flex items-stretch border-t border-border-strong bg-bg-surface">
        <button onClick={() => setMobileView("chat")} aria-pressed={mobileView === "chat"}
          className={`flex-1 py-3 text-xs font-semibold transition-colors ${mobileView === "chat" ? "text-accent-text bg-accent/10" : "text-text-secondary"}`}>
          Chat
        </button>
        <button onClick={() => setMobileView("browser")} aria-pressed={mobileView === "browser"}
          className={`flex-1 py-3 text-xs font-semibold transition-colors ${mobileView === "browser" ? "text-accent-text bg-accent/10" : "text-text-secondary"}`}>
          Browser{agentStatus === "running" ? " ●" : ""}
        </button>
      </nav>
    </div>
  );
}
