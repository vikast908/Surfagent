"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import type { BrowserInput, ControlAction } from "@/context/AgentContext";
import type { ConnectionState } from "@/hooks/useWebSocket";
import type { BrowserState, Frame, Target } from "@/lib/protocol";
import { Button, Spinner, inputClass } from "@/components/ui";

const FORWARDED_KEYS = ["Enter", "Backspace", "Delete", "ArrowDown", "ArrowUp", "ArrowLeft", "ArrowRight", "Home", "End", "PageUp", "PageDown"];
const DEFAULT_RATIO = 1366 / 800;
const DRAG_SLOP_PX = 8;

interface BrowserViewProps {
  frame: Frame | null;
  browserState: BrowserState;
  connectionState: ConnectionState;
  isActive: boolean;
  isManualMode: boolean;
  isLocked: boolean;
  onControl: (action: ControlAction) => void;
  onInput: (input: BrowserInput) => Promise<boolean>;
  onRestart: () => void;
}

// Where the page is drawn inside the letterboxed image, and how much it is scaled.
function fitFrame(img: HTMLImageElement) {
  const { clientWidth, clientHeight, naturalWidth, naturalHeight } = img;
  if (!clientWidth || !naturalWidth) return null;
  const scale = Math.min(clientWidth / naturalWidth, clientHeight / naturalHeight);
  return { scale, left: (clientWidth - naturalWidth * scale) / 2, top: (clientHeight - naturalHeight * scale) / 2 };
}

export default function BrowserView({ frame, browserState, connectionState, isActive, isManualMode, isLocked, onControl, onInput, onRestart }: BrowserViewProps) {
  const imgRef = useRef<HTMLImageElement>(null);
  const surfaceRef = useRef<HTMLDivElement>(null);
  const tabsRef = useRef<HTMLDivElement>(null);
  const [fit, setFit] = useState<ReturnType<typeof fitFrame>>(null);
  const [address, setAddress] = useState<string | null>(null);
  const [text, setText] = useState("");
  const [ratio, setRatio] = useState(DEFAULT_RATIO);
  const [mark, setMark] = useState<{ x: number; y: number; id: number } | null>(null);
  const isConnected = connectionState === "connected";
  const usable = isConnected && browserState === "ready";
  const pageUrl = !frame || frame.url === "about:blank" ? "" : frame.url;
  const canNavigate = usable && (isManualMode || !isActive);
  const hasFrame = Boolean(frame);

  useEffect(() => {
    const img = imgRef.current;
    if (!img) return;
    const observer = new ResizeObserver(() => setFit(fitFrame(img)));
    observer.observe(img);
    return () => observer.disconnect();
  }, [hasFrame]);

  // Where a pointer is on the page itself, or null when it is outside.
  const pagePoint = useCallback((e: { clientX: number; clientY: number }) => {
    const img = imgRef.current;
    const place = img && fitFrame(img);
    if (!place) return null;
    const box = img.getBoundingClientRect();
    const x = Math.round((e.clientX - box.left - place.left) / place.scale);
    const y = Math.round((e.clientY - box.top - place.top) / place.scale);
    return x < 0 || x > img.naturalWidth || y < 0 || y > img.naturalHeight ? null : { x, y };
  }, []);

  // Wheel events arrive much faster than the page can scroll, so they are merged.
  const scroll = useRef<{ delta: number; sending: boolean; point: { x: number; y: number } | null }>({ delta: 0, sending: false, point: null });
  const flushScroll = useCallback(async () => {
    const state = scroll.current;
    if (state.sending) return;
    state.sending = true;
    while (Math.abs(state.delta) >= 1) {
      const deltaY = Math.max(-5000, Math.min(5000, state.delta));
      state.delta = 0;
      if (!(await onInput({ action: "scroll", deltaY, ...state.point }))) state.delta = 0; // a later gesture must not replay this one
    }
    state.sending = false;
  }, [onInput]);
  useEffect(() => {
    const surface = surfaceRef.current;
    if (!surface || !isManualMode) return;
    const onWheel = (e: WheelEvent) => {
      e.preventDefault();
      scroll.current.delta += e.deltaY;
      scroll.current.point = pagePoint(e);
      void flushScroll();
    };
    surface.addEventListener("wheel", onWheel, { passive: false });
    return () => surface.removeEventListener("wheel", onWheel);
  }, [isManualMode, flushScroll, pagePoint]);

  // Dragging up and down with a finger scrolls the page. Sideways drags move the view itself.
  const drag = useRef({ y: 0, moved: 0 });
  const onDragStart = (e: React.PointerEvent) => {
    drag.current = { y: e.clientY, moved: 0 };
    scroll.current.point = pagePoint(e);
  };
  const onDrag = (e: React.PointerEvent) => {
    if (e.pointerType !== "touch" || !e.isPrimary || !fit) return;
    const change = drag.current.y - e.clientY;
    drag.current = { y: e.clientY, moved: drag.current.moved + Math.abs(change) };
    if (drag.current.moved < DRAG_SLOP_PX) return;
    scroll.current.delta += change / fit.scale;
    void flushScroll();
  };
  const ignoreClickAfterDrag = (e: React.MouseEvent) => {
    if (e.detail > 0 && drag.current.moved >= DRAG_SLOP_PX) e.stopPropagation();
  };

  // Focus goes to the page when the user takes control, unless they are typing.
  useEffect(() => {
    if (isManualMode && !document.activeElement?.matches("input, textarea")) surfaceRef.current?.focus({ preventScroll: true });
  }, [isManualMode]);

  const clickAt = (e: React.MouseEvent) => {
    const point = pagePoint(e);
    if (!isManualMode || !usable || !point) return;
    const box = imgRef.current!.getBoundingClientRect();
    setMark((previous) => ({ x: e.clientX - box.left, y: e.clientY - box.top, id: (previous?.id ?? 0) + 1 }));
    void onInput({ action: "click", ...point });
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

  const isBlank = usable && !isManualMode && frame?.url === "about:blank";

  return (
    <section aria-label="Browser" className="flex flex-col min-h-0 min-w-0 w-full bg-bg-elevated">
      <div className="flex flex-shrink-0 items-center gap-2 px-3 py-2 bg-bg-surface">
        <form className="flex-1 min-w-address" onSubmit={(e) => {
          e.preventDefault();
          if (address?.trim()) void onInput({ action: "navigate", url: address.trim() }).then((ok) => { if (ok) setAddress(null); });
        }}>
          <label htmlFor="address" className="sr-only">Page address</label>
          <input id="address" type="text" inputMode="url" autoComplete="off" spellCheck={false} disabled={!canNavigate}
            placeholder="No page open yet" value={address ?? pageUrl} onChange={(e) => setAddress(e.target.value)} onFocus={(e) => e.target.select()}
            onBlur={() => { if (address === pageUrl) setAddress(null); }}
            onKeyDown={(e) => { if (e.key === "Escape") setAddress(null); }}
            title={canNavigate ? undefined : "Take control to open another page"} className={`${inputClass} truncate`} />
        </form>
        <Button tone="quiet" aria-label="Restart browser" title="Restart browser" disabled={!isConnected || isLocked || browserState === "restarting"} onClick={onRestart}>Restart</Button>
      </div>

      {tabs.length > 1 && (
        <div ref={tabsRef} role="tablist" aria-label="Browser tabs" className="flex flex-shrink-0 gap-1 px-3 bg-bg-surface overflow-x-auto">
          {tabs.map((tab, index) => {
            const selected = index === frame!.activeTabIndex;
            return (
              <button key={index} type="button" role="tab" aria-selected={selected} tabIndex={selected ? 0 : -1} title={tab.url} disabled={!canNavigate && !selected}
                onClick={() => { if (!selected) void onInput({ action: "switch_tab", index }); }} onKeyDown={(e) => onTabKey(e, index)}
                className={`min-h-control max-w-tab px-3 truncate text-sm border-b-2 transition-colors duration-150 ${selected ? "border-accent-text text-text-primary font-semibold" : "border-transparent text-text-muted hover:text-text-primary"}`}>
                {tab.title || "New tab"}
              </button>
            );
          })}
        </div>
      )}

      {/* On a small screen the page fills the height while the user has control, so its controls are big enough to tap. */}
      <div className={isManualMode ? "contents max-lg:flex max-lg:flex-1 max-lg:min-h-0 max-lg:overflow-x-auto" : "contents"}>
      <div ref={surfaceRef} data-testid="browser-surface" tabIndex={isManualMode ? 0 : undefined} role={isManualMode ? "application" : undefined}
        aria-label={isManualMode ? "Page. Typing goes to the page. Tab moves through its controls, Escape hands control back." : undefined}
        onPointerDown={isManualMode ? onDragStart : undefined} onPointerMove={isManualMode ? onDrag : undefined} onClickCapture={isManualMode ? ignoreClickAfterDrag : undefined}
        onClick={clickAt} onKeyDown={isManualMode ? onSurfaceKey : undefined}
        style={{ aspectRatio: ratio }} className={`relative overflow-hidden ${isManualMode ? "group touch-pan-x touch-pinch-zoom cursor-crosshair outline-none max-lg:h-full max-lg:min-w-full max-lg:flex-shrink-0 lg:w-full lg:min-h-0" : "w-full min-h-0"}`}>
        {frame && (
          // eslint-disable-next-line @next/next/no-img-element
          <img ref={imgRef} src={`data:image/jpeg;base64,${frame.image}`} alt={`Live view of ${frame.url}`} draggable={false}
            onLoad={(e) => {
              setFit(fitFrame(e.currentTarget));
              setRatio(e.currentTarget.naturalWidth / e.currentTarget.naturalHeight || DEFAULT_RATIO);
            }}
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
            className="page-target absolute cursor-crosshair"
            style={{
              left: fit.left + target.bbox.x * fit.scale, top: fit.top + target.bbox.y * fit.scale,
              width: target.bbox.width * fit.scale, height: target.bbox.height * fit.scale,
            }} />
        ))}
        {isManualMode && <span aria-hidden="true" className="absolute inset-0 border-4 group-focus-visible:border-8 border-field-you pointer-events-none" />}
        {mark && <span key={mark.id} aria-hidden="true" className="click-mark" style={{ left: mark.x, top: mark.y }} onAnimationEnd={() => setMark(null)} />}
        {isBlank && (
          <div className="absolute inset-0 flex flex-col justify-center gap-2 px-6 sm:px-12 bg-screen text-on-screen">
            <p className="text-2xl lg:text-4xl font-bold font-wide text-balance">The live page shows up here</p>
            <p className="max-w-prose text-base">You&apos;ll see each page as SurfAgent uses it.</p>
          </div>
        )}
        {(!frame || !usable) && (
          <div role="status" className="absolute inset-0 flex items-center justify-center p-4">
            <div className="max-w-sm p-5 bg-bg-surface border border-border-strong rounded-card">
              {browserState === "failed" ? (
                <>
                  <p className="text-lg font-semibold text-text-primary">The browser isn&apos;t running</p>
                  <p className="mt-1 mb-4 text-sm text-text-secondary">It closed or couldn&apos;t start. Restarting keeps your site sign-ins.</p>
                  <Button tone="primary" disabled={!isConnected} onClick={() => onControl("restart_browser")}>Restart browser</Button>
                </>
              ) : (
                <p className="flex items-center gap-2 text-sm text-text-secondary">
                  {connectionState !== "disconnected" && <Spinner />}
                  {browserState === "restarting" ? "Restarting the browser…" : isConnected ? "Loading the browser view…" : connectionState === "disconnected" ? "Not connected to the agent server." : "Connecting to the agent server…"}
                </p>
              )}
            </div>
          </div>
        )}
      </div>

      </div>

      {isManualMode && (
        <form className="flex flex-shrink-0 items-center gap-2 px-3 py-2 bg-bg-surface" onSubmit={(e) => {
          e.preventDefault();
          if (text) void onInput({ action: "type", text }).then((ok) => { if (ok) setText(""); });
        }}>
          <label htmlFor="page-text" className="sr-only">Text to type into the page</label>
          <input id="page-text" type="text" autoComplete="off" value={text} maxLength={2000} onChange={(e) => setText(e.target.value)} disabled={!usable}
            placeholder="Text for the selected field" className={`${inputClass} min-w-0`} />
          <Button type="submit" disabled={!usable || !text}>Type</Button>
          <Button disabled={!usable} onClick={() => void onInput({ action: "press", key: "Enter" })}>Enter</Button>
          <Button disabled={!usable} onClick={() => void onInput({ action: "press", key: "Tab" })}>Tab</Button>
        </form>
      )}
    </section>
  );
}
