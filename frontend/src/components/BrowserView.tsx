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
  onBrowserClick: (x: number, y: number) => void;
  onBrowserScroll: (deltaY: number) => void;
  onBrowserType: (text: string) => void;
  onBrowserKeyPress: (key: string) => void;
  onToggleManual: () => void;
  onHandBack: () => void;
  onNavigate: (url: string) => void;
  onSwitchTab: (index: number) => void;
  onPause: () => void;
  onResume: () => void;
  onStop: () => void;
  onRestartBrowser: () => void;
}

// Click ripple effect
function ClickRipple({ x, y }: { x: number; y: number }) {
  return <div className="click-ripple" style={{ left: x, top: y }} />;
}

export default function BrowserView({
  screenshot, currentUrl, tabs, activeTabIndex, elements, isConnected, connectionState, currentAction, agentStatus,
  isManualMode, onBrowserClick, onBrowserScroll, onBrowserType, onBrowserKeyPress,
  onToggleManual, onHandBack, onNavigate, onSwitchTab, onPause, onResume, onStop, onRestartBrowser,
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
    (e: React.MouseEvent<HTMLImageElement | HTMLDivElement>) => {
      if (!isManualMode || !imgRef.current) return;
      const img = imgRef.current;
      const rect = img.getBoundingClientRect();
      const { scale, offsetX, offsetY } = imgBounds;
      const natW = img.naturalWidth || 1280, natH = img.naturalHeight || 800;
      
      const x = (e.clientX - rect.left - offsetX) / scale;
      const y = (e.clientY - rect.top - offsetY) / scale;
      
      if (x >= 0 && x <= natW && y >= 0 && y <= natH) {
        onBrowserClick(Math.round(x), Math.round(y));
        // Ripple at click position relative to the container
        const rippleX = e.clientX - rect.left;
        const rippleY = e.clientY - rect.top;
        const id = Math.random().toString(36).slice(2);
        setRipples((prev) => [...prev, { id, x: rippleX, y: rippleY }]);
        setTimeout(() => setRipples((prev) => prev.filter((r) => r.id !== id)), 500);
      }
    },
    [isManualMode, onBrowserClick, imgBounds]
  );

  useEffect(() => {
    if (!isManualMode) return;
    const handler = (e: KeyboardEvent) => {
      if ((e.target as HTMLElement)?.tagName === "INPUT") return;
      e.preventDefault();
      if (e.key.length === 1) onBrowserType(e.key);
      else if (["Enter", "Tab", "Escape", "Backspace", "ArrowDown", "ArrowUp", "ArrowLeft", "ArrowRight"].includes(e.key)) onBrowserKeyPress(e.key);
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

  const isActive = agentStatus === "running" || agentStatus === "paused" || agentStatus === "takeover";

  return (
    <div className={`flex flex-col h-full bg-bg-surface rounded-xl border overflow-hidden transition-shadow duration-300 ${
      agentStatus === "running" && !isManualMode ? "border-accent/50 animate-exec-pulse" : "border-border-subtle"
    }`}>
      {/* Controls row */}
      <div style={{ display: "flex", alignItems: "center", gap: "6px", padding: "8px 12px", background: "#1F2937", borderBottom: "1px solid #374151", flexWrap: "wrap" }}>
        <span style={{ width: 8, height: 8, borderRadius: "50%", background: isConnected ? "#22C55E" : "#EF4444", marginRight: 4 }} />
        {agentStatus === "running" && (
          <button onClick={onPause} style={{ padding: "5px 12px", fontSize: 11, fontWeight: 600, borderRadius: 6, background: "rgba(245,158,11,0.25)", color: "#F59E0B", border: "1px solid rgba(245,158,11,0.5)", cursor: "pointer" }}>Pause</button>
        )}
        {agentStatus === "paused" && !isManualMode && (
          <button onClick={onResume} style={{ padding: "5px 12px", fontSize: 11, fontWeight: 600, borderRadius: 6, background: "rgba(34,197,94,0.25)", color: "#22C55E", border: "1px solid rgba(34,197,94,0.5)", cursor: "pointer" }}>Resume</button>
        )}
        {!isManualMode ? (
          <button onClick={onToggleManual} style={{ padding: "5px 12px", fontSize: 11, fontWeight: 600, borderRadius: 6, background: "rgba(245,158,11,0.25)", color: "#F59E0B", border: "1px solid rgba(245,158,11,0.5)", cursor: "pointer" }}>Take Control</button>
        ) : (
          <button onClick={onHandBack} style={{ padding: "5px 12px", fontSize: 11, fontWeight: 700, borderRadius: 6, background: "#4F46E5", color: "#fff", border: "none", cursor: "pointer" }}>Hand Back</button>
        )}
        {isActive && (
          <button onClick={onStop} style={{ padding: "5px 12px", fontSize: 11, fontWeight: 600, borderRadius: 6, background: "rgba(239,68,68,0.25)", color: "#EF4444", border: "1px solid rgba(239,68,68,0.5)", cursor: "pointer" }}>Stop</button>
        )}
        <button onClick={onRestartBrowser} title="Restart" style={{ padding: "4px 8px", fontSize: 11, borderRadius: 6, background: "transparent", color: "#9CA3AF", border: "1px solid #374151", cursor: "pointer" }}>
          <svg style={{ width: 14, height: 14 }} fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
            <path strokeLinecap="round" strokeLinejoin="round" d="M4 4v5h.582m15.356 2A8.001 8.001 0 004.582 9m0 0H9m11 11v-5h-.581m0 0a8.003 8.003 0 01-15.357-2m15.357 2H15" />
          </svg>
        </button>
      </div>

      {/* Tab bar */}
      {tabs && tabs.length > 0 && (
        <div className="flex items-center px-2 pt-2 bg-[#111827] border-b border-[#374151] overflow-x-auto no-scrollbar gap-1">
          {tabs.map((tab, idx) => (
            <div
              key={idx}
              onClick={() => onSwitchTab(idx)}
              className={`flex items-center max-w-[150px] min-w-[80px] px-3 py-1.5 rounded-t-lg border border-b-0 cursor-pointer transition-colors animate-tab-enter ${
                idx === activeTabIndex
                  ? "bg-bg text-text-primary border-border-strong border-b-transparent z-10"
                  : "bg-bg-elevated/50 text-text-muted border-border-subtle hover:bg-bg-elevated"
              }`}
              style={{ marginBottom: idx === activeTabIndex ? -1 : 0, animationDelay: `${idx * 50}ms` }}
            >
              <div className={`w-2 h-2 rounded-full mr-2 flex-shrink-0 transition-colors ${idx === activeTabIndex ? "bg-accent" : "bg-border-strong"}`} />
              <span className="text-[10px] truncate" title={tab.title}>{tab.title || "New Tab"}</span>
            </div>
          ))}
        </div>
      )}

      {/* URL bar — separate row */}
      <div className="flex items-center px-3 py-1 bg-bg border-b border-border-subtle">
        {editingUrl ? (
          <form onSubmit={handleUrlSubmit} className="flex-1 min-w-0">
            <input type="text" value={urlInput} onChange={(e) => setUrlInput(e.target.value)}
              onBlur={() => setEditingUrl(false)} autoFocus placeholder="Enter URL..."
              className="w-full bg-bg-elevated rounded-md px-2.5 py-1 text-[11px] font-mono text-text-primary border border-accent/50 focus:outline-none" />
          </form>
        ) : (
          <div onClick={() => { setUrlInput(currentUrl); setEditingUrl(true); }}
            className="flex-1 bg-bg-elevated rounded-md px-2.5 py-1 text-[11px] font-mono text-text-muted truncate border border-border-subtle cursor-text hover:border-border-strong transition-colors">
            {currentUrl || "about:blank"}
          </div>
        )}
      </div>

      {/* Manual mode banner */}
      {isManualMode && (
        <div className="flex items-center gap-2 px-3 py-1.5 bg-warning/5 border-b border-warning/20">
          <div className="w-1.5 h-1.5 rounded-full bg-warning animate-pulse" />
          <span className="text-[11px] font-medium text-warning flex-1">Click to interact, scroll with wheel, type with keyboard. Press <kbd className="px-1 py-0.5 bg-warning/10 rounded text-[10px]">Esc</kbd> to hand back.</span>
          <button onClick={() => setShowTypeBar(!showTypeBar)}
            className="px-2 py-0.5 text-[10px] rounded bg-warning/10 text-warning hover:bg-warning/20 transition-colors">
            {showTypeBar ? "Hide" : "Type"}
          </button>
        </div>
      )}
      {isManualMode && showTypeBar && (
        <form onSubmit={handleTypeSubmit} className="flex items-center gap-1.5 px-3 py-1.5 bg-bg border-b border-border-subtle">
          <input type="text" value={typingText} onChange={(e) => setTypingText(e.target.value)}
            placeholder="Type text..." autoFocus
            className="flex-1 text-[12px] font-mono px-2.5 py-1 rounded-md bg-bg-elevated border border-border-subtle text-text-primary focus:outline-none focus:border-accent placeholder:text-text-muted" />
          <button type="submit" className="px-2.5 py-1 text-[11px] rounded-md bg-accent text-white hover:bg-accent-hover transition-colors">Send</button>
          <button type="button" onClick={() => onBrowserKeyPress("Enter")} className="px-1.5 py-1 text-[11px] rounded-md bg-bg-elevated text-text-muted hover:text-text-secondary transition-colors">Enter</button>
          <button type="button" onClick={() => onBrowserKeyPress("Tab")} className="px-1.5 py-1 text-[11px] rounded-md bg-bg-elevated text-text-muted hover:text-text-secondary transition-colors">Tab</button>
        </form>
      )}

      {/* Browser content with click ripples */}
      <div className={`flex-1 relative bg-bg overflow-hidden ${isManualMode ? "cursor-crosshair" : ""}`}
        tabIndex={isManualMode ? 0 : undefined} onWheel={handleWheel}>
        {screenshot ? (
          <>
            <img ref={imgRef} src={`data:image/jpeg;base64,${screenshot}`} alt="Browser view" onLoad={() => setImgBounds(b => ({ ...b, ready: true }))}
              className="w-full h-full object-contain" onClick={handleScreenClick} draggable={false} />
            
            {/* Interactive DOM Overlay */}
            {isManualMode && imgBounds.ready && elements && elements.length > 0 && (
              <div className="absolute inset-0 pointer-events-none">
                {elements.map((el, i) => {
                  if (!el.bbox || el.bbox.width === 0) return null;
                  return (
                    <div
                      key={i}
                      onClick={(e) => { e.stopPropagation(); handleScreenClick(e as unknown as React.MouseEvent<HTMLImageElement | HTMLDivElement>); }}
                      className="absolute border border-transparent hover:border-accent hover:bg-accent/10 cursor-pointer pointer-events-auto transition-colors z-10"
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
              <div className="absolute inset-0 bg-error/5 animate-pulse flex items-center justify-center pointer-events-none">
                <div className="bg-error/10 p-4 rounded-full border border-error/20 scale-150">
                  <svg className="w-12 h-12 text-error/40" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={1}>
                    <path strokeLinecap="round" strokeLinejoin="round" d="M12 9v2m0 4h.01m-6.938 4h13.856c1.54 0 2.502-1.667 1.732-3L13.732 4c-.77-1.333-2.694-1.333-3.464 0L3.34 16c-.77 1.333.192 3 1.732 3z" />
                  </svg>
                </div>
              </div>
            )}
          </>
        ) : (
          <div className="flex items-center justify-center h-full">
            <div className="text-center">
              <div className="w-12 h-12 rounded-xl bg-bg-surface border border-border-subtle flex items-center justify-center mx-auto mb-3">
                <svg className="w-6 h-6 text-text-muted/20" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={1}>
                  <path strokeLinecap="round" strokeLinejoin="round" d="M21 12a9 9 0 01-9 9m9-9a9 9 0 00-9-9m9 9H3m9 9a9 9 0 01-9-9m9 9c1.657 0 3-4.03 3-9s-1.343-9-3-9m0 18c-1.657 0-3-4.03-3-9s1.343-9 3-9" />
                </svg>
              </div>
              <p className="text-xs text-text-muted">
                {connectionState === "reconnecting" ? "Reconnecting..." : isConnected ? "Waiting for a task..." : connectionState === "disconnected" ? "Connection lost" : "Connecting..."}
              </p>
            </div>
          </div>
        )}
      </div>

      {/* Status bar */}
      {(currentAction || isManualMode || agentStatus === "paused") && (
        <div className={`flex items-center gap-2.5 px-3 py-2 border-t ${
          isManualMode ? "bg-warning/5 border-warning/20" : agentStatus === "running" ? "bg-accent/5 border-accent/20" : agentStatus === "paused" ? "bg-warning/5 border-warning/20" : "bg-bg-surface border-border-subtle"
        }`}>
          <div className="relative flex-shrink-0">
            <div className={`w-1.5 h-1.5 rounded-full ${isManualMode ? "bg-warning" : agentStatus === "running" ? "bg-accent" : "bg-warning"}`} />
            {(agentStatus === "running" || isManualMode) && (
              <div className={`absolute inset-0 w-1.5 h-1.5 rounded-full ${isManualMode ? "bg-warning" : "bg-accent"} animate-ping opacity-40`} />
            )}
          </div>
          <span className="text-[11px] font-mono text-text-muted truncate flex-1">
            {isManualMode ? "You have control" : agentStatus === "paused" ? "Paused" : currentAction}
          </span>
          {isManualMode && <button onClick={onHandBack} className="px-3 py-1 text-[11px] font-bold rounded-md bg-accent text-white hover:bg-accent-hover transition-colors">Hand Back</button>}
          {agentStatus === "paused" && !isManualMode && <button onClick={onResume} className="px-3 py-1 text-[11px] font-bold rounded-md bg-success/20 text-success hover:bg-success/30 transition-colors">Resume</button>}
        </div>
      )}
    </div>
  );
}
