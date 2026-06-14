"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { useFocusTrap } from "@/hooks/useFocusTrap";
import { track, T } from "@/lib/telemetry";

export interface Command {
  id: string;
  label: string;
  hint?: string;
  group?: string;
  disabled?: boolean;
  run: () => void;
}

/**
 * ⌘/Ctrl+K command palette — keyboard-first access to every primary action
 * (Linear/Notion pattern). Self-contained: owns its open state + global hotkey,
 * traps focus, restores it on close. Commands are supplied by the host.
 */
export default function CommandPalette({ commands }: { commands: Command[] }) {
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState("");
  const [active, setActive] = useState(0);
  const inputRef = useRef<HTMLInputElement>(null);
  const listRef = useRef<HTMLDivElement>(null);
  const trapRef = useFocusTrap<HTMLDivElement>(open);

  // Global hotkey: ⌘K / Ctrl+K toggles; works from anywhere.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && (e.key === "k" || e.key === "K")) {
        e.preventDefault();
        setOpen((o) => {
          const next = !o;
          if (next) track(T.commandPaletteOpen);
          return next;
        });
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);

  useEffect(() => {
    if (open) {
      setQuery("");
      setActive(0);
      // focus the search after mount so the trap has something to hold
      requestAnimationFrame(() => inputRef.current?.focus());
    }
  }, [open]);

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    const usable = commands.filter((c) => !c.disabled);
    if (!q) return usable;
    return usable.filter(
      (c) => c.label.toLowerCase().includes(q) || c.group?.toLowerCase().includes(q) || c.hint?.toLowerCase().includes(q)
    );
  }, [commands, query]);

  useEffect(() => {
    if (active >= filtered.length) setActive(filtered.length > 0 ? filtered.length - 1 : 0);
  }, [filtered, active]);

  const close = () => setOpen(false);
  const choose = (c: Command) => {
    close();
    track(T.commandRun, { id: c.id });
    c.run();
  };

  if (!open) return null;

  return (
    <div className="fixed inset-0 z-[70] flex items-start justify-center px-4 pt-[12vh] bg-black/50" onClick={close}>
      <div
        ref={trapRef}
        role="dialog"
        aria-modal="true"
        aria-label="Command palette"
        onClick={(e) => e.stopPropagation()}
        className="w-full max-w-lg bg-bg-surface border border-border-strong rounded-card shadow-2xl overflow-hidden animate-slide-in"
      >
        <div className="flex items-center gap-2 px-4 py-3 border-b border-border-subtle">
          <svg aria-hidden="true" className="w-4 h-4 text-text-muted flex-shrink-0" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
            <path strokeLinecap="round" strokeLinejoin="round" d="M21 21l-6-6m2-5a7 7 0 11-14 0 7 7 0 0114 0z" />
          </svg>
          <input
            ref={inputRef}
            type="text"
            value={query}
            onChange={(e) => { setQuery(e.target.value); setActive(0); }}
            placeholder="Type a command…"
            aria-label="Search commands"
            aria-controls="command-list"
            className="flex-1 bg-transparent text-sm text-text-primary placeholder:text-text-muted focus:outline-none"
            onKeyDown={(e) => {
              if (e.key === "Escape") { e.preventDefault(); close(); }
              else if (e.key === "ArrowDown") { e.preventDefault(); setActive((a) => Math.min(filtered.length - 1, a + 1)); }
              else if (e.key === "ArrowUp") { e.preventDefault(); setActive((a) => Math.max(0, a - 1)); }
              else if (e.key === "Enter") { e.preventDefault(); const c = filtered[active]; if (c) choose(c); }
            }}
          />
          <kbd className="text-[10px] font-mono text-text-muted bg-bg-elevated rounded px-1.5 py-0.5 border border-border-subtle">Esc</kbd>
        </div>

        <div id="command-list" ref={listRef} role="listbox" aria-label="Commands" className="max-h-[50vh] overflow-y-auto py-1.5">
          {filtered.length === 0 ? (
            <p className="px-4 py-6 text-center text-xs text-text-muted">No matching commands.</p>
          ) : (
            filtered.map((c, i) => (
              <button
                key={c.id}
                role="option"
                aria-selected={i === active}
                onMouseEnter={() => setActive(i)}
                onClick={() => choose(c)}
                className={`flex items-center gap-3 w-full text-left px-4 py-2.5 text-sm transition-colors ${
                  i === active ? "bg-accent/15 text-text-primary" : "text-text-secondary hover:bg-bg-elevated/60"
                }`}
              >
                {c.group && <span className="text-[10px] uppercase tracking-wider text-text-muted w-16 flex-shrink-0">{c.group}</span>}
                <span className="flex-1 truncate">{c.label}</span>
                {c.hint && <span className="text-[11px] font-mono text-text-muted flex-shrink-0">{c.hint}</span>}
              </button>
            ))
          )}
        </div>
      </div>
    </div>
  );
}
