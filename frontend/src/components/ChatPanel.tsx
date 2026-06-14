"use client";

import { useState, useRef, useEffect, useMemo, memo } from "react";

export interface StepEntry {
  id: string;
  label: string;
  status: "running" | "done" | "failed";
  detail?: string;
}

export interface ChatMessage {
  id: string;
  role: "user" | "agent" | "system" | "error";
  content: string;
  timestamp: Date;
  steps?: StepEntry[];
}

export interface SavedCredential {
  id: string;
  domain: string;
  label: string;
  fields: string[];
  createdAt: string;
}

interface ChatPanelProps {
  messages: ChatMessage[];
  steps: StepEntry[];
  onSendMessage: (message: string) => void;
  onClearChat: () => void;
  onExportLog: () => void;
  isConnected: boolean;
  onToast: (message: string) => void;
  credentialRequest: { fields: string[] } | null;
  onCredentialSubmit: (creds: Record<string, string>) => void;
  currentUrl: string;
}

const StepItem = memo(function StepItem({ step }: { step: StepEntry }) {
  const [expanded, setExpanded] = useState(false);
  return (
    <div className="flex items-start gap-2 py-0.5">
      <div className="mt-[3px] flex-shrink-0">
        {step.status === "done" && (
          <svg aria-hidden="true" className="w-3.5 h-3.5 text-success" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={3}>
            <path strokeLinecap="round" strokeLinejoin="round" d="M5 13l4 4L19 7" />
          </svg>
        )}
        {step.status === "running" && (
          <div className="w-3.5 h-3.5 rounded-full border-[2px] border-accent border-t-transparent animate-spin-slow" role="img" aria-label="In progress" />
        )}
        {step.status === "failed" && (
          <svg aria-hidden="true" className="w-3.5 h-3.5 text-error" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={3}>
            <path strokeLinecap="round" strokeLinejoin="round" d="M6 18L18 6M6 6l12 12" />
          </svg>
        )}
      </div>
      <div className="flex-1 min-w-0">
        <button
          onClick={() => step.detail && setExpanded(!expanded)}
          aria-expanded={step.detail ? expanded : undefined}
          disabled={!step.detail}
          className={`text-[13px] font-mono text-left leading-snug break-words ${
            step.status === "done" ? "text-text-muted" : step.status === "failed" ? "text-error" : "text-text-secondary"
          } ${step.detail ? "hover:text-text-primary cursor-pointer" : "cursor-default"}`}
        >
          {step.label}
          {step.detail && <span aria-hidden="true" className="text-text-muted ml-1">{expanded ? "▾" : "▸"}</span>}
        </button>
        {expanded && step.detail && <p className="text-xs text-text-muted font-mono mt-0.5 pl-0.5 break-words">{step.detail}</p>}
      </div>
    </div>
  );
});

// Collapsed step group — shows summary, expands on click
function StepGroup({ steps }: { steps: StepEntry[] }) {
  const [expanded, setExpanded] = useState(false);
  const doneCount = steps.filter((s) => s.status === "done").length;
  const failedCount = steps.filter((s) => s.status === "failed").length;

  if (steps.length <= 2) {
    return <>{steps.map((s) => <StepItem key={s.id} step={s} />)}</>;
  }

  return (
    <div>
      <button onClick={() => setExpanded(!expanded)} aria-expanded={expanded}
        className="flex items-center gap-2 text-xs text-text-muted hover:text-text-secondary py-1 w-full text-left">
        <span aria-hidden="true">{expanded ? "▾" : "▸"}</span>
        <span>{doneCount} completed{failedCount > 0 ? `, ${failedCount} failed` : ""} — {steps.length} steps</span>
      </button>
      {expanded && steps.map((s) => <StepItem key={s.id} step={s} />)}
    </div>
  );
}

function CredentialForm({ fields, onSubmit, currentUrl }: { fields: string[]; onSubmit: (creds: Record<string, string>) => void; currentUrl?: string }) {
  const [values, setValues] = useState<Record<string, string>>(() => {
    const init: Record<string, string> = {};
    fields.forEach((f) => (init[f] = ""));
    return init;
  });
  const [saveToVault, setSaveToVault] = useState(true);

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (Object.values(values).some((v) => !v.trim())) return;
    // Attach save flag and domain
    let domain = "";
    try { domain = new URL(currentUrl || "").hostname.replace("www.", ""); } catch { /* ignore */ }
    const payload: Record<string, string | boolean> = { ...values };
    if (saveToVault && domain) {
      payload._save = true;
      payload._domain = domain;
      payload._label = domain;
    }
    onSubmit(payload as unknown as Record<string, string>);
  };

  const fieldLabel = (f: string) => {
    const lower = f.toLowerCase();
    if (lower.includes("pass")) return "Password";
    if (lower.includes("email")) return "Email";
    if (lower.includes("user")) return "Username";
    if (lower.includes("phone")) return "Phone";
    return f.charAt(0).toUpperCase() + f.slice(1);
  };

  const fieldType = (f: string) => {
    const lower = f.toLowerCase();
    if (lower.includes("pass")) return "password";
    if (lower.includes("email")) return "email";
    return "text";
  };

  return (
    <form onSubmit={handleSubmit} className="animate-slide-in" aria-label="Enter login credentials">
      <div className="flex items-start gap-3">
        <div className="w-7 h-7 rounded-full bg-warning/10 border border-warning/20 flex items-center justify-center flex-shrink-0 mt-0.5">
          <svg aria-hidden="true" className="w-3.5 h-3.5 text-warning" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
            <path strokeLinecap="round" strokeLinejoin="round" d="M12 15v2m-6 4h12a2 2 0 002-2v-6a2 2 0 00-2-2H6a2 2 0 00-2 2v6a2 2 0 002 2zm10-10V7a4 4 0 00-8 0v4h8z" />
          </svg>
        </div>
        <div className="flex-1 bg-bg-elevated/50 rounded-card px-4 py-3 border border-border-subtle space-y-3">
          <p className="text-xs text-text-secondary">Credentials are encrypted and stored locally. Never sent to any server.</p>
          {fields.map((field) => {
            const id = `cred-${field}`;
            return (
              <div key={field}>
                <label htmlFor={id} className="block text-xs font-medium text-text-secondary mb-1">{fieldLabel(field)}</label>
                <input
                  id={id}
                  type={fieldType(field)}
                  value={values[field]}
                  onChange={(e) => setValues((prev) => ({ ...prev, [field]: e.target.value }))}
                  placeholder={fieldLabel(field)}
                  className="w-full bg-bg-elevated text-text-primary text-sm rounded-btn px-3 py-2 border border-border-strong focus:outline-none focus:border-accent focus:ring-1 focus:ring-accent/40 placeholder:text-text-muted transition-colors duration-150"
                  autoComplete={fieldType(field) === "password" ? "current-password" : fieldType(field) === "email" ? "email" : "username"}
                />
              </div>
            );
          })}
          <label className="flex items-center gap-2 cursor-pointer">
            <input type="checkbox" checked={saveToVault} onChange={(e) => setSaveToVault(e.target.checked)}
              className="w-4 h-4 rounded accent-accent" />
            <span className="text-xs text-text-secondary">Save credentials for next time</span>
          </label>
          <button type="submit" disabled={Object.values(values).some((v) => !v.trim())}
            className="w-full py-2.5 text-sm font-medium rounded-btn bg-accent text-white hover:bg-accent-hover disabled:opacity-40 disabled:cursor-not-allowed transition-colors duration-150">
            Sign In
          </button>
        </div>
      </div>
    </form>
  );
}

const EXAMPLE_TASKS = [
  "Go to Google and search for AI news",
  "Open LinkedIn and search for product manager jobs",
  "Go to Amazon and find the best-rated headphones",
];

export default function ChatPanel({
  messages, steps, onSendMessage, onClearChat, onExportLog, isConnected, onToast,
  credentialRequest, onCredentialSubmit, currentUrl,
}: ChatPanelProps) {
  const [input, setInput] = useState("");
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const [histIdx, setHistIdx] = useState(-1); // -1 = not browsing history
  const endRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLInputElement>(null);

  // Prior instructions, newest last — recalled with ↑/↓ from the input (terminal/Linear pattern).
  const userMsgs = useMemo(() => messages.filter((m) => m.role === "user").map((m) => m.content), [messages]);

  useEffect(() => {
    endRef.current?.scrollIntoView({ behavior: "smooth" });
  }, [messages, steps, credentialRequest]);

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!input.trim() || !isConnected) return;
    onSendMessage(input.trim());
    setInput("");
    setHistIdx(-1);
  };

  // ↑/↓ walks the instruction history when the field is empty or already browsing,
  // without hijacking normal cursor movement while editing.
  const handleInputKeyDown = (e: React.KeyboardEvent<HTMLInputElement>) => {
    if (e.key === "ArrowUp") {
      if (userMsgs.length === 0) return;
      if (input !== "" && histIdx === -1) return;
      e.preventDefault();
      const next = histIdx === -1 ? userMsgs.length - 1 : Math.max(0, histIdx - 1);
      setHistIdx(next);
      setInput(userMsgs[next]);
    } else if (e.key === "ArrowDown") {
      if (histIdx === -1) return;
      e.preventDefault();
      const next = histIdx + 1;
      if (next >= userMsgs.length) { setHistIdx(-1); setInput(""); }
      else { setHistIdx(next); setInput(userMsgs[next]); }
    }
  };

  const copyMessage = (id: string, content: string) => {
    navigator.clipboard?.writeText(content)
      .then(() => { setCopiedId(id); onToast("Copied to clipboard"); setTimeout(() => setCopiedId((c) => (c === id ? null : c)), 1500); })
      .catch(() => onToast("Couldn't copy"));
  };

  return (
    <div className="flex flex-col flex-1 min-h-0">
      {/* Messages */}
      <div className="flex-1 overflow-y-auto px-5 py-4" role="log" aria-label="Conversation" aria-live="polite">
        {messages.length === 0 && steps.length === 0 && (
          <div className="flex items-center justify-center h-full">
            <div className="text-center max-w-[300px]">
              <div className="w-14 h-14 rounded-2xl bg-accent/10 border border-accent/20 flex items-center justify-center mx-auto mb-5">
                <svg aria-hidden="true" className="w-7 h-7 text-accent-text" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={1.5}>
                  <path strokeLinecap="round" strokeLinejoin="round" d="M21 12a9 9 0 01-9 9m9-9a9 9 0 00-9-9m9 9H3m9 9a9 9 0 01-9-9m9 9c1.657 0 3-4.03 3-9s-1.343-9-3-9m0 18c-1.657 0-3-4.03-3-9s1.343-9 3-9" />
                </svg>
              </div>
              <h2 className="text-lg font-semibold text-text-primary mb-1">SurfAgent</h2>
              <p className="text-sm text-text-secondary mb-6">Tell me what to do in the browser</p>

              {/* Example tasks — populate the input so the user can edit before sending */}
              <div className="space-y-2">
                <p className="text-[11px] uppercase tracking-wider text-text-muted mb-1">Try an example</p>
                {EXAMPLE_TASKS.map((task) => (
                  <button
                    key={task}
                    onClick={() => { setInput(task); inputRef.current?.focus(); }}
                    className="w-full text-left text-xs text-text-secondary bg-bg-surface hover:bg-bg-elevated border border-border-subtle hover:border-accent/50 rounded-lg px-4 py-3 transition-all duration-200"
                  >
                    {task}
                  </button>
                ))}
              </div>
            </div>
          </div>
        )}

        <div className="space-y-4">
          {messages.map((msg, idx) => {
            // Add separator between user messages (= new tasks)
            const showSep = msg.role === "user" && idx > 0;

            // Check if this is an extracted data message
            let isExtractedData = false;
            let extractedContent = msg.content;
            if (msg.role === "agent" && msg.content.includes("**Extracted Data:**")) {
              isExtractedData = true;
              extractedContent = msg.content.replace("**Extracted Data:**\n```json\n", "").replace("\n```", "");
            }

            // Check if this is a macro plan message
            let isPlan = false;
            let planContent = msg.content;
            if (msg.role === "agent" && msg.content.startsWith("**Plan:** ")) {
              isPlan = true;
              planContent = msg.content.replace("**Plan:** ", "");
            }

            return (
              <div key={msg.id}>
                {showSep && <div className="border-t border-border-subtle/50 my-5" />}
                <div className="animate-slide-in">
                  {msg.role === "user" ? (
                    <div className="flex items-start gap-3">
                      <div className="w-7 h-7 rounded-full bg-bg-elevated border border-border-subtle flex items-center justify-center flex-shrink-0 mt-0.5 shadow-sm">
                        <svg aria-hidden="true" className="w-3.5 h-3.5 text-text-secondary" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
                          <path strokeLinecap="round" strokeLinejoin="round" d="M16 7a4 4 0 11-8 0 4 4 0 018 0zM12 14a7 7 0 00-7 7h14a7 7 0 00-7-7z" />
                        </svg>
                      </div>
                      <p className="text-sm text-text-primary font-medium pt-1">{msg.content}</p>
                    </div>
                  ) : msg.role === "error" ? (
                    <div role="alert" className="ml-10 bg-error/10 border border-error/30 rounded-lg px-3 py-2">
                      <p className="text-xs text-error font-medium break-words">{msg.content}</p>
                    </div>
                  ) : msg.role === "agent" ? (
                    <div className="flex items-start gap-3">
                      <div className="w-7 h-7 rounded-full bg-accent/10 border border-accent/20 flex items-center justify-center flex-shrink-0 mt-0.5 shadow-sm">
                        <svg aria-hidden="true" className="w-3.5 h-3.5 text-accent-text" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2.5}>
                          <path strokeLinecap="round" strokeLinejoin="round" d="M13 10V3L4 14h7v7l9-11h-7z" />
                        </svg>
                      </div>
                      <div className="flex-1 min-w-0">
                        {msg.steps && msg.steps.length > 0 && (
                          <div className="bg-bg-elevated/30 rounded-lg px-3 py-2 border border-border-subtle/50 mb-2">
                            <StepGroup steps={msg.steps} />
                          </div>
                        )}
                        <div className="group relative">
                          {isExtractedData ? (
                            <div className="mt-1">
                              <div className="flex items-center gap-2 mb-2">
                                <svg aria-hidden="true" className="w-3.5 h-3.5 text-success" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
                                  <path strokeLinecap="round" strokeLinejoin="round" d="M9 12l2 2 4-4m6 2a9 9 0 11-18 0 9 9 0 0118 0z" />
                                </svg>
                                <span className="text-[11px] font-bold uppercase tracking-wider text-success">Data Extracted</span>
                              </div>
                              <pre className="bg-bg text-text-secondary text-xs p-3 rounded-lg border border-border-subtle overflow-x-auto whitespace-pre-wrap font-mono shadow-inner">
                                {extractedContent}
                              </pre>
                            </div>
                          ) : isPlan ? (
                            <div className="mt-1 px-3 py-2 bg-accent/5 border border-accent/20 rounded-lg">
                              <p className="text-xs text-text-secondary leading-relaxed font-medium italic">{planContent}</p>
                            </div>
                          ) : (
                            <p className="text-[13px] text-text-secondary whitespace-pre-wrap leading-relaxed pr-8">{msg.content}</p>
                          )}
                          <button onClick={() => copyMessage(msg.id, msg.content)}
                            aria-label={copiedId === msg.id ? "Copied" : "Copy message"}
                            className="absolute top-0 right-0 opacity-60 hover:opacity-100 focus-visible:opacity-100 p-1.5 rounded-md bg-bg-surface border border-border-subtle text-text-muted hover:text-text-primary transition-all shadow-sm min-h-[28px] min-w-[28px] flex items-center justify-center">
                            {copiedId === msg.id ? (
                              <svg aria-hidden="true" className="w-3.5 h-3.5 text-success" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2.5}>
                                <path strokeLinecap="round" strokeLinejoin="round" d="M5 13l4 4L19 7" />
                              </svg>
                            ) : (
                              <svg aria-hidden="true" className="w-3.5 h-3.5" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
                                <path strokeLinecap="round" strokeLinejoin="round" d="M8 16H6a2 2 0 01-2-2V6a2 2 0 012-2h8a2 2 0 012 2v2m-6 12h8a2 2 0 002-2v-8a2 2 0 00-2-2h-8a2 2 0 00-2 2v8a2 2 0 002 2z" />
                              </svg>
                            )}
                          </button>
                        </div>
                      </div>
                    </div>
                  ) : (
                    <div className="ml-10 px-3 py-2 bg-warning/5 border border-warning/20 rounded-lg">
                      <p className="text-xs text-warning break-words">{msg.content}</p>
                    </div>
                  )}
                </div>
              </div>
            );
          })}

          {/* Live steps */}
          {steps.length > 0 && (
            <div className="flex items-start gap-3 animate-slide-in">
              <div className="w-7 h-7 rounded-full bg-accent/10 border border-accent/20 flex items-center justify-center flex-shrink-0 mt-0.5 animate-exec-pulse">
                <svg aria-hidden="true" className="w-3.5 h-3.5 text-accent-text" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
                  <path strokeLinecap="round" strokeLinejoin="round" d="M13 10V3L4 14h7v7l9-11h-7z" />
                </svg>
              </div>
              <div className="flex-1 bg-bg-surface rounded-lg px-3 py-2 border border-border-subtle">
                {steps.map((s) => <StepItem key={s.id} step={s} />)}
              </div>
            </div>
          )}

          {/* Credential form */}
          {credentialRequest && (
            <CredentialForm fields={credentialRequest.fields} onSubmit={onCredentialSubmit} currentUrl={currentUrl} />
          )}
        </div>
        <div ref={endRef} />
      </div>

      {/* Input */}
      <div className="px-4 pb-5 pt-3 border-t border-border-subtle/30">
        <form onSubmit={handleSubmit} className="relative">
          <label htmlFor="task-input" className="sr-only">Task instruction</label>
          <input
            id="task-input"
            ref={inputRef}
            type="text"
            value={input}
            onChange={(e) => { setInput(e.target.value); setHistIdx(-1); }}
            onKeyDown={handleInputKeyDown}
            placeholder={!isConnected ? "Connecting..." : "What should I do?  (↑ for history)"}
            disabled={!isConnected}
            className="w-full bg-bg-elevated text-text-primary text-sm rounded-card px-4 py-3.5 pr-20 border border-border-strong focus:outline-none focus:border-accent focus:ring-2 focus:ring-accent/40 placeholder:text-text-muted disabled:opacity-40 transition-all duration-150"
          />
          <div className="absolute right-2.5 top-1/2 -translate-y-1/2 flex items-center gap-1">
            {messages.length > 0 && (
              <>
                <button type="button" onClick={onExportLog} aria-label="Export session log"
                  className="w-9 h-9 flex items-center justify-center rounded-lg text-text-muted hover:text-text-primary hover:bg-bg-surface transition-colors duration-150">
                  <svg aria-hidden="true" className="w-4 h-4" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={1.5}>
                    <path strokeLinecap="round" strokeLinejoin="round" d="M4 16v1a3 3 0 003 3h10a3 3 0 003-3v-1m-4-4l-4 4m0 0l-4-4m4 4V4" />
                  </svg>
                </button>
                <button type="button" onClick={onClearChat} aria-label="Clear chat"
                  className="w-9 h-9 flex items-center justify-center rounded-lg text-text-muted hover:text-text-primary hover:bg-bg-surface transition-colors duration-150">
                  <svg aria-hidden="true" className="w-4 h-4" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={1.5}>
                    <path strokeLinecap="round" strokeLinejoin="round" d="M19 7l-.867 12.142A2 2 0 0116.138 21H7.862a2 2 0 01-1.995-1.858L5 7m5 4v6m4-6v6m1-10V4a1 1 0 00-1-1h-4a1 1 0 00-1 1v3M4 7h16" />
                  </svg>
                </button>
              </>
            )}
            <button type="submit" disabled={!isConnected || !input.trim()} aria-label="Send instruction"
              className="w-9 h-9 flex items-center justify-center rounded-lg bg-accent hover:bg-accent-hover text-white disabled:opacity-30 disabled:cursor-not-allowed transition-colors duration-150">
              <svg aria-hidden="true" className="w-4 h-4" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
                <path strokeLinecap="round" strokeLinejoin="round" d="M4.5 10.5L12 3m0 0l7.5 7.5M12 3v18" />
              </svg>
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
