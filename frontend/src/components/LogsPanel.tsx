"use client";

import { useRef, useEffect, useState } from "react";

export interface LogEntry {
  id: string;
  type: "action" | "info" | "error" | "success";
  message: string;
  timestamp: Date;
  status?: "pending" | "running" | "done" | "failed";
}

interface LogsPanelProps {
  logs: LogEntry[];
}

const statusIcon = (status?: string) => {
  switch (status) {
    case "pending":
      return "○";
    case "running":
      return "◎";
    case "done":
      return "●";
    case "failed":
      return "✕";
    default:
      return "›";
  }
};

const statusColor = (status?: string, type?: string) => {
  if (type === "error") return "text-[var(--error)]";
  if (type === "success") return "text-[var(--success)]";
  switch (status) {
    case "pending":
      return "text-[var(--text-secondary)]";
    case "running":
      return "text-[var(--warning)]";
    case "done":
      return "text-[var(--success)]";
    case "failed":
      return "text-[var(--error)]";
    default:
      return "text-[var(--text-secondary)]";
  }
};

export default function LogsPanel({ logs }: LogsPanelProps) {
  const scrollRef = useRef<HTMLDivElement>(null);
  const [collapsed, setCollapsed] = useState(true);

  useEffect(() => {
    if (scrollRef.current && !collapsed) {
      scrollRef.current.scrollTop = scrollRef.current.scrollHeight;
    }
  }, [logs, collapsed]);

  return (
    <div className={`flex flex-col bg-[var(--bg-secondary)] rounded-xl border border-[var(--border-color)] transition-all duration-200 ${collapsed ? "h-[36px]" : "h-full"}`}>
      {/* Header — always visible, clickable to toggle */}
      <button
        onClick={() => setCollapsed(!collapsed)}
        className="flex items-center gap-2 px-4 py-2 border-b border-[var(--border-color)] hover:bg-[var(--bg-tertiary)] transition-colors rounded-t-xl w-full text-left"
      >
        <span className={`text-xs text-[var(--text-secondary)] transition-transform duration-200 ${collapsed ? "" : "rotate-90"}`}>
          ▶
        </span>
        <span className="text-xs font-mono text-[var(--text-secondary)]">$</span>
        <h2 className="text-sm font-semibold text-[var(--text-primary)]">
          Actions Log
        </h2>
        <span className="text-xs text-[var(--text-secondary)] ml-auto">
          {logs.length} entries
        </span>
      </button>

      {/* Log entries — hidden when collapsed */}
      {!collapsed && (
        <div ref={scrollRef} className="flex-1 overflow-y-auto p-3 space-y-1 font-mono text-xs">
          {logs.length === 0 && (
            <p className="text-[var(--text-secondary)] text-center py-4">
              No actions yet
            </p>
          )}
          {logs.map((log) => (
            <div key={log.id} className="flex items-start gap-2 py-0.5">
              <span className={`${statusColor(log.status, log.type)} flex-shrink-0 w-4 text-center`}>
                {statusIcon(log.status)}
              </span>
              <span className="text-[var(--text-secondary)] flex-shrink-0">
                {log.timestamp.toLocaleTimeString("en-US", {
                  hour12: false,
                  hour: "2-digit",
                  minute: "2-digit",
                  second: "2-digit",
                })}
              </span>
              <span className={statusColor(log.status, log.type)}>
                {log.message}
              </span>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
