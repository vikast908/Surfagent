"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import type { CSSProperties, ReactNode } from "react";
import BrowserView from "@/components/BrowserView";
import ChatPanel from "@/components/ChatPanel";
import CommandPalette from "@/components/CommandPalette";
import type { Command } from "@/components/CommandPalette";
import { ApprovalSheet, ConfirmDialog } from "@/components/dialogs";
import type { ConfirmOptions } from "@/components/dialogs";
import LoginPrompt from "@/components/LoginPrompt";
import PairingScreen from "@/components/PairingScreen";
import { HistoryPanel, MacrosPanel, SettingsPanel } from "@/components/panels";
import RunStrap from "@/components/RunStrap";
import StepFeed from "@/components/StepFeed";
import { Button, Icon, IconButton, Logo } from "@/components/ui";
import { useAgent } from "@/context/AgentContext";
import { useOnlineStatus } from "@/hooks/useOnlineStatus";
import { readStored, writeStored } from "@/lib/storage";
import { T, track } from "@/lib/telemetry";

type PanelName = "history" | "macros" | "settings";
const PANELS: { name: PanelName; label: string }[] = [
  { name: "history", label: "History" },
  { name: "macros", label: "Macros" },
  { name: "settings", label: "Settings" },
];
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
    <div className="fixed inset-x-0 top-14 z-toast flex justify-center pointer-events-none">
      <div role="status" onMouseEnter={() => setHeld(true)} onMouseLeave={() => setHeld(false)} onFocus={() => setHeld(true)} onBlur={() => setHeld(false)}
        className="flex items-center gap-3 pl-4 pr-1 py-1 pointer-events-auto rounded-card bg-bg-surface text-sm font-medium text-text-primary shadow-overlay animate-slide-in">
        Chat cleared <Button onClick={() => { onUndo(); onDone(); }}>Undo</Button>
      </div>
    </div>
  );
}

function Banner({ onDismiss, children }: { onDismiss?: () => void; children: ReactNode }) {
  return (
    <div role="alert" className="flex items-center gap-2.5 min-h-control pl-4 pr-2 py-1 text-sm text-error bg-error/10 border-b border-error/40 animate-slide-in">
      <Icon name="warning" className="w-5 h-5" />
      <span className="flex-1 min-w-0 break-words">{children}</span>
      {onDismiss && <IconButton icon="close" label="Dismiss" onClick={onDismiss} />}
    </div>
  );
}

function useChatWidth() {
  const [width, setWidth] = useState(400);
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
  const [revealCount, setRevealCount] = useState(0);
  const [confirmation, setConfirmation] = useState<ConfirmOptions | null>(null);
  const [canUndoClear, setCanUndoClear] = useState(false);
  const hideUndo = useCallback(() => setCanUndoClear(false), []);

  const status = run?.status;
  const pending = run?.pending ?? null;

  // On small screens, show the pane that needs attention.
  const loginId = pending?.kind === "login" ? pending.loginId : null;
  const approval = pending?.kind === "confirm" && status !== "stopping" ? pending : null;
  const approvalId = approval?.actionId;
  useEffect(() => {
    if (!loginId) return;
    setPanel(null);
    setMobileView("chat");
  }, [loginId]);
  useEffect(() => { if (isManualMode || approvalId) setMobileView("browser"); }, [isManualMode, approvalId]);

  const seeAnswer = () => {
    setPanel(null);
    setMobileView("chat");
    setRevealCount((count) => count + 1);
  };
  const closePanel = () => {
    document.getElementById(`open-${panel}`)?.focus();
    setPanel(null);
  };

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

  const { isDark, reconnect } = agent;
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
    add(true, "theme", "Settings", isDark ? "Use light theme" : "Use dark theme", () => setTheme(isDark ? "light" : "dark"));
    add(connectionState === "disconnected", "reconnect", "Connection", "Reconnect", reconnect);
    macroItems.forEach((macro) => add(isConnected, `macro-${macro.id}`, "Macro", `Run ${macro.title}`, () => runMacro(macro.prompt)));
    return list;
  }, [isConnected, status, isActive, isManualMode, hasMessages, isDark, connectionState, macroItems, control, askToRestart, exportChat, askToClear, setTheme, reconnect, runMacro]);

  if (connectionState === "unpaired") return <PairingScreen onPair={agent.pair} error={agent.pairError} />;

  const views = {
    history: <HistoryPanel history={agent.history} isConnected={isConnected} request={agent.request} notify={setNotice} onRun={rerun} />,
    macros: <MacrosPanel macros={agent.macros} isConnected={isConnected} request={agent.request} notify={setNotice} confirm={setConfirmation} onRun={runMacro} />,
    settings: (
      <SettingsPanel logins={agent.logins} isConnected={isConnected} request={agent.request} notify={setNotice} confirm={setConfirmation}
        soundEnabled={agent.soundEnabled} onSoundChange={agent.setSoundEnabled} theme={agent.theme} onThemeChange={setTheme} onClearSession={askToClearSession} />
    ),
  };
  const inChat = mobileView === "chat" ? "flex" : "hidden";
  const inBrowser = mobileView === "browser" ? "flex" : "hidden";

  return (
    <div style={{ "--chat-width": `${chat.width}px` } as CSSProperties} className="h-dvh flex flex-col bg-bg overflow-hidden">
      <a href="#main-content" className="skip-link">Skip to content</a>
      {canUndoClear && <UndoToast onUndo={undoClearChat} onDone={hideUndo} />}
      <CommandPalette commands={commands} suspended={Boolean(approval)} />
      {!approval && confirmation && (
        <ConfirmDialog {...confirmation} onCancel={() => setConfirmation(null)} onConfirm={() => { setConfirmation(null); confirmation.onConfirm(); }} />
      )}

      {!online && <Banner>You&apos;re offline. Websites won&apos;t load until your network is back.</Banner>}
      {agent.pairError && <Banner onDismiss={agent.dismissPairError}>{agent.pairError}</Banner>}
      {agent.notice && <Banner onDismiss={() => setNotice(null)}>{agent.notice}</Banner>}

      <main id="main-content" className="grid flex-1 min-h-0 grid-cols-1 grid-rows-phone lg:grid-cols-desk lg:grid-rows-desk">
        <div className={`${inChat} lg:flex col-start-1 row-start-1 row-span-2 lg:row-span-3 flex-col min-h-0 min-w-0 bg-bg-surface`}>
          <header className="flex flex-shrink-0 items-center justify-between gap-2 pl-4 pr-1 sm:pr-2 py-2 border-b border-border-subtle">
            <h1 className="flex items-center gap-2 text-lg font-bold font-wide text-text-primary">
              <Logo className="w-6 h-6 max-[379px]:hidden" />SurfAgent
            </h1>
            <div role="group" aria-label="Open" className="flex">
              {PANELS.map(({ name, label }) => (
                <button key={name} id={`open-${name}`} type="button" aria-expanded={panel === name} onClick={() => setPanel(panel === name ? null : name)}
                  className={`min-h-control px-1 min-[360px]:px-2.5 text-sm font-medium rounded-btn transition-colors duration-150 ${panel === name ? "bg-bg-elevated text-text-primary" : "text-text-secondary hover:text-text-primary hover:bg-bg-elevated"}`}>
                  {label}
                </button>
              ))}
            </div>
          </header>
          <ChatPanel messages={agent.messages} draft={draft} onDraftChange={setDraft} onSubmit={submitTask} onClear={askToClear} onExport={exportChat}
            isConnected={isConnected} isSending={agent.busy === "task"} panel={panel && views[panel]} onClosePanel={closePanel} isLocked={Boolean(loginId)} revealCount={revealCount}>
            {pending?.kind === "login" && (
              <LoginPrompt key={pending.loginId} request={pending} disabled={!isConnected} onSubmit={agent.submitLogin} onChoose={agent.chooseLogin} onTakeOver={() => void control("takeover")} />
            )}
          </ChatPanel>
        </div>

        <div role="separator" aria-orientation="vertical" aria-label="Resize chat" tabIndex={0} {...chat.handle}
          aria-valuemin={MIN_CHAT_WIDTH} aria-valuemax={MAX_CHAT_WIDTH} aria-valuenow={chat.width}
          className="hidden lg:block row-start-1 lg:row-span-3 lg:col-start-2 bg-border-subtle cursor-col-resize touch-none transition-colors duration-150 hover:bg-accent-text focus-visible:bg-accent-text" />

        <div className={`${inBrowser} lg:flex col-start-1 row-start-1 ${isManualMode ? "max-lg:row-span-2" : ""} lg:col-start-3 min-h-0 min-w-0`}>
          <BrowserView frame={agent.frame} browserState={agent.browser.state} connectionState={connectionState} isActive={isActive}
            isManualMode={isManualMode} isLocked={Boolean(approval)} onControl={control} onInput={agent.sendInput} onRestart={askToRestart} />
        </div>
        <div className="col-start-1 row-start-3 lg:row-start-2 lg:col-start-3 min-w-0">
          <RunStrap run={run} isActive={isActive} isManualMode={isManualMode} isStalled={agent.isStalled} connectionState={connectionState}
            browserState={agent.browser.state} busy={agent.busy} onControl={(action) => void control(action)} onReconnect={reconnect}
            onRetry={rerun} onSeeChat={mobileView === "browser" ? seeAnswer : undefined} />
        </div>
        <div className={`${isManualMode || mobileView === "chat" ? "hidden" : ""} lg:block col-start-1 row-start-2 lg:row-start-3 lg:col-start-3 min-h-0 min-w-0 overflow-y-auto`}>
          <StepFeed run={run} isActive={isActive} showReason={!approval} />
        </div>
        {approval && <ApprovalSheet key={approval.actionId} request={approval} reason={run?.plan} connectionState={connectionState} onDecision={agent.decide} onStop={() => void control("stop")} onReconnect={reconnect} />}

        <nav aria-label="View" className="lg:hidden col-start-1 row-start-4 flex bg-bg-surface">
          {(["chat", "browser"] as const).map((view) => (
            <button key={view} type="button" aria-pressed={mobileView === view} onClick={() => setMobileView(view)}
              className={`flex-1 min-h-touch text-sm font-semibold border-t-2 transition-colors duration-150 ${mobileView === view ? "border-accent-text text-text-primary" : "border-transparent text-text-secondary"}`}>
              {view === "chat" ? "Chat" : "Browser"}
            </button>
          ))}
        </nav>
      </main>
    </div>
  );
}
