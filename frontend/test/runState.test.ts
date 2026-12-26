import assert from "node:assert/strict";
import test from "node:test";
import { agentReducer, initialState, parseSaved } from "../src/lib/runState";
import type { AgentAction, AgentState } from "../src/lib/runState";
import type { RunEvent, Snapshot } from "../src/lib/protocol";

const event = (seq: number, body: object) => ({ runId: "r1", seq, at: seq, ...body }) as RunEvent;
const events = [
  event(1, { kind: "task", content: "goal" }),
  event(2, { kind: "action", id: "a", action: "click", status: "running", detail: "Click" }),
  event(3, { kind: "action", id: "b", action: "click", status: "running", detail: "Click" }),
  event(4, { kind: "action", id: "a", action: "click", status: "done", detail: "Clicked" }),
];
const snapshot = (extra: Partial<Snapshot> = {}): AgentAction => ({
  type: "snapshot", epoch: "e1", seq: 4, browser: { state: "ready", generation: 1 },
  run: { id: "r1", goal: "goal", status: "running" }, pending: null, events, ...extra,
});
const reduce = (...actions: AgentAction[]) => actions.reduce(agentReducer, initialState as AgentState);
const live = (body: object, seq: number): AgentAction => ({ type: "run_event", ...event(seq, body) });

test("results attach to their own step when two steps look the same", () => {
  assert.deepEqual(reduce(snapshot()).run!.steps.map((s) => s.status), ["done", "running"]);
});

test("a second snapshot doesn't repeat messages, and a new server starts over", () => {
  assert.equal(reduce(snapshot(), snapshot()).messages.length, 1);
  assert.equal(reduce(snapshot(), snapshot({ epoch: "e2" })).messages.length, 2);
});

test("clearing keeps the run and its open request, and undo keeps newer messages", () => {
  const pending = { kind: "confirm", runId: "r1", actionId: "x", description: "", origin: "", risk: "", confidence: "" } as const;
  const cleared = reduce(snapshot({ pending }), { type: "clear" }, live({ kind: "message", content: "new" }, 5));
  assert.equal(cleared.run!.pending, pending);
  const restored = agentReducer(cleared, { type: "undo_clear" });
  assert.deepEqual(restored.messages.map((m) => m.content), ["goal", "new"]);
});

test("a finished run is announced once and leaves no step running", () => {
  const end = { type: "run_status", runId: "r1", goal: "goal", status: "incomplete", pending: null } as const;
  const state = reduce(snapshot(), end, end);
  assert.deepEqual(state.messages.map((m) => m.content), ["goal", "Task not finished."]);
  assert.ok(state.run!.steps.every((s) => s.status !== "running"));
});

test("unreadable saved chats are ignored", () => {
  for (const raw of [null, "", "{", "[]", '{"messages":5}']) assert.equal(parseSaved(raw), null);
});

test("an approved name isn't used for a later takeover", () => {
  const pending = { kind: "confirm" as const, runId: "r1", actionId: "a1", description: 'Click "#go" — "Buy now"', origin: "x", risk: "", confidence: "high" };
  const event = (seq: number, body: object) => ({ type: "run_event", runId: "r1", seq, at: seq, ...body }) as AgentAction;
  let state = agentReducer(initialState, event(1, { kind: "task", content: "buy" }));
  state = agentReducer(state, { type: "run_status", runId: "r1", goal: "buy", status: "waiting", pending });
  assert.match(agentReducer(state, event(2, { kind: "takeover", reason: 'You took over: Click "#go"' })).run!.takeoverReason, /Buy now/);
  state = agentReducer(state, event(2, { kind: "action", id: "a2", action: "click", status: "running", detail: 'Click "#next"' }));
  assert.match(agentReducer(state, event(3, { kind: "takeover", reason: 'Stuck on "#go"' })).run!.takeoverReason, /#go/);
});
