"use client";

import { useEffect, useId, useMemo, useState } from "react";
import { isDialogOpen, useDialog } from "@/hooks/useDialog";
import { T, track } from "@/lib/telemetry";
import { Icon } from "@/components/ui";

export interface Command {
  id: string;
  label: string;
  hint?: string;
  group?: string;
  run: () => void;
}

/** ⌘/Ctrl+K access to every primary action. It stays closed while another dialog is open. */
export default function CommandPalette({ commands, suspended }: { commands: Command[]; suspended: boolean }) {
  const [open, setOpen] = useState(false);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (!(e.metaKey || e.ctrlKey) || e.key.toLowerCase() !== "k") return;
      e.preventDefault();
      if (open) return setOpen(false);
      if (isDialogOpen()) return;
      setOpen(true);
      track(T.commandPaletteOpen);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [open]);
  useEffect(() => { if (suspended) setOpen(false); }, [suspended]);

  return open ? <Palette commands={commands} onClose={() => setOpen(false)} /> : null;
}

function Palette({ commands, onClose }: { commands: Command[]; onClose: () => void }) {
  const [query, setQuery] = useState("");
  const [active, setActive] = useState(0);
  const ref = useDialog<HTMLDivElement>(onClose);
  const listId = useId();
  const optionId = (index: number) => `${listId}-${index}`;

  const matches = useMemo(() => {
    const q = query.trim().toLowerCase();
    return commands.filter((c) => [c.label, c.group, c.hint].some((text) => text?.toLowerCase().includes(q)));
  }, [commands, query]);
  const current = Math.min(active, matches.length - 1);

  const move = (index: number) => {
    if (matches.length === 0) return;
    const next = (index + matches.length) % matches.length;
    setActive(next);
    document.getElementById(optionId(next))?.scrollIntoView({ block: "nearest" });
  };
  const choose = (command?: Command) => {
    if (!command) return;
    onClose();
    track(T.commandRun, { id: command.id });
    command.run();
  };

  return (
    <div className="fixed inset-0 z-dialog flex items-start justify-center p-4 lg:pt-24 bg-scrim" onClick={onClose}>
      <div ref={ref} role="dialog" aria-modal="true" aria-label="Commands" onClick={(e) => e.stopPropagation()}
        className="w-full max-w-lg bg-bg-surface border border-border-strong rounded-card shadow-overlay overflow-hidden animate-slide-in">
        <div className="flex items-center gap-2 px-4 border-b border-border-subtle">
          <Icon name="search" className="w-4 h-4 text-text-muted" />
          <input type="text" role="combobox" data-autofocus aria-label="Search commands" aria-expanded="true" aria-controls={listId} aria-autocomplete="list"
            aria-activedescendant={current >= 0 ? optionId(current) : undefined}
            value={query} onChange={(e) => { setQuery(e.target.value); setActive(0); }} placeholder="Search commands"
            className="flex-1 min-h-12 bg-transparent text-sm text-text-primary placeholder:text-text-muted outline-none"
            onKeyDown={(e) => {
              if (e.nativeEvent.isComposing) return;
              if (e.key === "ArrowDown") move(current + 1);
              else if (e.key === "ArrowUp") move(current - 1);
              else if (e.key === "Home") move(0);
              else if (e.key === "End") move(matches.length - 1);
              else if (e.key === "Enter") choose(matches[current]);
              else return;
              e.preventDefault();
            }} />
        </div>
        <div id={listId} role="listbox" aria-label="Commands" className="max-h-palette overflow-y-auto py-1.5">
          {matches.map((command, index) => (
            <div key={command.id} id={optionId(index)} role="option" aria-selected={index === current}
              onMouseMove={() => setActive(index)} onClick={() => choose(command)}
              className={`flex items-center gap-3 px-4 min-h-touch text-sm cursor-pointer ${index === current ? "bg-accent/10 text-text-primary" : "text-text-secondary"}`}>
              <span className="flex-1 truncate">{command.label}</span>
              {(command.hint || command.group) && <span className="text-xs text-text-muted">{command.hint || command.group}</span>}
            </div>
          ))}
        </div>
        {matches.length === 0 && <p role="status" className="px-4 pb-6 text-center text-sm text-text-muted">No commands match “{query}”.</p>}
      </div>
    </div>
  );
}
