"use client";

type AgentStatus = "idle" | "running" | "paused" | "error" | "completed" | "takeover";

interface ControlBarProps {
  status: AgentStatus;
  onPause: () => void;
  onResume: () => void;
  onStop: () => void;
  onTakeControl: () => void;
  onHandBack: () => void;
  isConnected: boolean;
}

export default function ControlBar({
  status,
  onPause,
  onResume,
  onStop,
  onTakeControl,
  onHandBack,
  isConnected,
}: ControlBarProps) {
  const statusLabel: Record<AgentStatus, string> = {
    idle: "Idle",
    running: "Running",
    paused: "Paused",
    error: "Error",
    completed: "Completed",
    takeover: "Manual Control",
  };

  const statusDotColor: Record<AgentStatus, string> = {
    idle: "bg-[var(--text-secondary)]",
    running: "bg-[var(--success)] animate-pulse",
    paused: "bg-[var(--warning)]",
    error: "bg-[var(--error)]",
    completed: "bg-[var(--accent)]",
    takeover: "bg-orange-500 animate-pulse",
  };

  return (
    <div className="flex items-center gap-3 px-4 py-2.5 bg-[var(--bg-secondary)] rounded-xl border border-[var(--border-color)]">
      {/* Status */}
      <div className="flex items-center gap-2">
        <div className={`w-2 h-2 rounded-full ${statusDotColor[status]}`} />
        <span className="text-xs font-medium text-[var(--text-secondary)] uppercase tracking-wider">
          {statusLabel[status]}
        </span>
      </div>

      <div className="flex-1" />

      {/* Connection indicator */}
      <span className={`text-xs ${isConnected ? "text-[var(--success)]" : "text-[var(--error)]"}`}>
        {isConnected ? "Connected" : "Disconnected"}
      </span>

      <div className="w-px h-5 bg-[var(--border-color)]" />

      {/* Controls */}
      {status === "running" && (
        <>
          <button
            onClick={onPause}
            className="px-3 py-1.5 text-xs font-medium rounded-md bg-[var(--warning)] text-black hover:opacity-90 transition-opacity"
          >
            Pause
          </button>
          <button
            onClick={onTakeControl}
            className="px-3 py-1.5 text-xs font-medium rounded-md bg-orange-500 text-white hover:opacity-90 transition-opacity"
          >
            Take Control
          </button>
        </>
      )}

      {status === "paused" && (
        <>
          <button
            onClick={onResume}
            className="px-3 py-1.5 text-xs font-medium rounded-md bg-[var(--success)] text-black hover:opacity-90 transition-opacity"
          >
            Resume
          </button>
          <button
            onClick={onTakeControl}
            className="px-3 py-1.5 text-xs font-medium rounded-md bg-orange-500 text-white hover:opacity-90 transition-opacity"
          >
            Take Control
          </button>
        </>
      )}

      {status === "takeover" && (
        <button
          onClick={onHandBack}
          className="px-3 py-1.5 text-xs font-medium rounded-md bg-[var(--accent)] text-white hover:opacity-90 transition-opacity animate-pulse"
        >
          Hand Back to Agent
        </button>
      )}

      {status === "idle" && isConnected && (
        <button
          onClick={onTakeControl}
          className="px-3 py-1.5 text-xs font-medium rounded-md bg-orange-500 text-white hover:opacity-90 transition-opacity"
        >
          Take Control
        </button>
      )}

      {(status === "running" || status === "paused" || status === "takeover") && (
        <button
          onClick={onStop}
          className="px-3 py-1.5 text-xs font-medium rounded-md bg-[var(--error)] text-white hover:opacity-90 transition-opacity"
        >
          Stop
        </button>
      )}
    </div>
  );
}
