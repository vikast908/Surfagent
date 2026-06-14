"use client";

import { useRef, useState, useCallback, useEffect } from "react";
import type { InteractiveElement } from "@/context/AgentContext";

interface BrowserViewProps {
  screenshot: string | null;
  currentUrl: string;
  tabs: { title: string; url: string }[];
  activeTabIndex: number;
  elements: InteractiveElement[];
  isConnected: boolean;
  connectionState: string;
  currentAction: string;
  agentStatus: string;
  isManualMode: boolean;
  isStalled?: boolean;
  isRestarting?: boolean;
  onBrowserClick: (x: number, y: number) => void;
  onBrowserScroll: (deltaY: number) => void;
  onBrowserType: (text: string) => void;
  onBrowserKeyPress: (key: string) => void;
  onToggleManual: () => void;
  onHandBack: () => void;
  onNavigate: (url: string) => void;
  onSwitchTab: (index: number) => void;
  onReconnect: () => void;
  onPause: () => void;
  onResume: () => void;
  onStop: () => void;
  onRestartBrowser: () => void;
}

// Click ripple effect
function ClickRipple({ x, y }: { x: number; y: number }) {
  return <div className="click-ripple" style={{ left: x, top: y }} />;
}

// Shared button styles (Tailwind tokens — gives consistent hover/focus, unlike the old inline styles)
const ctrlBtn = "px-3 py-1.5 text-[11px] font-semibold rounded-md border transition-colors min-h-[30px]";

export default function BrowserView({
  screenshot, currentUrl, tabs, activeTabIndex, elements, isConnected, connectionState, currentAction, agentStatus,
  isManualMode, isStalled, isRestarting, onBrowserClick, onBrowserScroll, onBrowserType, onBrowserKeyPress,
  onToggleManual, onHandBack, onNavigate, onSwitchTab, onReconnect, onPause, onResume, onStop, onRestartBrowser,
}: BrowserViewProps) {
  const imgRef = useRef<HTMLImageElement>(null);
  const [typingText, setTypingText] = useState("");
  const [showTypeBar, setShowTypeBar] = useState(false);
  const [ripples, setRipples] = useState<{ id: string; x: number; y: number }[]>([]);
  const [urlInput, setUrlInput] = useState("");
  const [editingUrl, setEditingUrl] = useState(false);
  const [imgBounds, setImgBounds] = useState({ scale: 1, offsetX: 0, offsetY: 0, ready: false });

  // Update image bounds on resize or screenshot change
  useEffect(() => {
    const updateBounds = () => {
      if (!imgRef.current) return;
      const img = imgRef.current;
      const rect = img.getBoundingClientRect();
      const natW = img.naturalWidth || 1280, natH = img.naturalHeight || 800;
      if (natW === 0 || rect.width === 0) return;
      const scale = Math.min(rect.width / natW, rect.height / natH);
      const rW = natW * scale, rH = natH * scale;
      const offsetX = (rect.width - rW) / 2;
      const offsetY = (rect.height - rH) / 2;
      setImgBounds({ scale, offsetX, offsetY, ready: true });
    };
    updateBounds();
    window.addEventListener("resize", updateBounds);
    return () => window.removeEventListener("resize", updateBounds);
  }, [screenshot]);

  const handleScreenClick = useCallback(
    (e: React.MouseEvent<HTMLImageElement | HTMLDivElement | HTMLButtonElement>) => {
      if (!isManualMode || !imgRef.current) return;
      const img = imgRef.current;
      const rect = img.getBoundingClientRect();
      const { scale, offsetX, offsetY } = imgBounds;
      const natW = img.naturalWidth || 1280, natH = img.naturalHeight || 800;

      const x = (e.clientX - rect.left - offsetX) / scale;
      const y = (e.clientY - rect.top - offsetY) / scale;

      if (x >= 0 && x <= natW && y >= 0 && y <= natH) {
        onBrowserClick(Math.round(x), Math.round(y));
        const rippleX = e.clientX - rect.left;
        const rippleY = e.clientY - rect.top;
        const id = Math.random().toString(36).slice(2);
        setRipples((prev) => [...prev, { id, x: rippleX, y: rippleY }]);
        setTimeout(() => setRipples((prev) => prev.filter((r) => r.id !== id)), 500);
      }
    },
    [isManualMode, onBrowserClick, imgBounds]
  );

  // Click the center of a known interactive element (used for keyboard activation of overlay targets)
  const clickElementCenter = useCallback((el: InteractiveElement) => {
    if (!el.bbox) return;
    onBrowserClick(Math.round(el.bbox.x + el.bbox.width / 2), Math.round(el.bbox.y + el.bbox.height / 2));
  }, [onBrowserClick]);

  useEffect(() => {
    if (!isManualMode) return;
    const handler = (e: KeyboardEvent) => {
      if ((e.target as HTMLElement)?.tagName === "INPUT") return;
      // Never swallow browser/OS shortcuts — only forward plain text & nav keys.
      if (e.ctrlKey || e.metaKey || e.altKey) return;
      if (e.key.length === 1) { e.preventDefault(); onBrowserType(e.key); }
      else if (["Enter", "Tab", "Escape", "Backspace", "ArrowDown", "ArrowUp", "ArrowLeft", "ArrowRight"].includes(e.key)) {
        e.preventDefault(); onBrowserKeyPress(e.key);
      }
    };
    window.addEventListener("keydown", handler);
    return () => window.removeEventListener("keydown", handler);
  }, [isManualMode, onBrowserKeyPress, onBrowserType]);

  const handleWheel = useCallback(
    (e: React.WheelEvent) => { if (isManualMode) { e.preventDefault(); onBrowserScroll(e.deltaY); } },
    [isManualMode, onBrowserScroll]
  );

  const handleTypeSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (typingText) { onBrowserType(typingText); setTypingText(""); }
  };

  const handleUrlSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (urlInput.trim()) {
      let url = urlInput.trim();
      if (!url.startsWith("http://") && !url.startsWith("https://")) url = "https://" + url;
      onNavigate(url);
      setEditingUrl(false);
    }
  };

  // Keyboard navigation across tabs (left/right arrows)
  const handleTabKey = (e: React.KeyboardEvent, idx: number) => {
    if (e.key === "ArrowRight") { e.preventDefault(); onSwitchTab(Math.min(tabs.length - 1, idx + 1)); }
    else if (e.key === "ArrowLeft") { e.preventDefault(); onSwitchTab(Math.max(0, idx - 1)); }
  };

  const isActive = agentStatus === "running" || agentStatus === "paused" || agentStatus === "takeover";

  return (
    <div className={`flex flex-col h-full w-full bg-bg-surface rounded-xl border overflow-hidden transition-shadow duration-300 ${
      agentStatus === "running" && !isManualMode ? "border-accent/50 animate-exec-pulse" : "border-border-subtle"
    }`}>
      {/* Controls row */}
      <div className="flex items-center gap-1.5 px-3 py-2 bg-bg-surface border-b border-border-strong flex-wrap">
        <span className={`w-2 h-2 rounded-full mr-1 ${isConnected ? "bg-success" : "bg-error"}`}
          role="img" aria-label={isConnected ? "Connected" : "Disconnected"} title={isConnected ? "Connected" : "Disconnected"} />
        {agentStatus === "running" && (
          <button onClick={onPause} className={`${ctrlBtn} bg-warning/15 text-warning border-warning/40 hover:bg-warning/25`}>Pause</button>
        )}
        {agentStatus === "paused" && !isManualMode && (
          <button onClick={onResume} className={`${ctrlBtn} bg-success/15 text-success border-success/40 hover:bg-success/25`}>Resume</button>
        )}
        {!isManualMode ? (
          <button onClick={onToggleManual} className={`${ctrlBtn} bg-warning/15 text-warning border-warning/40 hover:bg-warning/25`}>Take Control</button>
        ) : (
          <button onClick={onHandBack} className={`${ctrlBtn} bg-accent text-white border-transparent hover:bg-accent-hover font-bold`}>Hand Back</button>
        )}
        {isActive && (
          <button onClick={onStop} className={`${ctrlBtn} bg-error/15 text-error border-error/40 hover:bg-error/25`}>Stop</button>
        )}
        <button onClick={onRestartBrowser} aria-label="Restart browser"
          className="px-2.5 py-1.5 rounded-md bg-transparent text-text-secondary border border-border-strong hover:text-text-primary hover:bg-bg-elevated transition-colors min-h-[30px] min-w-[30px] flex items-center justify-center">
          <svg aria-hidden="true" className="w-3.5 h-3.5" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
            <path strokeLinecap="round" strokeLinejoin="round" d="M4 4v5h.582m15.356 2A8.001 8.001 0 004.582 9m0 0H9m11 11v-5h-.581m0 0a8.003 8.003 0 01-15.357-2m15.357 2H15" />
          </svg>
        </button>
      </div>

      {/* Tab bar */}
      {tabs && tabs.length > 0 && (
        <div role="tablist" aria-label="Browser tabs" className="flex items-center px-2 pt-2 bg-bg border-b border-border-strong overflow-x-auto no-scrollbar gap-1">
          {tabs.map((tab, idx) => (
            <button
              key={idx}
              role="tab"
              aria-selected={idx === activeTabIndex}
              tabIndex={idx === activeTabIndex ? 0 : -1}
              onClick={() => onSwitchTab(idx)}
              onKeyDown={(e) => handleTabKey(e, idx)}
              title={tab.title}
              className={`flex items-center max-w-[150px] min-w-[88px] px-3 py-2 rounded-t-lg border border-b-0 cursor-pointer transition-colors animate-tab-enter ${
                idx === activeTabIndex
                  ? "bg-bg-surface text-text-primary border-border-strong z-10"
                  : "bg-bg-elevated/50 text-text-secondary border-border-subtle hover:bg-bg-elevated"
              }`}
              style={{ marginBottom: idx === activeTabIndex ? -1 : 0, animationDelay: `${idx * 50}ms` }}
            >
              <span aria-hidden="true" className={`w-2 h-2 rounded-full mr-2 flex-shrink-0 transition-colors ${idx === activeTabIndex ? "bg-accent" : "bg-border-strong"}`} />
              <span className="text-[11px] truncate">{tab.title || "New Tab"}</span>
            </button>
          ))}
        </div>
      )}

      {/* URL bar — separate row */}
      <div className="flex items-center px-3 py-1.5 bg-bg border-b border-border-subtle">
        {editingUrl ? (
          <form onSubmit={handleUrlSubmit} className="flex-1 min-w-0">
            <label htmlFor="url-input" className="sr-only">Address bar</label>
            <input id="url-input" type="text" value={urlInput} onChange={(e) => setUrlInput(e.target.value)}
              onBlur={() => setEditingUrl(false)} autoFocus placeholder="Enter URL..."
              className="w-full bg-bg-elevated rounded-md px-2.5 py-1.5 text-xs font-mono text-text-primary border border-accent focus:outline-none focus:ring-1 focus:ring-accent/40" />
          </form>
        ) : (
          <button onClick={() => { setUrlInput(currentUrl); setEditingUrl(true); }} aria-label="Edit address — go to a URL"
            className="flex-1 text-left bg-bg-elevated rounded-md px-2.5 py-1.5 text-xs font-mono text-text-muted truncate border border-border-strong cursor-text hover:border-accent/50 transition-colors">
            {currentUrl || "about:blank"}
          </button>
        )}
      </div>

      {/* Manual mode banner */}
      {isManualMode && (
        <div className="flex items-center gap-2 px-3 py-2 bg-warning/5 tint-solid-warning border-b border-warning/20">
          <div className="w-1.5 h-1.5 rounded-full bg-warning animate-pulse" aria-hidden="true" />
          <span className="text-xs font-medium text-warning flex-1">Click to interact, scroll with the wheel, type with the keyboard. Press <kbd className="px-1 py-0.5 bg-warning/10 rounded text-[11px]">Esc</kbd> to hand back.</span>
          <button onClick={() => setShowTypeBar(!showTypeBar)} aria-expanded={showTypeBar}
            className="px-2.5 py-1 text-[11px] rounded bg-warning/10 text-warning hover:bg-warning/20 transition-colors min-h-[28px]">
            {showTypeBar ? "Hide typing bar" : "Type"}
          </button>
        </div>
      )}
      {isManualMode && showTypeBar && (
        <form onSubmit={handleTypeSubmit} className="flex items-center gap-1.5 px-3 py-2 bg-bg border-b border-border-subtle">
          <label htmlFor="type-bar" className="sr-only">Text to type into the page</label>
          <input id="type-bar" type="text" value={typingText} onChange={(e) => setTypingText(e.target.value)}
            placeholder="Type text..." autoFocus
            className="flex-1 text-xs font-mono px-2.5 py-1.5 rounded-md bg-bg-elevated border border-border-strong text-text-primary focus:outline-none focus:border-accent focus:ring-1 focus:ring-accent/40 placeholder:text-text-muted" />
          <button type="submit" className="px-3 py-1.5 text-[11px] rounded-md bg-accent text-white hover:bg-accent-hover transition-colors min-h-[30px]">Send</button>
          <button type="button" onClick={() => onBrowserKeyPress("Enter")} className="px-2 py-1.5 text-[11px] rounded-md bg-bg-elevated text-text-secondary hover:text-text-primary transition-colors min-h-[30px]">Enter</button>
          <button type="button" onClick={() => onBrowserKeyPress("Tab")} className="px-2 py-1.5 text-[11px] rounded-md bg-bg-elevated text-text-secondary hover:text-text-primary transition-colors min-h-[30px]">Tab</button>
        </form>
      )}

      {/* Browser content with click ripples */}
      <div className={`flex-1 relative bg-bg overflow-hidden ${isManualMode ? "cursor-crosshair" : ""}`}
        tabIndex={isManualMode ? 0 : undefined} onWheel={handleWheel}
        role={isManualMode ? "application" : undefined}
        aria-label={isManualMode ? "Interactive browser view — click, scroll, and type to control the page" : undefined}>
        {screenshot ? (
          <>
            {/* eslint-disable-next-line @next/next/no-img-element -- live base64 stream (~2fps); next/image can't optimize a data URI that changes every frame */}
            <img ref={imgRef} src={`data:image/jpeg;base64,${screenshot}`}
              alt={`Live browser view of ${currentUrl || "the current page"}`}
              onLoad={() => setImgBounds(b => ({ ...b, ready: true }))}
              className={`w-full h-full object-contain transition-opacity duration-300 ${isRestarting ? "opacity-40" : ""}`}
              onClick={handleScreenClick} draggable={false} />

            {/* Restart freeze-frame — last frame stays, dimmed, until a fresh one arrives. */}
            {isRestarting && (
              <div className="absolute inset-0 flex items-center justify-center pointer-events-none">
                <div className="flex items-center gap-2 px-3 py-1.5 rounded-full bg-bg-surface/90 border border-border-strong text-xs text-text-secondary shadow-lg">
                  <span className="w-3 h-3 rounded-full border-2 border-accent border-t-transparent animate-spin-slow" aria-hidden="true" />
                  Restarting browser…
                </div>
              </div>
            )}

            {/* Interactive DOM Overlay — focusable buttons so manual mode works by keyboard too */}
            {isManualMode && imgBounds.ready && elements && elements.length > 0 && (
              <div className="absolute inset-0 pointer-events-none">
                {elements.map((el, i) => {
                  if (!el.bbox || el.bbox.width === 0) return null;
                  return (
                    <button
                      key={i}
                      type="button"
                      aria-label={el.text || "Interactive element"}
                      onClick={(e) => { e.stopPropagation(); clickElementCenter(el); }}
                      className="absolute border border-transparent hover:border-accent hover:bg-accent/10 focus-visible:border-accent focus-visible:bg-accent/10 cursor-pointer pointer-events-auto transition-colors z-10"
                      style={{
                        left: el.bbox.x * imgBounds.scale + imgBounds.offsetX,
                        top: el.bbox.y * imgBounds.scale + imgBounds.offsetY,
                        width: el.bbox.width * imgBounds.scale,
                        height: el.bbox.height * imgBounds.scale,
                      }}
                      title={el.text}
                    />
                  );
                })}
              </div>
            )}

            {ripples.map((r) => <ClickRipple key={r.id} x={r.x} y={r.y} />)}

            {/* Error pulse overlay */}
            {agentStatus === "error" && (
              <div className="absolute inset-0 bg-error/5 tint-solid-error animate-pulse flex items-center justify-center pointer-events-none">
                <div className="bg-error/10 p-4 rounded-full border border-error/20 scale-150">
                  <svg aria-hidden="true" className="w-12 h-12 text-error/40" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={1}>
                    <path strokeLinecap="round" strokeLinejoin="round" d="M12 9v2m0 4h.01m-6.938 4h13.856c1.54 0 2.502-1.667 1.732-3L13.732 4c-.77-1.333-2.694-1.333-3.464 0L3.34 16c-.77 1.333.192 3 1.732 3z" />
                  </svg>
                </div>
              </div>
            )}
          </>
        ) : (
          <div className={`flex items-center justify-center h-full ${connectionState === "connecting" || connectionState === "reconnecting" ? "skeleton-frame" : ""}`}>
            <div className="text-center">
              <div className="w-12 h-12 rounded-xl bg-bg-surface border border-border-subtle flex items-center justify-center mx-auto mb-3">
                <svg aria-hidden="true" className="w-6 h-6 text-text-muted/40" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={1}>
                  <path strokeLinecap="round" strokeLinejoin="round" d="M21 12a9 9 0 01-9 9m9-9a9 9 0 00-9-9m9 9H3m9 9a9 9 0 01-9-9m9 9c1.657 0 3-4.03 3-9s-1.343-9-3-9m0 18c-1.657 0-3-4.03-3-9s1.343-9 3-9" />
                </svg>
              </div>
              <p className="text-sm text-text-muted">
                {connectionState === "reconnecting" ? "Reconnecting..." : isConnected ? "Waiting for a task..." : connectionState === "disconnected" ? "Connection lost" : "Connecting..."}
              </p>
              {connectionState === "disconnected" && (
                <button onClick={onReconnect}
                  className="mt-4 px-4 py-2 text-xs font-semibold rounded-btn bg-accent text-white hover:bg-accent-hover transition-colors">
                  Reconnect
                </button>
              )}
            </div>
          </div>
        )}
      </div>

      {/* Status bar */}
      {(currentAction || isManualMode || agentStatus === "paused" || isStalled) && (
        <div className={`flex items-center gap-2.5 px-3 py-2 border-t ${
          isManualMode ? "bg-warning/5 border-warning/20" : isStalled ? "bg-warning/5 border-warning/20" : agentStatus === "running" ? "bg-accent/5 border-accent/20" : agentStatus === "paused" ? "bg-warning/5 border-warning/20" : "bg-bg-surface border-border-subtle"
        }`}>
          <div className="relative flex-shrink-0" aria-hidden="true">
            <div className={`w-1.5 h-1.5 rounded-full ${isManualMode ? "bg-warning" : isStalled ? "bg-warning" : agentStatus === "running" ? "bg-accent" : "bg-warning"}`} />
            {(agentStatus === "running" || isManualMode) && (
              <div className={`absolute inset-0 w-1.5 h-1.5 rounded-full ${isManualMode ? "bg-warning" : "bg-accent"} animate-ping opacity-40`} />
            )}
          </div>
          <span className="text-xs font-mono text-text-secondary truncate flex-1">
            {isManualMode ? "You have control" : agentStatus === "paused" ? "Paused" : isStalled ? "Still working — this is taking longer than usual…" : currentAction}
          </span>
        </div>
      )}
    </div>
  );
}
