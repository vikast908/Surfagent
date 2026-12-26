"use client";

import type { ReactNode } from "react";
import { useDialog } from "@/hooks/useDialog";
import type { ConfirmRequest, Decision } from "@/lib/protocol";
import { Button, Icon } from "@/components/ui";

function DialogFrame({ title, onCancel, children }: { title: string; onCancel: () => void; children: ReactNode }) {
  const ref = useDialog<HTMLDivElement>(onCancel);
  return (
    <div className="fixed inset-0 z-dialog flex items-center justify-center p-4 bg-scrim">
      <div ref={ref} role="alertdialog" aria-modal="true" aria-labelledby="dialog-title" aria-describedby="dialog-body"
        className="w-full max-w-md max-h-full overflow-y-auto bg-bg-surface border border-border-strong rounded-card shadow-overlay p-5 animate-slide-in">
        <h2 id="dialog-title" className="text-base font-semibold text-text-primary mb-1.5">{title}</h2>
        {children}
      </div>
    </div>
  );
}

export interface ConfirmOptions { title: string; body?: string; confirmLabel: string; danger?: boolean; onConfirm: () => void }

export function ConfirmDialog({ title, body, confirmLabel, danger, onConfirm, onCancel }: ConfirmOptions & { onCancel: () => void }) {
  return (
    <DialogFrame title={title} onCancel={onCancel}>
      <p id="dialog-body" className="text-sm text-text-secondary leading-relaxed break-words">{body}</p>
      <div className="flex justify-end gap-2 mt-5">
        <Button data-autofocus={danger || undefined} onClick={onCancel}>Cancel</Button>
        <Button data-autofocus={danger ? undefined : true} tone={danger ? "danger" : "primary"} onClick={onConfirm}>{confirmLabel}</Button>
      </div>
    </DialogFrame>
  );
}

// Focus starts on Skip, so a stray Enter can't approve something irreversible.
export function ApprovalDialog({ request, disabled, onDecision }: {
  request: ConfirmRequest; disabled: boolean; onDecision: (decision: Decision) => void;
}) {
  return (
    <DialogFrame title="Approve this step?" onCancel={() => { if (!disabled) onDecision("skip"); }}>
      <div id="dialog-body" className="space-y-2 text-sm text-text-secondary">
        <p className="font-semibold text-text-primary break-words">{request.description}</p>
        <p className="break-all">On {request.origin}</p>
        <p className="flex items-start gap-1.5 text-warning"><Icon name="warning" className="w-4 h-4 mt-0.5" /><span>{request.risk}</span></p>
        <p className="text-xs text-text-muted">Agent confidence: {request.confidence}. Your approval covers only this step.</p>
      </div>
      {disabled && <p role="status" className="mt-3 text-xs text-error">Reconnecting. You can answer once the connection is back.</p>}
      <div className="flex flex-wrap justify-end gap-2 mt-5">
        <Button data-autofocus disabled={disabled} onClick={() => onDecision("skip")}>Skip it</Button>
        <Button tone="warning" disabled={disabled} onClick={() => onDecision("takeover")}>I&apos;ll do it</Button>
        <Button tone="primary" disabled={disabled} onClick={() => onDecision("approve")}>Approve</Button>
      </div>
    </DialogFrame>
  );
}
