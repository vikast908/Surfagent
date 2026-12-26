"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import type { BrowserInput, ControlAction } from "@/context/AgentContext";
import type { ConnectionState } from "@/hooks/useWebSocket";
import type { BrowserState, Frame, Target } from "@/lib/protocol";
import type { RunView } from "@/lib/runState";
import { Button, IconButton, Spinner, inputClass } from "@/components/ui";

const FORWARDED_KEYS = ["Enter", "Backspace", "Delete", "ArrowDown", "ArrowUp", "ArrowLeft", "ArrowRight", "Home", "End", "PageUp", "PageDown"];
const STAGE_LABEL = { navigating: "Navigating", reading: "Reading", acting: "Acting", verifying: "Checking" };

interface BrowserViewProps {
  frame: Frame | null;
  browserState: BrowserState;
  connectionState: ConnectionState;
  run: RunView | null;
  isActive: boolean;
  isManualMode: boolean;
  isStalled: boolean;
  busy: ControlAction | "task" | null;
  onControl: (action: ControlAction) => void;
  onInput: (input: BrowserInput) => Promise<boolean>;
  onRestart: () => void;
  onReconnect: () => void;
}

// Where the page is drawn inside the letterboxed image, and how much it is scaled.
function fitFrame(img: HTMLImageElement) {
  const { clientWidth, clientHeight, naturalWidth, naturalHeight } = img;
  if (!clientWidth || !naturalWidth) return null;
  const scale = Math.min(clientWidth / naturalWidth, clientHeight / naturalHeight);
  return { scale, left: (clientWidth - naturalWidth * scale) / 2, top: (clientHeight - naturalHeight * scale) / 2 };
}

export default function BrowserView({ frame, browserState, connectionState, run, isActive, isManualMode, isStalled, busy, onControl, onInput, onRestart, onReconnect }: BrowserViewProps) {
  const imgRef = useRef<HTMLImageElement>(null);
  const surfaceRef = useRef<HTMLDivElement>(null);
  const tabsRef = useRef<HTMLDivElement>(null);
  const [fit, setFit] = useState<ReturnType<typeof fitFrame>>(null);
  const [address, setAddress] = useState<string | null>(null);
  const [text, setText] = useState("");
  const isConnected = connectionState === "connected";
  const usable = isConnected && browserState === "ready";
  const canNavigate = usable && (isManualMode || !isActive);
  const status = run && isActive ? run.status : null;
  const hasFrame = Boolean(frame);

  useEffect(() => {
    const img = imgRef.current;
    if (!img) return;
    const observer = new ResizeObserver(() => setFit(fitFrame(img)));
    observer.observe(img);
    return () => observer.disconnect();
  }, [hasFrame]);

  // Wheel events arrive much faster than the page can scroll, so they are merged.
  const scroll = useRef({ delta: 0, sending: false });
  const flushScroll = useCallback(async () => {
    const state = scroll.current;
    if (state.sending) return;
    state.sending = true;
    while (Math.abs(state.delta) >= 1) {
      const deltaY = Math.max(-5000, Math.min(5000, state.delta));
      state.delta = 0;
      if (!(await onInput({ action: "scroll", deltaY }))) break;
    }
    state.sending = false;
  }, [onInput]);
  useEffect(() => {
    const surface = surfaceRef.current;
    if (!surface || !isManualMode) return;
    const onWheel = (e: WheelEvent) => {
      e.preventDefault();
      scroll.current.delta += e.deltaY;
      void flushScroll();
    };
    surface.addEventListener("wheel", onWheel, { passive: false });
    return () => surface.removeEventListener("wheel", onWheel);
  }, [isManualMode, flushScroll]);

  // Focus goes to the page when the user takes control, unless they are typing.
  useEffect(() => {
    if (isManualMode && !document.activeElement?.matches("input, textarea")) surfaceRef.current?.focus({ preventScroll: true });
  }, [isManualMode]);

  const clickAt = (e: React.MouseEvent) => {
    const img = imgRef.current;
    const place = img && fitFrame(img);
    if (!isManualMode || !usable || !place) return;
    const box = img.getBoundingClientRect();
    const x = Math.round((e.clientX - box.left - place.left) / place.scale);
    const y = Math.round((e.clientY - box.top - place.top) / place.scale);
    if (x >= 0 && x <= img.naturalWidth && y >= 0 && y <= img.naturalHeight) void onInput({ action: "click", x, y });
  };
  const clickTarget = ({ bbox }: Target) => void onInput({
    action: "click", x: Math.max(0, Math.round(bbox.x + bbox.width / 2)), y: Math.max(0, Math.round(bbox.y + bbox.height / 2)),
  });

  const onSurfaceKey = (e: React.KeyboardEvent) => {
    if (e.key === "Escape") {
      e.preventDefault();
      onControl("handback");
      return;
    }
    // Buttons inside the surface, shortcuts and Tab keep their normal behaviour.
    if (e.target !== e.currentTarget || e.ctrlKey || e.metaKey || e.altKey || e.nativeEvent.isComposing) return;
    if (e.key.length === 1) void onInput({ action: "type", text: e.key });
    else if (FORWARDED_KEYS.includes(e.key)) void onInput({ action: "press", key: e.key });
    else return;
    e.preventDefault();
  };

  const tabs = frame?.tabs ?? [];
  const onTabKey = (e: React.KeyboardEvent, index: number) => {
    const next = { ArrowRight: index + 1, ArrowLeft: index - 1, Home: 0, End: tabs.length - 1 }[e.key];
    if (next === undefined || !tabs[next]) return;
    e.preventDefault();
    tabsRef.current?.querySelectorAll<HTMLElement>('[role="tab"]')[next]?.focus();
    void onInput({ action: "switch_tab", index: next });
  };

  const statusText = isManualMode
    ? run?.takeoverReason || "You have control. Click the page to use it, or press Esc to hand it back."
    : status === "stopping" ? "Stopping after the current action…"
    : status === "paused" ? "Paused"
    : status === "waiting" ? "Waiting for your answer"
    : status === "running" && isStalled ? "Still working. This step is taking longer than usual."
    : status === "running" ? `${run?.stage ? `${STAGE_LABEL[run.stage]}: ` : ""}${run?.activity}`
    : "";

  return (
    <section aria-label="Browser" className="flex flex-col h-full w-full bg-bg-surface rounded-card border border-border-subtle overflow-hidden">
      <div className="flex items-center gap-1.5 px-3 py-2 border-b border-border-subtle flex-wrap">
        {status === "running" && <Button tone="warning" busy={busy === "pause"} disabled={!isConnected} onClick={() => onControl("pause")}>Pause</Button>}
        {status === "paused" && <Button tone="success" busy={busy === "resume"} disabled={!isConnected} onClick={() => onControl("resume")}>Resume</Button>}
        {isManualMode
          ? <Button tone="primary" busy={busy === "handback"} disabled={!isConnected} onClick={() => onControl("handback")}>{isActive ? "Hand back" : "Done"}</Button>
          : <Button tone="warning" busy={busy === "takeover"} disabled={!usable || status === "stopping"} onClick={() => onControl("takeover")}>Take control</Button>}
        {status && <Button tone="stop" busy={busy === "stop" || status === "stopping"} disabled={!isConnected} onClick={() => onControl("stop")}>{status === "stopping" ? "Stopping" : "Stop"}</Button>}
        <IconButton icon="refresh" label="Restart browser" disabled={!isConnected || browserState === "restarting"} onClick={onRestart} />
        <form className="flex-1 min-w-address" onSubmit={(e) => {
          e.preventDefault();
          if (address?.trim()) void onInput({ action: "navigate", url: address.trim() }).then((ok) => { if (ok) setAddress(null); });
        }}>
          <label htmlFor="address" className="sr-only">Page address</label>
          <input id="address" type="text" inputMode="url" autoComplete="off" spellCheck={false} disabled={!canNavigate}
            value={address ?? frame?.url ?? ""} onChange={(e) => setAddress(e.target.value)} onFocus={(e) => e.target.select()}
            onBlur={() => { if (address === frame?.url) setAddress(null); }}
            onKeyDown={(e) => { if (e.key === "Escape") setAddress(null); }}
            title={canNavigate ? undefined : "Take control to open another page"} className={`${inputClass} text-xs font-mono`} />
        </form>
      </div>

      {tabs.length > 1 && (
        <div ref={tabsRef} role="tablist" aria-label="Browser tabs" className="flex gap-1 px-3 pt-1 border-b border-border-subtle overflow-x-auto">
          {tabs.map((tab, index) => {
            const selected = index === frame!.activeTabIndex;
            return (
              <button key={index} type="button" role="tab" aria-selected={selected} tabIndex={selected ? 0 : -1} title={tab.url} disabled={!canNavigate && !selected}
                onClick={() => { if (!selected) void onInput({ action: "switch_tab", index }); }} onKeyDown={(e) => onTabKey(e, index)}
                className={`min-h-control max-w-tab px-3 truncate text-xs border-b-2 transition-colors duration-150 ${selected ? "border-accent text-text-primary" : "border-transparent text-text-muted hover:text-text-primary"}`}>
                {tab.title || "New tab"}
              </button>
            );
          })}
        </div>
      )}

      <div ref={surfaceRef} data-testid="browser-surface" tabIndex={isManualMode ? 0 : undefined} role={isManualMode ? "application" : undefined}
        aria-label={isManualMode ? "Page. Typing goes to the page. Tab moves through its controls, Escape hands control back." : undefined}
        onClick={clickAt} onKeyDown={isManualMode ? onSurfaceKey : undefined}
        className={`relative flex-1 min-h-0 bg-bg ${isManualMode ? "cursor-crosshair ring-2 ring-inset ring-warning/60" : ""}`}>
        {frame && (
          // eslint-disable-next-line @next/next/no-img-element
          <img ref={imgRef} src={`data:image/jpeg;base64,${frame.image}`} alt={`Live view of ${frame.url}`} draggable={false}
            onLoad={(e) => setFit(fitFrame(e.currentTarget))}
            className={`absolute inset-0 w-full h-full object-contain ${usable ? "" : "opacity-40"}`} />
        )}
        {frame && fit && isManualMode && usable && frame.elements.map((target, index) => (
          <button key={index} type="button" aria-label={`Click ${target.text}`}
            onClick={(e) => {
              e.stopPropagation();
              if (e.detail === 0) clickTarget(target); else clickAt(e);
              // The clicked field is in the page, so typing has to go there next.
              surfaceRef.current?.focus({ preventScroll: true });
            }}
            className="absolute cursor-crosshair"
            style={{
              left: fit.left + target.bbox.x * fit.scale, top: fit.top + target.bbox.y * fit.scale,
              width: target.bbox.width * fit.scale, height: target.bbox.height * fit.scale,
            }} />
        ))}
        {(!frame || !usable) && (
          <div role="status" className="absolute inset-0 flex items-center justify-center p-4">
            <div className="max-w-sm p-5 text-center bg-bg-surface border border-border-strong rounded-card">
              {browserState === "failed" ? (
                <>
                  <p className="text-sm font-semibold text-text-primary">The browser isn&apos;t running</p>
                  <p className="mt-1 mb-4 text-xs text-text-secondary">It closed or couldn&apos;t start. Restarting keeps your site sign-ins.</p>
                  <Button tone="primary" disabled={!isConnected} onClick={() => onControl("restart_browser")}>Restart browser</Button>
                </>
              ) : connectionState === "disconnected" ? (
                <>
                  <p className="text-sm font-semibold text-text-primary">Not connected to the agent server</p>
                  <p className="mt-1 mb-4 text-xs text-text-secondary">Check that SurfAgent is running in your terminal.</p>
                  <Button tone="primary" onClick={onReconnect}>Reconnect</Button>
                </>
              ) : (
                <p className="flex items-center gap-2 text-sm text-text-secondary">
                  <Spinner />
                  {browserState === "restarting" ? "Restarting the browser…" : isConnected ? "Loading the browser view…" : "Connecting to the agent server…"}
                </p>
              )}
            </div>
          </div>
        )}
      </div>

      {isManualMode && (
        <form className="flex items-center gap-1.5 px-3 py-2 border-t border-border-subtle" onSubmit={(e) => {
          e.preventDefault();
          if (text) void onInput({ action: "type", text }).then((ok) => { if (ok) setText(""); });
        }}>
          <label htmlFor="page-text" className="sr-only">Text to type into the page</label>
          <input id="page-text" type="text" autoComplete="off" value={text} maxLength={2000} onChange={(e) => setText(e.target.value)} disabled={!usable}
            placeholder="Text for the selected field" className={inputClass} />
          <Button type="submit" disabled={!usable || !text}>Type</Button>
          <Button disabled={!usable} onClick={() => void onInput({ action: "press", key: "Enter" })}>Enter</Button>
          <Button disabled={!usable} onClick={() => void onInput({ action: "press", key: "Tab" })}>Tab</Button>
        </form>
      )}
      {statusText && (
        <p className={`flex items-center gap-2 px-3 py-2 border-t border-border-subtle text-xs ${isManualMode || isStalled || status === "waiting" ? "text-warning" : "text-text-secondary"}`}>
          {status === "running" && <Spinner />}
          <span className="truncate" title={statusText}>{statusText}</span>
        </p>
      )}
    </section>
  );
}
