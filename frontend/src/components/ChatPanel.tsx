"use client";

import { memo, useCallback, useEffect, useMemo, useRef, useState } from "react";
import type { ReactNode } from "react";
import { MAX_TASK_LENGTH, hostOf } from "@/lib/protocol";
import type { StepEntry } from "@/lib/protocol";
import { OUTCOME } from "@/lib/runState";
import type { ChatMessage } from "@/lib/runState";
import { StepList } from "@/components/StepFeed";
import { Button, Icon, IconButton, Spinner } from "@/components/ui";

const EXAMPLES = [
  "Find the cheapest direct flight from Mumbai to Delhi next Friday",
  "Compare the price of a Kindle on two shops",
  "Look up tomorrow's weather in Mumbai",
];
const NEAR_BOTTOM_PX = 120;

function StepGroup({ steps, plans }: { steps: StepEntry[]; plans: string[] }) {
  const count = (status: StepEntry["status"]) => steps.filter((step) => step.status === status).length;
  const notes = [`${count("done")} done`, count("failed") && `${count("failed")} failed`, count("skipped") && `${count("skipped")} skipped`];
  return (
    <details className="text-sm text-text-muted">
      <summary className="cursor-pointer min-h-control flex items-center underline decoration-border-strong underline-offset-4 transition-colors duration-150 hover:text-text-primary">Steps: {notes.filter(Boolean).join(", ")}</summary>
      <div className="max-h-panel overflow-y-auto py-1 space-y-4">
        <StepList steps={steps} />
        {plans.length > 0 && (
          <div>
            <p className="mb-1 font-semibold text-text-secondary">What it planned</p>
            <ol className="list-decimal pl-5 space-y-1">{plans.map((plan, index) => <li key={index} className="break-words">{plan}</li>)}</ol>
          </div>
        )}
      </div>
    </details>
  );
}

function CopyButton({ text, className }: { text: string; className?: string }) {
  const [state, setState] = useState<"idle" | "copied" | "failed">("idle");
  useEffect(() => {
    if (state === "idle") return;
    const timer = setTimeout(() => setState("idle"), 2000);
    return () => clearTimeout(timer);
  }, [state]);
  const label = { idle: "Copy message", copied: "Copied", failed: "Copy failed. Select the text instead." }[state];
  return (
    <IconButton className={className} icon={state === "copied" ? "check" : state === "failed" ? "close" : "copy"} label={label}
      onClick={() => {
        Promise.resolve().then(() => navigator.clipboard.writeText(text)).then(() => setState("copied"), () => setState("failed"));
      }} />
  );
}

const NO_PLANS: string[] = [];

const Message = memo(function Message({ message, plans, answer }: { message: ChatMessage; plans: string[]; answer?: "done" | "partial" }) {
  const steps = message.steps && message.steps.length > 0 && <StepGroup steps={message.steps} plans={plans} />;
  if (message.role === "user") {
    return <p className="pt-7 mt-7 border-t border-border-subtle first:pt-0 first:mt-0 first:border-t-0 text-lg font-semibold text-text-primary whitespace-pre-wrap break-words">{message.content}</p>;
  }
  if (message.role === "error") {
    return (
      <div role="alert" className="flex items-start gap-2.5 text-sm text-error bg-error/10 border border-error/40 rounded-btn px-3 py-2.5">
        <Icon name="warning" className="w-5 h-5" />
        <div className="min-w-0 break-words">{message.content}{steps}</div>
      </div>
    );
  }
  if (message.role === "data") {
    return (
      <section aria-label={`Found on ${hostOf(message.url || "")}`} className="bg-bg border border-border-subtle rounded-card animate-slide-in">
        <div className="flex items-center justify-between gap-2 pl-4 pr-1.5 pt-1.5">
          <p className="min-w-0 truncate text-sm font-semibold text-accent-text">Found on {hostOf(message.url || "")}</p>
          <CopyButton text={message.content} />
        </div>
        <div tabIndex={0} role="group" aria-label="Extracted data" className="max-h-panel overflow-auto px-4 pb-4 text-base text-text-primary tabular-nums whitespace-pre-wrap break-words">{message.content}</div>
      </section>
    );
  }
  if (message.id.endsWith("-end")) {
    return (
      <div>
        <p className="text-sm text-text-muted">{message.content}</p>
        {steps}
      </div>
    );
  }
  if (answer) {
    return (
      <div data-answer={message.id} className={`flex items-start gap-2 pl-4 pr-1.5 py-1.5 rounded-card ${answer === "done" ? "bg-field-done text-on-done" : "bg-bg-elevated text-text-primary"}`}>
        <p className="flex-1 min-w-0 py-1.5 text-lg font-medium whitespace-pre-wrap break-words">{message.content}</p>
        <CopyButton text={message.content} className={answer === "done" ? "text-on-done" : ""} />
      </div>
    );
  }
  return (
    <div className="flex items-start gap-2">
      <p className="flex-1 min-w-0 pt-2 text-sm text-text-secondary whitespace-pre-wrap break-words">{message.content}</p>
      <CopyButton text={message.content} />
    </div>
  );
});

interface ChatPanelProps {
  messages: ChatMessage[];
  draft: string;
  onDraftChange: (draft: string) => void;
  onSubmit: (task: string) => void;
  onClear: () => void;
  onExport: () => void;
  isConnected: boolean;
  isSending: boolean;
  // Takes the place of the conversation. The task box stays.
  panel: ReactNode;
  onClosePanel: () => void;
  // While a sign-in is open, so nothing private is typed into the task box.
  isLocked: boolean;
  // Goes up each time the user asks to see the answer.
  revealCount: number;
  children?: ReactNode;
}

export default function ChatPanel({ messages, draft, onDraftChange, onSubmit, onClear, onExport, isConnected, isSending, panel, onClosePanel, isLocked, revealCount, children }: ChatPanelProps) {
  const inputRef = useRef<HTMLTextAreaElement>(null);
  const scrollRef = useRef<HTMLDivElement>(null);
  const followRef = useRef(true);
  const [historyIndex, setHistoryIndex] = useState(-1);
  const [showEmptyError, setShowEmptyError] = useState(false);

  // Plans are kept with the steps of the run they belong to.
  const plans = useMemo(() => {
    const byRun = new Map<string, string[]>();
    for (const message of messages) {
      if (message.role !== "plan") continue;
      const runId = message.id.slice(0, message.id.lastIndexOf("-"));
      byRun.set(runId, [...(byRun.get(runId) ?? []), message.content]);
    }
    return byRun;
  }, [messages]);

  // The last thing the agent says before a run ends is its answer.
  const answers = useMemo(() => {
    const byId = new Map<string, "done" | "partial">();
    const shown = messages.filter((message) => message.role !== "plan");
    shown.forEach((message, index) => {
      const before = shown[index - 1];
      if (message.role !== "agent" || !message.id.endsWith("-end") || before?.role !== "agent") return;
      if (message.content === OUTCOME.completed) byId.set(before.id, "done");
      else if (message.content === OUTCOME.incomplete) byId.set(before.id, "partial");
    });
    return byId;
  }, [messages]);

  // Goes to the end, but never past the start of a long answer.
  const lastId = messages[messages.length - 1]?.id;
  const showLatest = useCallback((behavior: ScrollBehavior) => {
    const node = scrollRef.current;
    if (!node) return;
    // Only the run that just ended counts. One without an answer scrolls to its last message.
    const runId = lastId?.endsWith("-end") ? lastId.slice(0, -"end".length) : null;
    const answer = runId && Array.from(node.querySelectorAll<HTMLElement>("[data-answer]")).find((el) => el.dataset.answer!.startsWith(runId));
    const start = answer ? node.scrollTop + answer.getBoundingClientRect().top - node.getBoundingClientRect().top - 20 : Infinity;
    node.scrollTo({ top: Math.min(start, node.scrollHeight), behavior });
  }, [lastId]);

  const showLatestRef = useRef(showLatest);
  showLatestRef.current = showLatest;

  // Follow new content only while the reader is already at the bottom.
  const hasPrompt = Boolean(children);
  useEffect(() => {
    if (!followRef.current && !hasPrompt) return;
    showLatest(window.matchMedia("(prefers-reduced-motion: reduce)").matches ? "auto" : "smooth");
  }, [messages, hasPrompt, panel, showLatest]);

  useEffect(() => { if (revealCount) showLatestRef.current("auto"); }, [revealCount]);

  // Nothing can scroll while the chat is hidden, so it catches up when it is shown again.
  const lastIdRef = useRef(lastId);
  lastIdRef.current = lastId;
  useEffect(() => {
    let isShown = true;
    let seenId = lastIdRef.current;
    const observer = new ResizeObserver(([entry]) => {
      const wasShown = isShown;
      isShown = entry.contentRect.width > 0;
      if (wasShown && !isShown) seenId = lastIdRef.current;
      if (!wasShown && isShown && seenId !== lastIdRef.current) showLatestRef.current("auto");
    });
    observer.observe(scrollRef.current!);
    return () => observer.disconnect();
  }, []);

  useEffect(() => {
    const input = inputRef.current;
    if (!input) return;
    input.style.height = "auto";
    input.style.height = `${input.scrollHeight + 2}px`;
  }, [draft]);

  const tooLong = draft.trim().length > MAX_TASK_LENGTH;
  const error = tooLong
    ? `Shorten this by ${draft.trim().length - MAX_TASK_LENGTH} characters. The limit is ${MAX_TASK_LENGTH}.`
    : showEmptyError && !draft.trim() ? "Describe a task first." : "";

  const submit = () => {
    if (!draft.trim()) return setShowEmptyError(true);
    if (tooLong || !isConnected || isSending || isLocked) return;
    followRef.current = true;
    setHistoryIndex(-1);
    onSubmit(draft.trim());
  };

  const onKeyDown = (e: React.KeyboardEvent) => {
    if (e.nativeEvent.isComposing) return;
    if (e.key === "Enter" && !e.shiftKey) {
      e.preventDefault();
      submit();
      return;
    }
    const past = messages.filter((message) => message.role === "user").map((message) => message.content).reverse();
    const browsing = historyIndex >= 0;
    if (e.key === "ArrowUp" && (browsing || !draft) && historyIndex < past.length - 1) {
      e.preventDefault();
      onDraftChange(past[historyIndex + 1]);
      setHistoryIndex(historyIndex + 1);
    } else if (e.key === "ArrowDown" && browsing) {
      e.preventDefault();
      onDraftChange(past[historyIndex - 1] ?? "");
      setHistoryIndex(historyIndex - 1);
    }
  };

  return (
    <div className="flex flex-col flex-1 min-h-0">
      {panel && (
        <div className="flex-1 min-h-0 overflow-y-auto">
          <div className="px-2 pt-2">
            <Button tone="quiet" onClick={onClosePanel}><Icon name="back" /> Back to chat</Button>
          </div>
          {panel}
        </div>
      )}
      <div ref={scrollRef} className={`${panel ? "hidden" : ""} flex-1 min-h-0 overflow-y-auto px-4 py-5`}
        onScroll={(e) => {
          const node = e.currentTarget;
          followRef.current = node.scrollHeight - node.scrollTop - node.clientHeight < NEAR_BOTTOM_PX;
        }}>
        {messages.length === 0 && !children && (
          <div>
            <h2 className="text-2xl font-bold font-wide text-text-primary">What do you need done?</h2>
            <p className="mt-2 text-base text-text-secondary">Describe the result you want. SurfAgent does it in a real browser while you watch, or while you do something else.</p>
            <h3 className="mt-8 mb-1 text-sm font-semibold text-text-primary">Try one of these</h3>
            <ul className="divide-y divide-border-subtle border-y border-border-subtle">
              {EXAMPLES.map((example) => (
                <li key={example}>
                  <button type="button" onClick={() => { onDraftChange(example); inputRef.current?.focus(); }}
                    className="group flex w-full items-center justify-between gap-3 min-h-touch py-2.5 text-left text-sm text-text-secondary transition-colors duration-150 hover:text-accent-text">
                    {example} <Icon name="insert" className="w-4 h-4 text-text-muted group-hover:text-accent-text" />
                  </button>
                </li>
              ))}
            </ul>
          </div>
        )}
        <div className="space-y-4">
          <div role="log" aria-label="Conversation" className="space-y-4">
            {messages.map((message) => message.role !== "plan" && (
              <Message key={message.id} message={message} answer={answers.get(message.id)} plans={(message.steps && plans.get(message.id.slice(0, -"-end".length))) || NO_PLANS} />
            ))}
          </div>
          {children}
        </div>
      </div>

      <form onSubmit={(e) => { e.preventDefault(); submit(); }} className={`${isLocked ? "max-lg:hidden" : ""} flex-shrink-0 p-3`}>
        <div className={`bg-bg-surface rounded-card border has-[textarea:focus-visible]:outline has-[textarea:focus-visible]:outline-2 has-[textarea:focus-visible]:outline-accent-text ${error ? "border-error" : "border-border-strong"}`}>
          <label htmlFor="task-input" className="sr-only">Task</label>
          <textarea id="task-input" ref={inputRef} rows={1} value={draft} disabled={isLocked} onKeyDown={onKeyDown}
            onChange={(e) => { onDraftChange(e.target.value); setHistoryIndex(-1); setShowEmptyError(false); }}
            placeholder={isLocked ? "Finish signing in first" : isConnected ? "Describe a task" : "Waiting for the agent server. You can keep typing."}
            aria-invalid={Boolean(error)} aria-describedby="task-note"
            className="block w-full max-h-composer resize-none overflow-y-auto bg-transparent px-3.5 pt-3 pb-1 text-base text-text-primary placeholder:text-text-muted outline-none disabled:cursor-not-allowed" />
          <div className="flex items-center gap-1 px-1.5 pb-1.5">
            {messages.length > 0 && (
              <>
                <IconButton icon="download" label="Export chat" onClick={onExport} />
                <IconButton icon="trash" label="Clear chat" onClick={onClear} />
              </>
            )}
            <p id="task-note" role={error ? "alert" : undefined} className={`flex-1 px-2 text-right text-xs ${error ? "text-error" : "text-text-muted"}`}>
              {error || (!isConnected ? "Not connected, so this can't be sent yet." : isLocked ? "" : <><span className="lg:hidden">Enter to send</span><span className="hidden lg:inline">Shift+Enter for a new line</span></>)}
            </p>
            <button type="submit" aria-label="Send task" disabled={!isConnected || isSending || isLocked || tooLong}
              className="inline-flex items-center justify-center min-h-control min-w-control ml-1 rounded-btn bg-accent text-on-accent transition duration-150 hover:bg-accent-hover active:translate-y-px disabled:opacity-50 disabled:cursor-not-allowed">
              {isSending ? <Spinner /> : <Icon name="send" className="w-5 h-5" />}
            </button>
          </div>
        </div>
      </form>
    </div>
  );
}
