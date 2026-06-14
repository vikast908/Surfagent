"use client";

// Thin, pluggable telemetry layer. The product instruments "telemetry-worthy
// interaction moments" (per docs/UX_SPEC.md) by calling track(); where those
// events go is a deployment concern. Default sink is a dev console; production
// can register a real sink (PostHog, Segment, etc.) via setTelemetrySink.
//
// Hard rule: analytics must NEVER break the UX. Every call is wrapped in try/catch.

export type TelemetryProps = Record<string, unknown>;
type Sink = (event: string, props?: TelemetryProps) => void;

let sink: Sink | null = null;

export function setTelemetrySink(fn: Sink | null) {
  sink = fn;
}

export function track(event: string, props?: TelemetryProps) {
  try {
    sink?.(event, props);
  } catch {
    /* analytics must never throw into the UI */
  }
  if (process.env.NODE_ENV !== "production") {
    // eslint-disable-next-line no-console
    console.debug(`[telemetry] ${event}`, props ?? {});
  }
}

// Canonical event names — keep call sites consistent and greppable.
export const T = {
  taskSubmit: "task_submit",
  taskReplaceConfirm: "task_replace_confirm",
  taskComplete: "task_complete",
  taskError: "task_error",
  taskStall: "task_stall", // no agent activity past the latency threshold
  pause: "control_pause",
  resume: "control_resume",
  stop: "control_stop",
  takeover: "control_takeover",
  handback: "control_handback",
  restartBrowser: "control_restart_browser",
  manualClick: "manual_click",
  navigate: "browser_navigate",
  switchTab: "browser_switch_tab",
  macroRun: "macro_run",
  clearChat: "chat_clear",
  clearChatUndo: "chat_clear_undo",
  exportLog: "session_export",
  reconnect: "connection_reconnect_manual",
  connectionLost: "connection_lost",
  connectionRestored: "connection_restored",
  offline: "network_offline",
  online: "network_online",
  commandPaletteOpen: "command_palette_open",
  commandRun: "command_run",
  credentialSubmit: "credential_submit",
  selfCorrection: "agent_self_correction",
  confirmActionShown: "confirm_action_shown",
  actionDecision: "confirm_action_decision",
  rerun: "run_rerun",
} as const;
