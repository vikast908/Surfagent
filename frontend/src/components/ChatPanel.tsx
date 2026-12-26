"use client";

import { memo, useEffect, useRef, useState } from "react";
import type { ReactNode } from "react";
import { MAX_TASK_LENGTH, hostOf } from "@/lib/protocol";
import type { StepEntry } from "@/lib/protocol";
import type { ChatMessage } from "@/lib/runState";
import { Icon, IconButton, Spinner, inputClass } from "@/components/ui";

const EXAMPLES = [
  "Find the three top stories on Hacker News and summarize each one",
  "Compare the price of a Raspberry Pi 5 on two shops",
  "Look up tomorrow's weather in Mumbai",
];
const NEAR_BOTTOM_PX = 120;

const STEP_ICON: Record<StepEntry["status"], ReactNode> = {
  running: <span className="text-accent-text"><Spinner /></span>,
  done: <Icon name="check" className="w-3.5 h-3.5 text-success" />,
  failed: <Icon name="close" className="w-3.5 h-3.5 text-error" />,
  skipped: <Icon name="minus" className="w-3.5 h-3.5 text-text-muted" />,
};

function StepList({ steps }: { steps: StepEntry[] }) {
  return (
    <ul className="space-y-1">
      {steps.map((step) => (
        <li key={step.id} className="flex items-start gap-2 text-xs font-mono">
          <span className="mt-0.5">{STEP_ICON[step.status]}</span>
          <span className="sr-only">{step.status}: </span>
          <span className={`min-w-0 break-words ${step.status === "failed" ? "text-error" : "text-text-secondary"}`}>{step.detail}</span>
        </li>
      ))}
    </ul>
  );
}

function StepGroup({ steps }: { steps: StepEntry[] }) {
  const count = (status: StepEntry["status"]) => steps.filter((step) => step.status === status).length;
  const notes = [`${count("done")} done`, count("failed") && `${count("failed")} failed`, count("skipped") && `${count("skipped")} skipped`];
  return (
    <details className="mt-2 text-xs text-text-muted">
      <summary className="cursor-pointer min-h-control flex items-center hover:text-text-primary">Steps: {notes.filter(Boolean).join(", ")}</summary>
      <div className="max-h-panel overflow-y-auto pt-1"><StepList steps={steps} /></div>
    </details>
  );
}

function CopyButton({ text }: { text: string }) {
  const [state, setState] = useState<"idle" | "copied" | "failed">("idle");
  useEffect(() => {
    if (state === "idle") return;
    const timer = setTimeout(() => setState("idle"), 2000);
    return () => clearTimeout(timer);
  }, [state]);
  const label = { idle: "Copy message", copied: "Copied", failed: "Copy failed. Select the text instead." }[state];
  return (
    <IconButton icon={state === "copied" ? "check" : state === "failed" ? "close" : "copy"} label={label}
      onClick={() => {
        Promise.resolve().then(() => navigator.clipboard.writeText(text)).then(() => setState("copied"), () => setState("failed"));
      }} />
  );
}

const Message = memo(function Message({ message }: { message: ChatMessage }) {
  if (message.role === "user") {
    return (
      <div className="flex items-start gap-3 pt-4 border-t border-border-subtle">
        <Icon name="user" className="w-4 h-4 mt-0.5 text-text-muted" />
        <p className="min-w-0 text-sm text-text-primary font-medium whitespace-pre-wrap break-words">{message.content}</p>
      </div>
    );
  }
  if (message.role === "error") {
    return (
      <div role="alert" className="bg-error/10 border border-error/40 rounded-card px-3 py-2 text-xs text-error break-words">
        {message.content}
        {message.steps && message.steps.length > 0 && <StepGroup steps={message.steps} />}
      </div>
    );
  }
  if (message.role === "plan") {
    return <p className="pl-7 text-xs text-text-muted leading-relaxed break-words"><span className="font-semibold">Plan:</span> {message.content}</p>;
  }
  return (
    <div className="flex items-start gap-3">
      <Icon name={message.role === "data" ? "check" : "bolt"} className={`w-4 h-4 mt-2 ${message.role === "data" ? "text-success" : "text-accent-text"}`} />
      <div className="flex-1 min-w-0 pt-1.5">
        {message.role === "data" ? (
          <>
            <p className="text-xs font-semibold text-text-secondary mb-1">Found on {hostOf(message.url || "")}</p>
            <pre tabIndex={0} aria-label="Extracted data" className="max-h-panel overflow-auto bg-bg-surface text-text-secondary text-xs p-3 rounded-btn border border-border-subtle whitespace-pre-wrap break-words font-mono">{message.content}</pre>
          </>
        ) : (
          <p className="text-sm text-text-secondary whitespace-pre-wrap leading-relaxed break-words">{message.content}</p>
        )}
        {message.steps && message.steps.length > 0 && <StepGroup steps={message.steps} />}
      </div>
      <CopyButton text={message.content} />
    </div>
  );
});

interface ChatPanelProps {
  messages: ChatMessage[];
  liveSteps: StepEntry[];
  draft: string;
  onDraftChange: (draft: string) => void;
  onSubmit: (task: string) => void;
  onClear: () => void;
  onExport: () => void;
  isConnected: boolean;
  isSending: boolean;
  children?: ReactNode;
}

export default function ChatPanel({ messages, liveSteps, draft, onDraftChange, onSubmit, onClear, onExport, isConnected, isSending, children }: ChatPanelProps) {
  const inputRef = useRef<HTMLTextAreaElement>(null);
  const scrollRef = useRef<HTMLDivElement>(null);
  const followRef = useRef(true);
  const [historyIndex, setHistoryIndex] = useState(-1);
  const [showEmptyError, setShowEmptyError] = useState(false);

  // Follow new content only while the reader is already at the bottom.
  const hasPrompt = Boolean(children);
  useEffect(() => {
    const node = scrollRef.current;
    if (!node || !(followRef.current || hasPrompt)) return;
    const reduced = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    node.scrollTo({ top: node.scrollHeight, behavior: reduced ? "auto" : "smooth" });
  }, [messages, liveSteps, hasPrompt]);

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
    if (tooLong || !isConnected || isSending) return;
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
      <div ref={scrollRef} className="flex-1 min-h-0 overflow-y-auto px-4 py-4"
        onScroll={(e) => {
          const node = e.currentTarget;
          followRef.current = node.scrollHeight - node.scrollTop - node.clientHeight < NEAR_BOTTOM_PX;
        }}>
        {messages.length === 0 && liveSteps.length === 0 && !children && (
          <div className="max-w-md mx-auto py-8">
            <h2 className="text-lg font-semibold text-text-primary">What should I do in the browser?</h2>
            <p className="mt-1 text-sm text-text-secondary">Describe the result you want. You can watch, pause or take over at any time.</p>
            <p className="mt-6 mb-2 text-xs font-semibold text-text-muted">Examples</p>
            <ul className="space-y-2">
              {EXAMPLES.map((example) => (
                <li key={example}>
                  <button type="button" onClick={() => { onDraftChange(example); inputRef.current?.focus(); }}
                    className="w-full text-left text-sm text-text-secondary bg-bg-surface border border-border-subtle rounded-btn px-3 py-2.5 transition-colors duration-150 hover:text-text-primary hover:border-border-strong">
                    {example}
                  </button>
                </li>
              ))}
            </ul>
          </div>
        )}
        <div className="space-y-4">
          <div role="log" aria-label="Conversation" className="space-y-4">
            {messages.map((message) => <Message key={message.id} message={message} />)}
          </div>
          {liveSteps.length > 0 && (
            <section aria-label="Current steps" className="bg-bg-surface rounded-card px-3 py-2 border border-border-subtle">
              <div className="max-h-panel overflow-y-auto"><StepList steps={liveSteps} /></div>
            </section>
          )}
          {children}
        </div>
      </div>

      <form onSubmit={(e) => { e.preventDefault(); submit(); }} className="flex-shrink-0 px-4 py-3 border-t border-border-subtle">
        <label htmlFor="task-input" className="sr-only">Task</label>
        <textarea id="task-input" ref={inputRef} rows={1} value={draft} onKeyDown={onKeyDown}
          onChange={(e) => { onDraftChange(e.target.value); setHistoryIndex(-1); setShowEmptyError(false); }}
          placeholder={isConnected ? "Describe a task" : "Waiting for the agent server. You can keep typing."}
          aria-invalid={Boolean(error)} aria-describedby="task-note"
          className={`${inputClass} block max-h-composer resize-none overflow-y-auto`} />
        <div className="flex items-center gap-1 mt-2">
          <p id="task-note" role={error ? "alert" : undefined} className={`flex-1 text-xs ${error ? "text-error" : "text-text-muted"}`}>
            {error || "Enter to send, Shift+Enter for a new line"}
          </p>
          {messages.length > 0 && (
            <>
              <IconButton icon="download" label="Export chat" onClick={onExport} />
              <IconButton icon="trash" label="Clear chat" onClick={onClear} />
            </>
          )}
          <button type="submit" aria-label="Send task" disabled={!isConnected || isSending || tooLong}
            className="inline-flex items-center justify-center min-h-control min-w-control rounded-btn bg-accent text-on-accent transition-colors duration-150 hover:bg-accent-hover disabled:opacity-50 disabled:cursor-not-allowed">
            {isSending ? <Spinner /> : <Icon name="send" />}
          </button>
        </div>
      </form>
    </div>
  );
}
