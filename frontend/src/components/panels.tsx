"use client";

import { useEffect, useRef, useState } from "react";
import type { ReactNode } from "react";
import type { Theme } from "@/context/AgentContext";
import { plainStep } from "@/lib/plainSteps";
import { MAX_TASK_LENGTH, hostOf } from "@/lib/protocol";
import type { ListStatus, Macro, RunRecord, SavedLogin } from "@/lib/protocol";
import { Button, Field, FormError, IconButton, Spinner, inputClass } from "@/components/ui";

type Request = (type: string, payload?: Record<string, unknown>) => Promise<unknown>;
type Confirm = (options: { title: string; body?: string; confirmLabel: string; danger?: boolean; onConfirm: () => void }) => void;

function Panel({ title, action, children }: { title: string; action?: ReactNode; children: ReactNode }) {
  return (
    <section aria-label={title} className="px-4 pt-2 pb-8 space-y-4 animate-slide-in">
      <div className="flex items-center justify-between gap-2 min-h-control">
        <h2 className="text-xl font-bold text-text-primary">{title}</h2>
        {action}
      </div>
      {children}
    </section>
  );
}

// Keeps "nothing saved yet" apart from "still loading" and "couldn't be read".
function StoredList({ status, empty, name, isConnected, count, onReset, children }: {
  status: ListStatus; empty: string; name: string; isConnected: boolean; count: number; onReset: () => void; children: ReactNode;
}) {
  if (status === "loading") {
    return <p className="flex items-center gap-2 text-sm text-text-muted">{isConnected ? <><Spinner /> Loading…</> : `Connect to the agent server to see ${name}.`}</p>;
  }
  if (status === "failed") {
    return (
      <div role="alert" className="space-y-3 text-sm text-error">
        <p>Your {name} couldn&apos;t be read. The file hasn&apos;t been changed.</p>
        <Button onClick={onReset} disabled={!isConnected}>Set the file aside and start fresh</Button>
      </div>
    );
  }
  return count === 0 ? <p className="text-sm text-text-muted">{empty}</p> : <ul className="divide-y divide-border-subtle border-y border-border-subtle">{children}</ul>;
}

const rowClass = "flex items-center gap-1 py-2";

// Runs a request from a form and keeps what was typed until the server confirms it.
function useSubmit() {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const submit = async (work: () => Promise<unknown>, onSaved: () => void) => {
    setBusy(true);
    setError("");
    try {
      await work();
      onSaved();
    } catch (err) {
      setError((err as Error).message);
    }
    setBusy(false);
  };
  return { busy, error, submit };
}

// Focus goes back to the button that opened a form when the form closes. The returned ref is for
// the Add button, which is gone while a form is open.
function useReturnFocus(isOpen: boolean, opener?: HTMLElement | null) {
  const ref = useRef<HTMLButtonElement>(null);
  const wasOpen = useRef(isOpen);
  const openerRef = useRef(opener);
  if (isOpen) openerRef.current = opener;
  useEffect(() => {
    if (wasOpen.current && !isOpen) (openerRef.current?.isConnected ? openerRef.current : ref.current)?.focus();
    wasOpen.current = isOpen;
  }, [isOpen]);
  return ref;
}

function useRemove(request: Request, notify: (message: string) => void) {
  return (type: string, payload?: Record<string, unknown>) => { request(type, payload).catch((err: Error) => notify(err.message)); };
}

function LoginForm({ editing, request, onClose }: { editing: SavedLogin | null; request: Request; onClose: () => void }) {
  const [origin, setOrigin] = useState(editing?.origin ?? "");
  const [username, setUsername] = useState(editing?.username ?? "");
  const [password, setPassword] = useState("");
  const { busy, error, submit } = useSubmit();
  // A password belongs to one site, so moving a login to another site needs it again.
  const needsPassword = !editing || origin.trim() !== editing.origin;
  const ready = origin.trim() && username.trim() && (password || !needsPassword);
  return (
    <form className="space-y-3" onSubmit={(e) => {
      e.preventDefault();
      void submit(() => request("vault_save", {
        ...(editing && { id: editing.id }), origin: origin.trim(), fields: { username: username.trim(), ...(password && { password }) },
      }), onClose);
    }}>
      <Field id="login-origin" label="Site" placeholder="example.com" value={origin} onChange={(e) => setOrigin(e.target.value)} hint="Used only on this exact site, not its subdomains." autoFocus />
      <Field id="login-username" label="Username or email" autoComplete="off" value={username} onChange={(e) => setUsername(e.target.value)} />
      <Field id="login-password" label="Password" type="password" autoComplete="new-password" value={password} onChange={(e) => setPassword(e.target.value)}
        hint={needsPassword ? undefined : "Leave blank to keep the current password."} />
      <FormError>{error}</FormError>
      <div className="flex gap-2">
        <Button type="submit" tone="primary" busy={busy} disabled={!ready}>{editing ? "Update login" : "Save login"}</Button>
        <Button onClick={onClose}>Cancel</Button>
      </div>
    </form>
  );
}

export function SettingsPanel({ logins, isConnected, request, notify, confirm, soundEnabled, onSoundChange, theme, onThemeChange, onClearSession }: {
  logins: { status: ListStatus; items: SavedLogin[] }; isConnected: boolean; request: Request; notify: (message: string) => void; confirm: Confirm;
  soundEnabled: boolean; onSoundChange: (on: boolean) => void; theme: Theme; onThemeChange: (theme: Theme) => void; onClearSession: () => void;
}) {
  const [form, setForm] = useState<{ editing: SavedLogin | null; opener?: HTMLElement } | null>(null);
  const addRef = useReturnFocus(Boolean(form), form?.opener);
  const remove = useRemove(request, notify);
  return (
    <>
      <Panel title="Settings">
        <label className="flex items-center justify-between min-h-control text-sm text-text-primary">
          Sounds <input type="checkbox" checked={soundEnabled} onChange={(e) => onSoundChange(e.target.checked)} className="w-5 h-5 accent-accent" />
        </label>
        <div className="flex items-center justify-between gap-2 text-sm text-text-primary">
          <span id="theme-label">Theme</span>
          <div role="group" aria-labelledby="theme-label" className="flex p-0.5 rounded-btn bg-bg-elevated">
            {(["auto", "light", "dark"] as const).map((value) => (
              <Button key={value} tone={theme === value ? "primary" : "quiet"} aria-pressed={theme === value} onClick={() => onThemeChange(value)}>
                {{ auto: "Auto", light: "Light", dark: "Dark" }[value]}
              </Button>
            ))}
          </div>
        </div>
        <div className="flex items-center justify-between gap-2 text-sm text-text-primary">
          <span>Site cookies and sign-ins</span>
          <Button disabled={!isConnected} onClick={onClearSession}>Clear</Button>
        </div>
      </Panel>
      <Panel title="Saved logins" action={!form && logins.status === "ready" && <Button ref={addRef} disabled={!isConnected} onClick={() => setForm({ editing: null })}>Add login</Button>}>
        {form && <LoginForm key={form.editing?.id ?? "new"} editing={form.editing} request={request} onClose={() => setForm(null)} />}
        <StoredList status={logins.status} count={logins.items.length} name="saved logins" isConnected={isConnected} onReset={() => remove("vault_reset")}
          empty="No saved logins. Add one here, or save one when a site asks you to sign in.">
          {logins.items.map((login) => (
            <li key={login.id} className={rowClass}>
              <div className="flex-1 min-w-0 text-sm">
                <p className="font-semibold text-text-primary truncate">{hostOf(login.origin)}</p>
                <p className="text-text-muted truncate">{login.username || "No username"}</p>
              </div>
              <IconButton icon="edit" label={`Edit login for ${hostOf(login.origin)}`} disabled={!isConnected} onClick={(e) => setForm({ editing: login, opener: e.currentTarget })} />
              <IconButton icon="trash" danger label={`Delete login for ${hostOf(login.origin)}`} disabled={!isConnected} onClick={() => confirm({
                title: `Delete the login for ${hostOf(login.origin)}?`, body: "The saved username and password are removed and can't be restored.",
                confirmLabel: "Delete login", danger: true, onConfirm: () => remove("vault_delete", { id: login.id }),
              })} />
            </li>
          ))}
        </StoredList>
      </Panel>
    </>
  );
}

function MacroForm({ request, onClose }: { request: Request; onClose: () => void }) {
  const [title, setTitle] = useState("");
  const [prompt, setPrompt] = useState("");
  const { busy, error, submit } = useSubmit();
  const over = prompt.trim().length - MAX_TASK_LENGTH;
  return (
    <form className="space-y-3" onSubmit={(e) => {
      e.preventDefault();
      void submit(() => request("macro_save", { title: title.trim(), prompt: prompt.trim() }), onClose);
    }}>
      <Field id="macro-title" label="Name" maxLength={100} value={title} onChange={(e) => setTitle(e.target.value)} autoFocus />
      <div>
        <label htmlFor="macro-prompt" className="block text-sm font-medium text-text-primary mb-1">Task</label>
        <textarea id="macro-prompt" rows={3} value={prompt} onChange={(e) => setPrompt(e.target.value)} aria-invalid={over > 0} className={inputClass} />
      </div>
      <FormError>{over > 0 ? `Shorten the task by ${over} characters.` : error}</FormError>
      <div className="flex gap-2">
        <Button type="submit" tone="primary" busy={busy} disabled={!title.trim() || !prompt.trim() || over > 0}>Save macro</Button>
        <Button onClick={onClose}>Cancel</Button>
      </div>
    </form>
  );
}

export function MacrosPanel({ macros, isConnected, request, notify, confirm, onRun }: {
  macros: { status: ListStatus; items: Macro[] }; isConnected: boolean; request: Request; notify: (message: string) => void; confirm: Confirm; onRun: (task: string) => void;
}) {
  const [adding, setAdding] = useState(false);
  const addRef = useReturnFocus(adding);
  const remove = useRemove(request, notify);
  return (
    <Panel title="Macros" action={!adding && macros.status === "ready" && <Button ref={addRef} disabled={!isConnected} onClick={() => setAdding(true)}>Add macro</Button>}>
      {adding && <MacroForm request={request} onClose={() => setAdding(false)} />}
      <StoredList status={macros.status} count={macros.items.length} name="macros" isConnected={isConnected} onReset={() => remove("macros_reset")}
        empty="No macros yet. Save a task you repeat often, then run it in one click.">
        {macros.items.map((macro) => (
          <li key={macro.id} className={rowClass}>
            <div className="flex-1 min-w-0 text-sm">
              <p className="font-semibold text-text-primary truncate">{macro.title}</p>
              <p className="text-text-muted truncate">{macro.prompt}</p>
            </div>
            <IconButton icon="play" label={`Run ${macro.title}`} disabled={!isConnected} onClick={() => onRun(macro.prompt)} />
            <IconButton icon="trash" danger label={`Delete ${macro.title}`} disabled={!isConnected} onClick={() => confirm({
              title: `Delete "${macro.title}"?`, body: "The macro is removed and can't be restored.",
              confirmLabel: "Delete macro", danger: true, onConfirm: () => remove("macro_delete", { id: macro.id }),
            })} />
          </li>
        ))}
      </StoredList>
    </Panel>
  );
}

const OUTCOME: Record<string, { label: string; tone: string }> = {
  completed: { label: "Completed", tone: "text-success" },
  incomplete: { label: "Not finished", tone: "text-warning" },
  stopped: { label: "Stopped", tone: "text-text-muted" },
  failed: { label: "Failed", tone: "text-error" },
  // Saved by versions before outcomes were separated.
  idle: { label: "Stopped", tone: "text-text-muted" },
  error: { label: "Failed", tone: "text-error" },
};

const when = (iso: string) => new Date(iso).toLocaleString(undefined, { dateStyle: "medium", timeStyle: "short" });

export function HistoryPanel({ history, isConnected, request, notify, onRun }: {
  history: { status: ListStatus; items: RunRecord[] }; isConnected: boolean; request: Request; notify: (message: string) => void; onRun: (task: string) => void;
}) {
  const remove = useRemove(request, notify);
  return (
    <Panel title="History">
      <StoredList status={history.status} count={history.items.length} name="history" isConnected={isConnected} onReset={() => remove("run_history_reset")}
        empty="No runs yet. Finished tasks show up here so you can run them again.">
        {[...history.items].reverse().map((run) => {
          const count = run.steps?.length ?? 0;
          const outcome = OUTCOME[run.outcome ?? ""] ?? { label: "Unknown", tone: "text-text-muted" };
          return (
            <li key={run.id} className={rowClass}>
              <details className="group flex-1 min-w-0 text-sm">
                <summary className="cursor-pointer min-h-touch flex flex-col justify-center rounded-btn">
                  <span className="font-semibold text-text-primary truncate group-open:whitespace-normal break-words">{run.instruction}</span>
                  <span className="text-xs text-text-muted"><span className={`font-semibold ${outcome.tone}`}>{outcome.label}</span> · {when(run.startedAt)} · {count === 1 ? "1 step" : `${count} steps`}</span>
                </summary>
                <ul className="py-2 space-y-1 text-text-secondary">
                  {(run.steps ?? []).map((step, index) => <li key={index} className="break-words" title={step.detail}>{step.status === "failed" ? "Failed: " : ""}{plainStep(step.detail)}</li>)}
                </ul>
              </details>
              <IconButton icon="play" label={`Run again: ${run.instruction}`} disabled={!isConnected} onClick={() => onRun(run.instruction)} />
            </li>
          );
        })}
      </StoredList>
    </Panel>
  );
}
