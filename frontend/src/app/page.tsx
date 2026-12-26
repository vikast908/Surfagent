"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import type { CSSProperties } from "react";
import BrowserView from "@/components/BrowserView";
import ChatPanel from "@/components/ChatPanel";
import CommandPalette from "@/components/CommandPalette";
import type { Command } from "@/components/CommandPalette";
import { ApprovalDialog, ConfirmDialog } from "@/components/dialogs";
import type { ConfirmOptions } from "@/components/dialogs";
import LoginPrompt from "@/components/LoginPrompt";
import PairingScreen from "@/components/PairingScreen";
import { HistoryPanel, MacrosPanel, SettingsPanel } from "@/components/panels";
import RunDetails from "@/components/RunDetails";
import { Button, IconButton } from "@/components/ui";
import { useAgent } from "@/context/AgentContext";
import { useOnlineStatus } from "@/hooks/useOnlineStatus";
import type { RunStatus } from "@/lib/protocol";
import { readStored, writeStored } from "@/lib/storage";
import { T, track } from "@/lib/telemetry";

type PanelName = "history" | "macros" | "settings";
const PANELS: { name: PanelName; label: string; icon: "history" | "macro" | "settings" }[] = [
  { name: "history", label: "History", icon: "history" },
  { name: "macros", label: "Macros", icon: "macro" },
  { name: "settings", label: "Settings", icon: "settings" },
];
const STATUS: Record<RunStatus, { label: string; dot: string }> = {
  running: { label: "Running", dot: "bg-accent-text" },
  paused: { label: "Paused", dot: "bg-warning" },
  waiting: { label: "Needs your answer", dot: "bg-warning" },
  takeover: { label: "You have control", dot: "bg-warning" },
  stopping: { label: "Stopping", dot: "bg-warning" },
  completed: { label: "Completed", dot: "bg-success" },
  incomplete: { label: "Not finished", dot: "bg-warning" },
  stopped: { label: "Stopped", dot: "bg-text-muted" },
  failed: { label: "Failed", dot: "bg-error" },
};
const MIN_CHAT_WIDTH = 340;
const MAX_CHAT_WIDTH = 700;
const clampWidth = (width: number) => Math.max(MIN_CHAT_WIDTH, Math.min(MAX_CHAT_WIDTH, width));
const UNDO_MS = 8000;

function UndoToast({ onUndo, onDone }: { onUndo: () => void; onDone: () => void }) {
  const [held, setHeld] = useState(false);
  useEffect(() => {
    if (held) return;
    const timer = setTimeout(onDone, UNDO_MS);
    return () => clearTimeout(timer);
  }, [held, onDone]);
  return (
    <div className="fixed inset-x-0 top-4 z-toast flex justify-center pointer-events-none">
      <div role="status" onMouseEnter={() => setHeld(true)} onMouseLeave={() => setHeld(false)} onFocus={() => setHeld(true)} onBlur={() => setHeld(false)}
        className="flex items-center gap-3 pl-4 pr-1 py-1 pointer-events-auto rounded-btn bg-bg-elevated border border-border-strong text-sm text-text-primary shadow-overlay animate-slide-in">
        Chat cleared <Button onClick={() => { onUndo(); onDone(); }}>Undo</Button>
      </div>
    </div>
  );
}

function useChatWidth() {
  const [width, setWidth] = useState(460);
  useEffect(() => {
    const saved = Number(readStored("surfagent_chatwidth"));
    if (saved) setWidth(clampWidth(saved));
  }, []);
  const save = (next: number) => writeStored("surfagent_chatwidth", String(next));
  const handle = {
    onPointerDown: (e: React.PointerEvent) => { e.preventDefault(); e.currentTarget.setPointerCapture(e.pointerId); },
    onPointerMove: (e: React.PointerEvent) => { if (e.currentTarget.hasPointerCapture(e.pointerId)) setWidth(clampWidth(e.clientX)); },
    onLostPointerCapture: () => save(width),
    onKeyDown: (e: React.KeyboardEvent) => {
      const next = { ArrowLeft: width - 16, ArrowRight: width + 16, Home: MIN_CHAT_WIDTH, End: MAX_CHAT_WIDTH }[e.key];
      if (next === undefined) return;
      e.preventDefault();
      setWidth(clampWidth(next));
      save(clampWidth(next));
    },
  };
  return { width, handle };
}

export default function Home() {
  const agent = useAgent();
  const { run, isActive, isManualMode, isConnected, connectionState, control, startTask, clearChat, exportChat, undoClearChat, setNotice, setTheme } = agent;
  const online = useOnlineStatus();
  const chat = useChatWidth();
  const [draft, setDraft] = useState("");
  const [panel, setPanel] = useState<PanelName | null>(null);
  const [mobileView, setMobileView] = useState<"chat" | "browser">("chat");
  const [confirmation, setConfirmation] = useState<ConfirmOptions | null>(null);
  const [canUndoClear, setCanUndoClear] = useState(false);
  const hideUndo = useCallback(() => setCanUndoClear(false), []);

  const status = run?.status;
  const pending = run?.pending ?? null;

  // On small screens, show the pane that needs attention.
  const loginId = pending?.kind === "login" ? pending.loginId : null;
  useEffect(() => { if (loginId) setMobileView("chat"); }, [loginId]);
  useEffect(() => { if (status === "takeover") setMobileView("browser"); }, [status]);

  const draftRef = useRef(draft);
  draftRef.current = draft;
  const runTask = useCallback(async (task: string, replace: boolean) => {
    if (!(await startTask(task, replace))) return;
    // The draft is kept until the server accepts it.
    if (draftRef.current.trim() === task) setDraft("");
    setPanel(null);
    setMobileView("browser");
  }, [startTask]);
  const submitTask = useCallback((task: string) => {
    if (!isActive) return void runTask(task, false);
    setConfirmation({
      title: "Replace the current task?",
      body: "The running task is stopped first. Anything it already did on a site stays done.",
      confirmLabel: "Replace task", danger: true, onConfirm: () => void runTask(task, true),
    });
  }, [isActive, runTask]);
  const rerun = useCallback((task: string) => { track(T.rerun); submitTask(task); }, [submitTask]);
  const runMacro = useCallback((task: string) => { track(T.macroRun); submitTask(task); }, [submitTask]);

  const askToClear = useCallback(() => setConfirmation({
    title: "Clear this chat?",
    body: "This removes the messages shown here. History and any running task aren't affected.",
    confirmLabel: "Clear chat", danger: true, onConfirm: () => { clearChat(); setCanUndoClear(true); },
  }), [clearChat]);
  const askToRestart = useCallback(() => setConfirmation({
    title: "Restart the browser?",
    body: "Open pages close and any running task stops. You stay signed in to sites.",
    confirmLabel: "Restart browser", danger: true, onConfirm: () => void control("restart_browser"),
  }), [control]);
  const askToClearSession = useCallback(() => setConfirmation({
    title: "Clear cookies and sign-ins?",
    body: "The browser restarts signed out of every site, and any running task stops. Saved logins are kept.",
    confirmLabel: "Clear and restart", danger: true, onConfirm: () => void control("clear_session"),
  }), [control]);

  const { theme, reconnect } = agent;
  const macroItems = agent.macros.items;
  const hasMessages = agent.messages.length > 0;
  const commands = useMemo<Command[]>(() => {
    const list: Command[] = [];
    const add = (when: boolean, id: string, group: string, label: string, action: () => void, hint?: string) => {
      if (when) list.push({ id, group, label, hint, run: action });
    };
    add(isConnected && status === "running", "pause", "Task", "Pause task", () => void control("pause"));
    add(isConnected && status === "paused", "resume", "Task", "Resume task", () => void control("resume"));
    add(isConnected && isActive && status !== "stopping", "stop", "Task", "Stop task", () => void control("stop"));
    add(isConnected && isManualMode, "handback", "Browser", isActive ? "Hand control back" : "Finish using the browser", () => void control("handback"), "Esc");
    add(isConnected && !isManualMode && status !== "stopping", "takeover", "Browser", "Take control of the browser", () => void control("takeover"));
    add(isConnected, "restart", "Browser", "Restart browser", askToRestart);
    PANELS.forEach(({ name, label }) => add(true, name, "Open", label, () => { setPanel(name); setMobileView("chat"); }));
    add(hasMessages, "export", "Chat", "Export chat", exportChat);
    add(hasMessages, "clear", "Chat", "Clear chat", askToClear);
    add(true, "theme", "Settings", theme === "dark" ? "Use light theme" : "Use dark theme", () => setTheme(theme === "dark" ? "light" : "dark"));
    add(connectionState === "disconnected", "reconnect", "Connection", "Reconnect", reconnect);
    macroItems.forEach((macro) => add(isConnected, `macro-${macro.id}`, "Macro", `Run ${macro.title}`, () => runMacro(macro.prompt)));
    return list;
  }, [isConnected, status, isActive, isManualMode, hasMessages, theme, connectionState, macroItems, control, askToRestart, exportChat, askToClear, setTheme, reconnect, runMacro]);

  if (connectionState === "unpaired") return <PairingScreen onPair={agent.pair} error={agent.pairError} />;

  const connectionLabel = { connecting: "Connecting", reconnecting: "Reconnecting", disconnected: "Disconnected", connected: "Ready" }[connectionState];
  const badge = !isConnected
    ? { label: connectionLabel, dot: "bg-error" }
    : isManualMode ? STATUS.takeover : status ? STATUS[status] : { label: connectionLabel, dot: "bg-success" };
  const approval = pending?.kind === "confirm" ? pending : null;

  return (
    <div className="h-dvh flex flex-col bg-bg overflow-hidden">
      <a href="#main-content" className="skip-link">Skip to content</a>
      {canUndoClear && <UndoToast onUndo={undoClearChat} onDone={hideUndo} />}
      <CommandPalette commands={commands} suspended={Boolean(approval)} />
      {approval ? (
        <ApprovalDialog key={approval.actionId} request={approval} disabled={!isConnected} onDecision={agent.decide} />
      ) : confirmation && (
        <ConfirmDialog {...confirmation} onCancel={() => setConfirmation(null)} onConfirm={() => { setConfirmation(null); confirmation.onConfirm(); }} />
      )}

      {!online ? (
        <p role="alert" className="px-4 py-2 text-center text-xs text-error bg-error/10 border-b border-error/40">You&apos;re offline. Websites won&apos;t load until your network is back.</p>
      ) : connectionState === "disconnected" && (
        <div role="alert" className="flex items-center justify-center gap-3 px-4 py-1 text-xs text-error bg-error/10 border-b border-error/40">
          Can&apos;t reach the agent server. <Button onClick={reconnect}>Reconnect</Button>
        </div>
      )}
      {agent.pairError && (
        <div role="alert" className="flex items-center gap-3 pl-4 pr-2 py-1 text-xs text-error bg-error/10 border-b border-error/40">
          <span className="flex-1 min-w-0 break-words">{agent.pairError}</span>
          <IconButton icon="close" label="Dismiss" onClick={agent.dismissPairError} />
        </div>
      )}
      {agent.notice && (
        <div role="alert" className="flex items-center gap-3 pl-4 pr-2 py-1 text-xs text-error bg-error/10 border-b border-error/40">
          <span className="flex-1 min-w-0 break-words">{agent.notice}</span>
          <IconButton icon="close" label="Dismiss" onClick={() => setNotice(null)} />
        </div>
      )}

      <main id="main-content" className="flex flex-col lg:flex-row flex-1 min-h-0">
        <div style={{ "--chat-width": `${chat.width}px` } as CSSProperties}
          className={`${mobileView === "chat" ? "flex" : "hidden"} lg:flex flex-col flex-1 lg:flex-none lg:w-chat min-h-0 min-w-0`}>
          <header className="flex items-center gap-1 px-4 py-2 border-b border-border-subtle">
            <h1 className="text-sm font-semibold text-text-primary">SurfAgent</h1>
            <p role="status" className="flex items-center gap-1.5 ml-2 mr-auto text-xs text-text-secondary">
              <span aria-hidden="true" className={`w-2 h-2 rounded-full ${badge.dot}`} />{badge.label}
            </p>
            {PANELS.map(({ name, label, icon }) => (
              <IconButton key={name} icon={icon} label={label} active={panel === name} aria-expanded={panel === name} onClick={() => setPanel(panel === name ? null : name)} />
            ))}
          </header>
          {panel === "history" && <HistoryPanel history={agent.history} isConnected={isConnected} request={agent.request} notify={setNotice} onRun={rerun} />}
          {panel === "macros" && <MacrosPanel macros={agent.macros} isConnected={isConnected} request={agent.request} notify={setNotice} confirm={setConfirmation} onRun={runMacro} />}
          {panel === "settings" && (
            <SettingsPanel logins={agent.logins} isConnected={isConnected} request={agent.request} notify={setNotice} confirm={setConfirmation}
              soundEnabled={agent.soundEnabled} onSoundChange={agent.setSoundEnabled} theme={theme} onThemeChange={setTheme} onClearSession={askToClearSession} />
          )}
          {run && !panel && !loginId && <RunDetails run={run} isActive={isActive} />}
          <ChatPanel messages={agent.messages} liveSteps={isActive ? run!.steps : []} draft={draft} onDraftChange={setDraft} onSubmit={submitTask}
            onClear={askToClear} onExport={exportChat} isConnected={isConnected} isSending={agent.busy === "task"}>
            {pending?.kind === "login" && (
              <LoginPrompt key={pending.loginId} request={pending} disabled={!isConnected} onSubmit={agent.submitLogin} onChoose={agent.chooseLogin} onTakeOver={() => void control("takeover")} />
            )}
          </ChatPanel>
        </div>

        <div role="separator" aria-orientation="vertical" aria-label="Resize chat" tabIndex={0} {...chat.handle}
          aria-valuemin={MIN_CHAT_WIDTH} aria-valuemax={MAX_CHAT_WIDTH} aria-valuenow={chat.width}
          className="hidden lg:block w-2 flex-shrink-0 border-x border-border-subtle bg-bg-surface cursor-col-resize touch-none transition-colors duration-150 hover:bg-accent/40" />

        <div className={`${mobileView === "browser" ? "flex" : "hidden"} lg:flex flex-1 min-h-0 min-w-0 p-2`}>
          <BrowserView frame={agent.frame} browserState={agent.browser.state} connectionState={connectionState} run={run} isActive={isActive}
            isManualMode={isManualMode} isStalled={agent.isStalled} busy={agent.busy} onControl={control} onInput={agent.sendInput} onRestart={askToRestart} onReconnect={reconnect} />
        </div>

        <nav aria-label="View" className="lg:hidden flex border-t border-border-strong bg-bg-surface">
          {(["chat", "browser"] as const).map((view) => (
            <button key={view} type="button" aria-pressed={mobileView === view} onClick={() => setMobileView(view)}
              className={`flex-1 min-h-touch text-sm font-semibold border-t-2 ${mobileView === view ? "border-accent text-text-primary" : "border-transparent text-text-secondary"}`}>
              {view === "chat" ? "Chat" : "Browser"}
            </button>
          ))}
        </nav>
      </main>
    </div>
  );
}
