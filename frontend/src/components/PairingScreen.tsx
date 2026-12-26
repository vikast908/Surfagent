"use client";

import { useState } from "react";
import { Button, Field, Logo } from "@/components/ui";

export default function PairingScreen({ onPair, error }: { onPair: (code: string) => Promise<void>; error: string }) {
  const [code, setCode] = useState("");
  const [missing, setMissing] = useState("");
  const [busy, setBusy] = useState(false);

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    const value = code.trim().split("pair=").pop()!;
    if (!value) return setMissing("Paste the link or code from the terminal.");
    setBusy(true);
    setMissing("");
    await onPair(value);
    setBusy(false);
  };

  return (
    <main id="main-content" className="min-h-dvh flex flex-col justify-center p-4 sm:p-10 bg-accent">
      <form onSubmit={submit} className="w-full max-w-lg mx-auto bg-bg-surface rounded-card p-6 sm:p-8 space-y-5">
        <p className="flex items-center gap-2.5 text-lg font-bold font-wide text-text-primary"><Logo className="w-9 h-9" />SurfAgent</p>
        <h1 className="text-2xl font-bold font-wide text-text-primary">Connect this browser</h1>
        <p className="text-base text-text-secondary">
          SurfAgent accepts one browser at a time. Open the newest link printed in the terminal where SurfAgent is running, or paste it here.
          Connecting here disconnects any other browser.
        </p>
        <Field id="pair-code" label="Link or code" value={code} onChange={(e) => setCode(e.target.value)} error={missing || error} autoComplete="off" spellCheck={false} autoFocus />
        <Button type="submit" tone="primary" busy={busy} className="w-full">Connect</Button>
      </form>
    </main>
  );
}
