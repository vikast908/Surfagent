import { useEffect, useRef, useState } from "react";
import type { ControlAction } from "@/context/AgentContext";
import type { ConnectionState } from "@/hooks/useWebSocket";
import { hostOf } from "@/lib/protocol";
import type { BrowserState } from "@/lib/protocol";
import { plainStep } from "@/lib/plainSteps";
import type { RunView } from "@/lib/runState";
import { Button, Icon, Spinner } from "@/components/ui";
import type { IconName } from "@/components/ui";

function currentStep({ stage, activity }: RunView) {
  if (stage === "verifying") return "Checking that it worked";
  if (stage === "reading" && !activity.startsWith("Planning")) return "Reading the page";
  return plainStep(activity).replace(/\.\.\.$/, "…");
}

type Tone = "idle" | "agent" | "you" | "needs" | "done" | "failed";
interface StrapView { tone: Tone; label: string; detail: string; icon?: IconName; spin?: boolean }

interface RunStrapProps {
  run: RunView | null;
  isActive: boolean;
  isManualMode: boolean;
  isStalled: boolean;
  connectionState: ConnectionState;
  browserState: BrowserState;
  busy: ControlAction | "task" | null;
  onControl: (action: ControlAction) => void;
  onReconnect: () => void;
  onRetry: (task: string) => void;
  // Set while the chat is hidden behind the live page on a small screen.
  onSeeChat?: () => void;
}

function describe({ run, isManualMode, isStalled, connectionState }: RunStrapProps): StrapView {
  if (connectionState === "disconnected") return { tone: "failed", icon: "warning", label: "Disconnected", detail: "Can't reach the agent server. Check that SurfAgent is running in your terminal." };
  if (connectionState === "reconnecting") return { tone: "idle", spin: true, label: "Reconnecting", detail: "The last view stays here until the connection is back." };
  if (connectionState !== "connected") return { tone: "idle", spin: true, label: "Connecting", detail: "Looking for the agent server." };
  if (isManualMode) return { tone: "you", icon: "hand", label: "You have control", detail: run?.takeoverReason ? plainStep(run.takeoverReason) : "Click, type and scroll on the page. Hand it back when you're done." };
  const count = run?.steps.length ?? 0;
  const steps = `${count} ${count === 1 ? "step" : "steps"}`;
  switch (run?.status) {
    case "running": return {
      tone: "agent", spin: true, label: "Working",
      detail: isStalled ? "Still working. This step is taking longer than usual." : currentStep(run),
    };
    case "paused": return { tone: "idle", icon: "pause", label: "Paused", detail: "Nothing happens until you resume." };
    case "waiting": return {
      tone: "needs", icon: run.pending?.kind === "login" ? "lock" : "warning", label: "Needs you",
      detail: run.pending?.kind === "login" ? `Sign in to ${hostOf(run.pending.origin)} to continue.` : "Decide on the next step.",
    };
    case "stopping": return { tone: "idle", spin: true, label: "Stopping", detail: "Finishing the current action first." };
    case "completed": return { tone: "done", icon: "check", label: "Done", detail: `Finished in ${steps}. The answer is in the chat.` };
    case "incomplete": return { tone: "idle", icon: "warning", label: "Not finished", detail: `Ended after ${steps}. The chat has what it found.` };
    case "stopped": return { tone: "idle", icon: "stop", label: "Stopped", detail: `Ended after ${steps}.` };
    case "failed": return { tone: "failed", icon: "close", label: "Failed", detail: "The reason is in the chat." };
    default: return { tone: "idle", label: "Ready", detail: "Describe a task to start." };
  }
}

// One place for what is happening, who has control, and how to change that.
export default function RunStrap(props: RunStrapProps) {
  const { run, isActive, isManualMode, connectionState, browserState, busy, onControl, onReconnect, onRetry, onSeeChat } = props;
  const view = describe(props);
  const isConnected = connectionState === "connected";
  const status = run && isActive ? run.status : null;

  const ended = run && !isActive && !isManualMode ? run.status : null;

  const last = useRef(view.tone);
  const [wipe, setWipe] = useState<{ tone: Tone; id: number } | null>(null);
  useEffect(() => {
    if (last.current === view.tone) return;
    const tone = last.current;
    last.current = view.tone;
    setWipe((previous) => ({ tone, id: (previous?.id ?? 0) + 1 }));
  }, [view.tone]);

  return (
    <section aria-label="Task status and controls" data-tone={view.tone} className="strap relative overflow-hidden border-y border-border-subtle">
      {wipe && <span key={wipe.id} aria-hidden="true" data-tone={wipe.tone} className="strap strap-wipe" onAnimationEnd={() => setWipe(null)} />}
      <div className="relative flex flex-wrap items-center gap-x-5 gap-y-2 min-h-strap px-4 py-3">
        <div className="flex-1 basis-64 min-w-0">
          <div className="flex items-center gap-2.5 min-w-0">
            {view.spin ? <Spinner /> : view.icon && <Icon name={view.icon} className="w-5 h-5" />}
            <p role="status" className="flex-shrink-0 text-lg font-bold font-wide">{view.label}</p>
            {run && isConnected && <p title={run.goal} className="min-w-0 pl-1.5 truncate text-sm font-semibold">{run.goal}</p>}
          </div>
          <p title={view.detail} className="mt-0.5 text-sm line-clamp-2 break-words">{view.detail}</p>
        </div>
        <div className="flex flex-wrap items-center gap-2 max-sm:w-full">
          {connectionState === "disconnected" ? <Button tone="strapSolid" onClick={onReconnect}>Reconnect</Button> : (
            <>
              {ended && onSeeChat && <Button tone="strapSolid" className="lg:hidden" onClick={onSeeChat}>{ended === "completed" ? "See answer" : "See details"}</Button>}
              {(ended === "failed" || ended === "incomplete") && <Button tone={onSeeChat ? "strap" : "strapSolid"} disabled={!isConnected} onClick={() => onRetry(run!.goal)}>Try again</Button>}
              {status === "running" && <Button tone="strap" busy={busy === "pause"} disabled={!isConnected} onClick={() => onControl("pause")}>Pause</Button>}
              {status === "paused" && <Button tone="strapSolid" busy={busy === "resume"} disabled={!isConnected} onClick={() => onControl("resume")}>Resume</Button>}
              {isManualMode
                ? <Button tone="strapSolid" busy={busy === "handback"} disabled={!isConnected} onClick={() => onControl("handback")}>{isActive ? "Hand back" : "Done"}</Button>
                : <Button tone="strap" busy={busy === "takeover"} disabled={!isConnected || browserState !== "ready" || status === "stopping"} onClick={() => onControl("takeover")}>Take control</Button>}
              {/* Set apart and always in the same place, so a second tap on the button before it can't stop the task. */}
              {status && <Button tone="strap" className="ml-auto sm:ml-6" busy={busy === "stop" || status === "stopping"} disabled={!isConnected} onClick={() => onControl("stop")}>{status === "stopping" ? "Stopping" : "Stop"}</Button>}
            </>
          )}
        </div>
      </div>
    </section>
  );
}
