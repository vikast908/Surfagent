"use client";

import { useState, useEffect, useCallback, useMemo, useRef } from "react";
import type { CSSProperties } from "react";
import ChatPanel from "@/components/ChatPanel";
import BrowserView from "@/components/BrowserView";
import CommandPalette from "@/components/CommandPalette";
import type { Command } from "@/components/CommandPalette";
import { useFocusTrap } from "@/hooks/useFocusTrap";
import { useOnlineStatus } from "@/hooks/useOnlineStatus";
import { useAgent } from "@/context/AgentContext";
import type { Confidence, AgentMemory, AgentStage, AgentSummary, PartialResult, ConfirmActionRequest } from "@/context/AgentContext";

type ToastItem = { id: string; message: string; action?: { label: string; onClick: () => void } };

// Toast notification — stacks (max 3), longer dwell when it carries an action (e.g. Undo).
function Toast({ id, message, action, index, onDone }: ToastItem & { index: number; onDone: (id: string) => void }) {
  const [exiting, setExiting] = useState(false);
  useEffect(() => {
    const dwell = action ? 6000 : 2500;
    const t = setTimeout(() => setExiting(true), dwell);
    const t2 = setTimeout(() => onDone(id), dwell + 300);
    return () => { clearTimeout(t); clearTimeout(t2); };
  }, [id, action, onDone]);
  return (
    <div role="status" aria-live="polite" style={{ top: 16 + index * 52 }}
      className={`fixed left-1/2 -translate-x-1/2 z-50 flex items-center gap-3 px-4 py-2 rounded-lg bg-bg-elevated border border-border-subtle text-sm text-text-primary shadow-lg ${exiting ? "toast-exit" : "toast-enter"}`}>
      <span>{message}</span>
      {action && (
        <button onClick={() => { action.onClick(); setExiting(true); setTimeout(() => onDone(id), 200); }}
          className="text-accent-text font-semibold hover:underline focus:outline-none focus-visible:underline">
          {action.label}
        </button>
      )}
    </div>
  );
}

// Reusable confirmation dialog for destructive / irreversible actions
function ConfirmDialog({ title, body, confirmLabel, danger, onConfirm, onCancel }: {
  title: string; body?: string; confirmLabel: string; danger?: boolean;
  onConfirm: () => void; onCancel: () => void;
}) {
  const confirmRef = useRef<HTMLButtonElement>(null);
  const trapRef = useFocusTrap<HTMLDivElement>(true);
  useEffect(() => {
    confirmRef.current?.focus();
    const onKey = (e: KeyboardEvent) => { if (e.key === "Escape") onCancel(); };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onCancel]);
  return (
    <div className="fixed inset-0 z-[60] flex items-center justify-center p-4 bg-black/60" onClick={onCancel}>
      <div ref={trapRef} role="alertdialog" aria-modal="true" aria-label={title} onClick={(e) => e.stopPropagation()}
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

// Stage rail — coarse "what is the agent doing now" indicator.
const STAGES: { key: AgentStage; label: string }[] = [
  { key: "navigating", label: "Navigating" },
  { key: "reading", label: "Reading" },
  { key: "acting", label: "Acting" },
  { key: "verifying", label: "Verifying" },
];
function StageRail({ stage }: { stage: AgentStage | null }) {
  if (!stage) return null;
  const activeIdx = STAGES.findIndex((s) => s.key === stage);
  return (
    <div className="px-4 py-2 bg-bg-surface border-b border-border-subtle" role="status" aria-label={`Stage: ${stage}`}>
      <div className="flex items-center gap-1.5">
        {STAGES.map((s, i) => {
          const active = i === activeIdx;
          const done = i < activeIdx;
          return (
            <div key={s.key} className="flex items-center gap-1.5 flex-1 min-w-0 last:flex-none">
              <span className={`w-1.5 h-1.5 rounded-full flex-shrink-0 ${active ? "bg-accent animate-pulse" : done ? "bg-success" : "bg-border-strong"}`} aria-hidden="true" />
              <span className={`text-[10px] font-semibold uppercase tracking-wider truncate ${active ? "text-accent-text" : done ? "text-success" : "text-text-muted"}`}>{s.label}</span>
              {i < STAGES.length - 1 && <span className={`h-px flex-1 ${done ? "bg-success/40" : "bg-border-subtle"}`} aria-hidden="true" />}
            </div>
          );
        })}
      </div>
    </div>
  );
}

// Per-action confidence gate — explicit Approve / I'll do it / Skip before irreversible steps.
function ActionConfirmDialog({ req, onDecision }: { req: ConfirmActionRequest; onDecision: (d: "approve" | "skip" | "takeover") => void }) {
  const trapRef = useFocusTrap<HTMLDivElement>(true);
  const approveRef = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    approveRef.current?.focus();
    const onKey = (e: KeyboardEvent) => { if (e.key === "Escape") onDecision("skip"); };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onDecision]);
  return (
    <div className="fixed inset-0 z-[65] flex items-center justify-center p-4 bg-black/60">
      <div ref={trapRef} role="alertdialog" aria-modal="true" aria-label="Confirm sensitive action"
        className="w-full max-w-md bg-bg-surface border border-border-strong rounded-card shadow-2xl p-5 animate-slide-in">
        <div className="flex items-start gap-2.5 mb-3">
          <div className="w-7 h-7 rounded-full bg-warning/10 border border-warning/20 flex items-center justify-center flex-shrink-0 mt-0.5">
            <svg aria-hidden="true" className="w-4 h-4 text-warning" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
              <path strokeLinecap="round" strokeLinejoin="round" d="M12 9v2m0 4h.01m-6.938 4h13.856c1.54 0 2.502-1.667 1.732-3L13.732 4c-.77-1.333-2.694-1.333-3.464 0L3.34 16c-.77 1.333.192 3 1.732 3z" />
            </svg>
          </div>
          <div>
            <h2 className="text-base font-semibold text-text-primary">Confirm before continuing</h2>
            <p className="text-sm text-text-secondary mt-0.5">The agent wants to <span className="font-semibold text-text-primary">{req.description}</span>.</p>
          </div>
        </div>
        {req.risk && <p className="text-[12px] text-warning mb-1 pl-9"><span className="font-semibold">Risk:</span> {req.risk}</p>}
        <p className="text-[11px] text-text-muted mb-4 pl-9">Agent confidence: {req.confidence}</p>
        <div className="flex justify-end gap-2">
          <button onClick={() => onDecision("skip")}
            className="px-3.5 py-2 text-sm font-medium rounded-btn bg-bg-elevated text-text-secondary border border-border-strong hover:text-text-primary transition-colors">Skip</button>
          <button onClick={() => onDecision("takeover")}
            className="px-3.5 py-2 text-sm font-medium rounded-btn bg-warning/15 text-warning border border-warning/40 hover:bg-warning/25 transition-colors">I&apos;ll do it</button>
          <button ref={approveRef} onClick={() => onDecision("approve")}
            className="px-4 py-2 text-sm font-semibold rounded-btn bg-accent text-white hover:bg-accent-hover transition-colors">Approve</button>
        </div>
      </div>
    </div>
  );
}

// Live agent insights — self-correction notice, streamed partial results, and the
// post-run "what changed" summary. Collapsible; renders nothing when empty.
function AgentInsights({ selfCorrection, partialResults, summary, running }: {
  selfCorrection: string | null; partialResults: PartialResult[]; summary: AgentSummary | null; running: boolean;
}) {
  const [showResults, setShowResults] = useState(true);
  const [showSummary, setShowSummary] = useState(true);
  if (!selfCorrection && partialResults.length === 0 && !summary) return null;
  return (
    <div className="border-b border-border-subtle overflow-hidden">
      {selfCorrection && (
        <div role="status" className="flex items-start gap-2 px-4 py-2 bg-warning/5 tint-solid-warning animate-slide-in">
          <svg aria-hidden="true" className="w-3.5 h-3.5 text-warning animate-spin-slow mt-px flex-shrink-0" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
            <path strokeLinecap="round" strokeLinejoin="round" d="M4 4v5h.582m15.356 2A8.001 8.001 0 004.582 9m0 0H9m11 11v-5h-.581m0 0a8.003 8.003 0 01-15.357-2m15.357 2H15" />
          </svg>
          <span className="text-[11px] text-warning leading-snug min-w-0 break-words"><span className="font-semibold">Adjusting:</span> {selfCorrection}</span>
        </div>
      )}
      {partialResults.length > 0 && (
        <div className="px-4 py-2.5 animate-slide-in">
          <button onClick={() => setShowResults(!showResults)} aria-expanded={showResults} className="flex items-center gap-1.5 w-full text-left">
            <span aria-hidden="true" className="text-text-muted">{showResults ? "▾" : "▸"}</span>
            <span className="text-[11px] font-bold uppercase tracking-wider text-success">Results · {partialResults.length}</span>
            <span className="ml-auto text-[10px] text-text-muted flex items-center gap-1">
              {running && <span className="w-1.5 h-1.5 rounded-full bg-success animate-pulse" aria-hidden="true" />}
              {running ? "Gathering…" : "Complete"}
            </span>
          </button>
          {showResults && (
            <div className="mt-2 space-y-1.5">
              {partialResults.map((r, i) => (
                <pre key={i} className="bg-bg text-text-secondary text-[11px] p-2 rounded border border-border-subtle overflow-auto whitespace-pre-wrap break-all font-mono max-h-40">{r.data}</pre>
              ))}
            </div>
          )}
        </div>
      )}
      {summary && (
        <div className="px-4 py-2.5 bg-bg-surface animate-slide-in">
          <button onClick={() => setShowSummary(!showSummary)} aria-expanded={showSummary} className="flex items-center gap-1.5 w-full text-left">
            <span aria-hidden="true" className="text-text-muted">{showSummary ? "▾" : "▸"}</span>
            <span className="text-[11px] font-bold uppercase tracking-wider text-text-muted">What changed</span>
          </button>
          {showSummary && (
            <div className="mt-2 space-y-2 pl-3">
              {summary.actions.length > 0 && (
                <div>
                  <span className="text-[10px] font-semibold uppercase tracking-wider text-text-muted block mb-0.5">Actions taken</span>
                  <ul className="space-y-0.5">
                    {summary.actions.map((a, i) => (
                      <li key={i} className="text-[11px] text-text-secondary leading-snug flex gap-1.5"><span aria-hidden="true" className="text-success flex-shrink-0">✓</span><span className="min-w-0 break-words">{a}</span></li>
                    ))}
                  </ul>
                </div>
              )}
              {summary.pages.length > 0 && (
                <div className="flex flex-wrap gap-1">
                  {summary.pages.map((u, i) => {
                    let h = u; try { h = new URL(u).hostname.replace("www.", ""); } catch { /* keep raw */ }
                    return <span key={i} title={u} className="text-[10px] font-mono text-text-muted bg-bg-elevated rounded px-1.5 py-0.5 border border-border-subtle truncate max-w-[140px]">{h}</span>;
                  })}
                </div>
              )}
            </div>
          )}
        </div>
      )}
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
    isStalled, isRestarting,
    stage, partialResults, selfCorrection, summary, runHistory, confirmAction, provideActionDecision,
    pendingTask, confirmPendingTask, cancelPendingTask, reconnect,
    tabs, activeTabIndex, elements, handleSwitchTab,
    handleSendMessage, handleCredentialSubmit, handleClearChat, undoClearChat, handlePause, handleResume,
    handleStop, handleToggleManual, handleHandBack, handleBrowserClick, handleBrowserScroll,
    handleBrowserType, handleBrowserKeyPress, handleNavigate, handleRestartBrowser,
    handleExportLog, handleVaultSave, handleVaultDelete, handleMacroSave, handleMacroDelete
  } = useAgent();

  const [showSettings, setShowSettings] = useState(false);
  const [showMacros, setShowMacros] = useState(false);
  const [showHistory, setShowHistory] = useState(false);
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

  // Toast queue (max 3, stacked) + network reachability
  const [toastStack, setToastStack] = useState<ToastItem[]>([]);
  const toastIdRef = useRef(0);
  const online = useOnlineStatus();
  const pushToast = useCallback((message: string, action?: ToastItem["action"]) => {
    toastIdRef.current += 1;
    const id = `t${toastIdRef.current}`;
    setToastStack((s) => [...s, { id, message, action }].slice(-3));
  }, []);
  const dismissToast = useCallback((id: string) => setToastStack((s) => s.filter((t) => t.id !== id)), []);
  // Bridge the context's single-toast signal into the local stack.
  useEffect(() => {
    if (toast) { pushToast(toast); setToast(null); }
  }, [toast, setToast, pushToast]);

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
      body: "This clears the current conversation and history. You can undo right after, or export it first for a copy.",
      confirmLabel: "Clear & start new", danger: true,
      onConfirm: () => { handleClearChat(); setConfirm(null); pushToast("Chat cleared", { label: "Undo", onClick: undoClearChat }); },
    });
  }, [messages.length, handleClearChat, requestConfirm, pushToast, undoClearChat]);

  // ⌘/Ctrl+K command palette — every primary action, keyboard-first.
  const isActive = agentStatus === "running" || agentStatus === "paused" || agentStatus === "takeover";
  const commands = useMemo<Command[]>(() => {
    const cmds: Command[] = [{ id: "new-chat", group: "Chat", label: "New chat", run: requestClearChat }];
    if (messages.length > 0) cmds.push({ id: "export", group: "Chat", label: "Export session log", run: handleExportLog });
    if (agentStatus === "running") cmds.push({ id: "pause", group: "Agent", label: "Pause", run: handlePause });
    if (agentStatus === "paused" && !isManualMode) cmds.push({ id: "resume", group: "Agent", label: "Resume", run: handleResume });
    if (isActive) cmds.push({ id: "stop", group: "Agent", label: "Stop task", run: handleStop });
    cmds.push(isManualMode
      ? { id: "handback", group: "Agent", label: "Hand control back to agent", hint: "Esc", run: handleHandBack }
      : { id: "takeover", group: "Agent", label: "Take control of the browser", run: handleToggleManual });
    cmds.push({ id: "settings", group: "Open", label: "Settings", run: () => { setShowSettings(true); setShowMacros(false); setShowHistory(false); } });
    cmds.push({ id: "macros", group: "Open", label: "Macros", run: () => { setShowMacros(true); setShowSettings(false); setShowHistory(false); } });
    cmds.push({ id: "history", group: "Open", label: "Run history", run: () => { setShowHistory(true); setShowMacros(false); setShowSettings(false); } });
    cmds.push({ id: "theme", group: "Prefs", label: theme === "dark" ? "Switch to light theme" : "Switch to dark theme", run: () => setTheme(theme === "dark" ? "light" : "dark") });
    if (connectionState === "disconnected") cmds.push({ id: "reconnect", group: "System", label: "Reconnect", run: reconnect });
    macros.forEach((m) => cmds.push({ id: `macro-${m.id}`, group: "Run macro", label: m.title, run: () => handleSendMessage(m.prompt) }));
    return cmds;
  }, [messages.length, agentStatus, isManualMode, isActive, theme, connectionState, macros,
      requestClearChat, handleExportLog, handlePause, handleResume, handleStop, handleHandBack, handleToggleManual, setTheme, reconnect, handleSendMessage]);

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
    <div className="h-[100dvh] flex flex-col bg-bg overflow-hidden">
      <a href="#main-content" className="skip-link">Skip to content</a>

      {toastStack.map((t, i) => (
        <Toast key={t.id} id={t.id} message={t.message} action={t.action} index={i} onDone={dismissToast} />
      ))}

      <CommandPalette commands={commands} />

      {/* Visually-hidden live region: announces agent state to screen readers */}
      <div aria-live="polite" className="sr-only">
        {statusLabel}{currentAction ? `. ${currentAction}` : ""}
      </div>

      {/* Global connection / offline banner — never a silent dead end */}
      {(connectionState === "disconnected" || !online) && (
        <div role="alert" className="flex items-center justify-center gap-3 px-4 py-1.5 bg-error/15 tint-solid-error border-b border-error/30 text-xs font-medium text-error">
          <span>{!online ? "You're offline — check your network connection." : "Disconnected from the agent server."}</span>
          {online && connectionState === "disconnected" && (
            <button onClick={reconnect} className="font-semibold underline hover:no-underline focus:outline-none focus-visible:no-underline">Reconnect</button>
          )}
        </div>
      )}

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

      {/* Per-action confidence gate — explicit approval before irreversible steps */}
      {confirmAction && (
        <ActionConfirmDialog req={confirmAction} onDecision={provideActionDecision} />
      )}

      <div id="main-content" tabIndex={-1} className="flex-1 flex flex-col lg:flex-row min-h-0 focus:outline-none">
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

            {/* History toggle */}
            <button onClick={() => { setShowHistory(!showHistory); setShowMacros(false); setShowSettings(false); }}
              aria-label="Run history" aria-expanded={showHistory} aria-pressed={showHistory}
              className={`p-2 rounded border transition-colors min-h-[32px] min-w-[32px] flex items-center justify-center ${showHistory ? "bg-accent/10 text-accent-text border-accent/40" : "bg-transparent text-text-secondary border-border-strong hover:bg-bg-elevated hover:text-text-primary"}`}>
              <svg aria-hidden="true" className="w-4 h-4" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
                <path strokeLinecap="round" strokeLinejoin="round" d="M12 8v4l3 3m6-3a9 9 0 11-18 0 9 9 0 0118 0z" />
              </svg>
            </button>

            {/* Macros toggle */}
            <button onClick={() => { setShowMacros(!showMacros); setShowSettings(false); setShowHistory(false); }}
              aria-label="Saved macros" aria-expanded={showMacros} aria-pressed={showMacros}
              className={`p-2 rounded border transition-colors min-h-[32px] min-w-[32px] flex items-center justify-center ${showMacros ? "bg-accent/10 text-accent-text border-accent/40" : "bg-transparent text-text-secondary border-border-strong hover:bg-bg-elevated hover:text-text-primary"}`}>
              <svg aria-hidden="true" className="w-4 h-4" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
                <path strokeLinecap="round" strokeLinejoin="round" d="M5 5a2 2 0 012-2h10a2 2 0 012 2v16l-7-3.5L5 21V5z" />
              </svg>
            </button>

            {/* Settings toggle */}
            <button onClick={() => { setShowSettings(!showSettings); setShowMacros(false); setShowHistory(false); }}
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

        {/* Stage rail — what the agent is doing right now */}
        {agentStatus === "running" && <StageRail stage={stage} />}

        {/* Live insights — self-correction, streamed partial results, what-changed summary */}
        <AgentInsights selfCorrection={selfCorrection} partialResults={partialResults} summary={summary} running={agentStatus === "running"} />

        {/* Run history panel */}
        {showHistory && (
          <div className="px-4 py-3 border-b border-border-subtle bg-bg-elevated/30 space-y-2 animate-slide-in">
            <span className="text-sm font-semibold text-text-primary">Run history</span>
            <p className="text-[11px] text-text-muted -mt-1">Past tasks. Re-run any with one click.</p>
            {runHistory.length === 0 ? (
              <p className="text-xs text-text-muted">No past runs yet. Completed tasks show up here.</p>
            ) : (
              [...runHistory].reverse().map((r) => (
                <div key={r.id} className="flex items-start gap-2 bg-bg-elevated rounded-md px-3 py-2 border border-border-subtle">
                  <span className={`w-2 h-2 rounded-full mt-1.5 flex-shrink-0 ${r.outcome === "completed" ? "bg-success" : r.outcome === "error" ? "bg-error" : "bg-text-muted"}`} aria-hidden="true" />
                  <div className="flex-1 min-w-0">
                    <p className="text-xs text-text-primary font-medium line-clamp-2">{r.instruction}</p>
                    <p className="text-[10px] text-text-muted capitalize">{r.outcome || "—"} · {r.steps.length} steps</p>
                  </div>
                  <button onClick={() => { handleSendMessage(r.instruction); setShowHistory(false); }} aria-label={`Re-run: ${r.instruction}`}
                    className="p-2 rounded bg-accent/10 text-accent-text border border-accent/30 hover:bg-accent/20 transition-colors min-h-[32px] min-w-[32px] flex items-center justify-center">
                    <svg aria-hidden="true" className="w-3.5 h-3.5" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
                      <path strokeLinecap="round" strokeLinejoin="round" d="M4 4v5h.582m15.356 2A8.001 8.001 0 004.582 9m0 0H9m11 11v-5h-.581m0 0a8.003 8.003 0 01-15.357-2m15.357 2H15" />
                    </svg>
                  </button>
                </div>
              ))
            )}
          </div>
        )}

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
            isStalled={isStalled} isRestarting={isRestarting}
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
    </div>
  );
}
