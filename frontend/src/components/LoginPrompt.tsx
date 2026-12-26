"use client";

import { useEffect, useRef, useState } from "react";
import type { LoginField, LoginRequest } from "@/lib/protocol";
import { hostOf } from "@/lib/protocol";
import { isDialogOpen } from "@/hooks/useDialog";
import { Button, Field, FormError, Icon } from "@/components/ui";

const INPUT: Record<LoginField["kind"], { type: string; autoComplete: string }> = {
  username: { type: "text", autoComplete: "username" },
  password: { type: "password", autoComplete: "current-password" },
  code: { type: "text", autoComplete: "one-time-code" },
  text: { type: "text", autoComplete: "off" },
};

// Mounted with key={loginId}, so typed values never carry over to another site.
export default function LoginPrompt({ request, disabled, onSubmit, onChoose, onTakeOver }: {
  request: LoginRequest;
  disabled: boolean;
  onSubmit: (fields: { id: string; value: string }[], save: boolean) => Promise<void>;
  onChoose: (credentialId: string) => Promise<void>;
  onTakeOver: () => void;
}) {
  const [values, setValues] = useState<Record<string, string>>({});
  const [save, setSave] = useState(false);
  const [checked, setChecked] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const cardRef = useRef<HTMLElement>(null);
  const site = hostOf(request.origin);

  // Typing has to land here and not in the task box, where a password would be readable.
  // It waits until the card has a size, because a small screen shows the chat only after this mounts.
  useEffect(() => {
    const observer = new ResizeObserver(([entry]) => {
      if (!entry.contentRect.width) return;
      observer.disconnect();
      if (!isDialogOpen()) cardRef.current?.querySelector<HTMLElement>("button, input")?.focus();
    });
    observer.observe(cardRef.current!);
    return () => observer.disconnect();
  }, []);
  const missing = (field: LoginField) => field.required && !values[field.id];

  const send = async (work: Promise<void>) => {
    setBusy(true);
    setError("");
    try {
      await work;
    } catch (err) {
      setError((err as Error).message);
    }
    setBusy(false);
  };

  const submit = (e: React.FormEvent) => {
    e.preventDefault();
    setChecked(true);
    const invalid = request.fields.find(missing);
    if (invalid) {
      document.getElementById(invalid.id)?.focus();
      return;
    }
    void send(onSubmit(request.fields.map((field) => ({ id: field.id, value: values[field.id] })).filter((field) => field.value), save));
  };

  return (
    <section ref={cardRef} aria-labelledby="login-title" className="bg-bg rounded-card overflow-hidden animate-slide-in">
      <h2 id="login-title" className="flex items-center gap-2 px-4 py-3 bg-field-needs text-lg font-bold text-on-needs">
        <Icon name="lock" className="w-5 h-5" /> <span className="min-w-0 break-words">Sign in to {site}</span>
      </h2>
      <div className="p-4 space-y-4">
      {request.choices.length > 0 && (
        <div className="space-y-2">
          <p className="text-sm text-text-secondary">Use a saved login:</p>
          {request.choices.map((choice) => (
            <Button key={choice.id} className="w-full" disabled={disabled || busy} onClick={() => void send(onChoose(choice.id))}>
              {choice.username || choice.label}
            </Button>
          ))}
        </div>
      )}
      <form onSubmit={submit} noValidate className="space-y-4">
        {request.fields.map((field) => (
          <Field key={field.id} id={field.id} label={field.label} {...INPUT[field.kind]} required={field.required} disabled={busy}
            value={values[field.id] ?? ""} onChange={(e) => setValues((prev) => ({ ...prev, [field.id]: e.target.value }))}
            error={checked && missing(field) ? `${field.label} is required.` : undefined} />
        ))}
        <label className="flex items-center gap-2.5 min-h-control text-sm text-text-secondary">
          <input type="checkbox" checked={save} onChange={(e) => setSave(e.target.checked)} className="w-5 h-5 accent-accent" />
          Save this login for {site}
        </label>
        <FormError>{error || request.error}</FormError>
        <div className="flex flex-wrap gap-2">
          <Button type="submit" tone="primary" busy={busy} disabled={disabled} className="flex-1">Sign in</Button>
          <Button disabled={disabled || busy} onClick={onTakeOver}>Sign in myself</Button>
        </div>
        <p className="text-sm text-text-muted">
          Your details go to {site}, never to the AI model. Saved logins are encrypted on this computer.
        </p>
      </form>
      </div>
    </section>
  );
}
