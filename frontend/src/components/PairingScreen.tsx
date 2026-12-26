"use client";

import { useState } from "react";
import { Button, Field } from "@/components/ui";

export default function PairingScreen({ onPair }: { onPair: (code: string) => Promise<void> }) {
  const [code, setCode] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    const value = code.trim().split("pair=").pop()!;
    if (!value) return setError("Paste the link or code from the terminal.");
    setBusy(true);
    setError("");
    try {
      await onPair(value);
    } catch (err) {
      setError((err as Error).message);
      setBusy(false);
    }
  };

  return (
    <main id="main-content" className="min-h-dvh flex items-center justify-center p-4 bg-bg">
      <form onSubmit={submit} className="w-full max-w-md bg-bg-surface border border-border-strong rounded-card p-6 space-y-4">
        <h1 className="text-lg font-semibold text-text-primary">Connect this browser</h1>
        <p className="text-sm text-text-secondary">
          SurfAgent accepts one browser at a time. Open the newest link printed in the terminal where SurfAgent is running, or paste it here.
          Connecting here disconnects any other browser.
        </p>
        <Field id="pair-code" label="Link or code" value={code} onChange={(e) => setCode(e.target.value)} error={error} autoComplete="off" spellCheck={false} autoFocus />
        <Button type="submit" tone="primary" busy={busy} className="w-full">Connect</Button>
      </form>
    </main>
  );
}
