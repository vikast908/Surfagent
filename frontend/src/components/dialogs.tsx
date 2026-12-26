"use client";

import { useDialog } from "@/hooks/useDialog";
import { plainApproval } from "@/lib/plainSteps";
import type { ConnectionState } from "@/hooks/useWebSocket";
import type { ConfirmRequest, Decision } from "@/lib/protocol";
import { Button, Icon } from "@/components/ui";

export interface ConfirmOptions { title: string; body?: string; confirmLabel: string; danger?: boolean; onConfirm: () => void }

export function ConfirmDialog({ title, body, confirmLabel, danger, onConfirm, onCancel }: ConfirmOptions & { onCancel: () => void }) {
  const ref = useDialog<HTMLDivElement>(onCancel);
  return (
    <div className="fixed inset-0 z-dialog flex items-center justify-center p-4 bg-scrim">
      <div ref={ref} role="alertdialog" aria-modal="true" aria-labelledby="dialog-title" aria-describedby="dialog-body"
        className="w-full max-w-md max-h-full overflow-y-auto bg-bg-surface rounded-card shadow-overlay p-6 animate-slide-in">
        <h2 id="dialog-title" className="text-xl font-bold text-text-primary mb-2">{title}</h2>
        <p id="dialog-body" className="text-base text-text-secondary break-words">{body}</p>
        <div className="flex flex-wrap justify-end gap-3 mt-6">
          <Button data-autofocus={danger || undefined} onClick={onCancel}>Cancel</Button>
          <Button data-autofocus={danger ? undefined : true} tone={danger ? "danger" : "primary"} onClick={onConfirm}>{confirmLabel}</Button>
        </div>
      </div>
    </div>
  );
}

// Rises over the strap, so the page being decided on stays in view.
// Focus starts on Skip, so a stray Enter can't approve something irreversible.
export function ApprovalSheet({ request, reason, connectionState, onDecision, onStop, onReconnect }: {
  request: ConfirmRequest; reason?: string | null; connectionState: ConnectionState;
  onDecision: (decision: Decision) => void; onStop: () => void; onReconnect: () => void;
}) {
  const disabled = connectionState !== "connected";
  const ref = useDialog<HTMLDivElement>(() => { if (!disabled) onDecision("skip"); });
  const step = plainApproval(request.description);
  return (
    <>
      <div aria-hidden="true" className="fixed inset-0 z-dialog" />
      <div aria-hidden="true" className="hidden lg:block fixed inset-y-0 left-0 w-chat z-dialog bg-scrim" />
      {/* Dims what is under the live page on a small screen. The page stays clear. */}
      <div aria-hidden="true" className="lg:hidden relative z-dialog col-start-1 row-start-2 row-end-5 bg-scrim" />
      <div className="relative z-dialog col-start-1 row-start-2 row-end-5 min-h-0 min-w-0 pointer-events-none lg:col-start-3 lg:row-end-4 lg:self-end lg:min-h-full lg:flex lg:flex-col lg:overflow-clip">
        <div ref={ref} role="alertdialog" aria-modal="true" aria-labelledby="dialog-title" aria-describedby="dialog-body" data-tone="needs"
          className="strap max-lg:absolute max-lg:inset-x-0 max-lg:bottom-0 max-lg:max-h-sheet lg:flex-1 lg:max-h-dvh flex flex-col pointer-events-auto animate-sheet-up">
          {/* The text scrolls when it is long. The answers below it are always on screen. */}
          <div className="min-h-0 overflow-y-auto px-4 pt-4 sm:px-6">
          <h2 id="dialog-title" className="flex items-center gap-2 text-lg font-bold font-wide"><Icon name="warning" className="w-5 h-5" /> Approve this step?</h2>
          <div id="dialog-body" className="grid gap-x-8 gap-y-1 mt-2 text-sm lg:grid-cols-2">
            <div className="space-y-1">
              <p className="text-xl font-bold break-words">{step}</p>
              <p className="break-all">On {request.origin}</p>
            </div>
            <div className="space-y-1">
            {reason && <p className="break-words"><span className="font-semibold">Why:</span> {reason}</p>}
            <p className="break-words"><span className="font-semibold">Risk:</span> {request.risk.replace(/[.!?]?\s*$/, ".")} Your approval covers only this step.</p>
            </div>
          </div>
          <p className="mt-2 text-xs break-words">Agent confidence: {request.confidence}.{step !== request.description && <> Exact step: {request.description}</>}</p>
          </div>
          {disabled && <p role="status" className="flex-shrink-0 px-4 pt-2 sm:px-6 text-sm font-semibold">
            {connectionState === "disconnected" ? "Can't reach the agent server. Check that SurfAgent is running, then reconnect to answer." : "Reconnecting. You can answer once the connection is back."}
          </p>}
          <div className="flex flex-shrink-0 flex-wrap items-center gap-3 px-4 py-4 sm:px-6">
            {connectionState === "disconnected" ? <Button tone="strapSolid" onClick={onReconnect}>Reconnect</Button> : (
              <>
                <Button data-autofocus tone="strap" disabled={disabled} onClick={() => onDecision("skip")}>Skip it</Button>
                <Button tone="strap" disabled={disabled} onClick={() => onDecision("takeover")}>I&apos;ll do it</Button>
                <Button tone="strapSolid" disabled={disabled} onClick={() => onDecision("approve")}>Approve</Button>
                <Button tone="strap" className="ml-auto" disabled={disabled} onClick={onStop}>Stop task</Button>
              </>
            )}
          </div>
        </div>
      </div>
    </>
  );
}
