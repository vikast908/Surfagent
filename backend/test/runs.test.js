import assert from "node:assert/strict";
import test from "node:test";
import { Agent } from "../agent.js";
import { RunController } from "../runs.js";

const tick = () => new Promise((resolve) => setImmediate(resolve));
const page = (extra = {}) => JSON.stringify({ t: "Page", u: "https://shop.example/", pt: "?", h: [], el: [], txt: "", ...extra });
const FORM = {
  id: "form-1",
  origin: "https://shop.example",
  url: "https://shop.example/login",
  fields: [
    { id: "f0", kind: "username", label: "Email", required: true },
    { id: "f1", kind: "password", label: "Password", required: true },
  ],
};

function fakeBrowser(overrides = {}) {
  return {
    revision: 0,
    generation: 1,
    executed: [],
    getUrl: () => "https://shop.example/",
    detectBlockers: async () => null,
    detectLoginForm: async () => null,
    captureState: async () => ({ url: "https://shop.example/", title: "Page" }),
    getPageContent: async () => page(),
    captureForModel: async () => null,
    inspect: async () => null,
    async execute(action) { this.executed.push(action); return "ok"; },
    async manual() { this.revision++; },
    fillLogin: async () => {},
    settled: async () => {},
    redact: (text) => text,
    restart: async () => {},
    ...overrides,
  };
}

const fakeLogger = () => new Proxy({ actions: 0 }, {
  get: (target, key) => (key === "actions" ? target.actions : () => { if (key === "logAction") target.actions++; }),
});

function scriptedAgent(plans, prompts = []) {
  const agent = new Agent({ provider: "openai", apiKey: "fixture", vision: false });
  agent._callOpenAI = async () => {
    prompts.push(agent.conversationHistory.map((m) => m.content).join("\n"));
    const next = plans.length > 1 ? plans.shift() : plans[0];
    return JSON.stringify(typeof next === "function" ? await next(agent) : next);
  };
  return agent;
}

function harness({ plans, agents, browser = fakeBrowser(), credentials = [], prompts }) {
  const events = [];
  const logger = fakeLogger();
  const saved = [];
  const vault = {
    locked: false,
    list: () => credentials,
    getById: (id) => credentials.find((c) => c.id === id) || null,
    getForOrigin: () => credentials,
    upsert: (entry) => { saved.push(entry); return "saved"; },
  };
  let history = [];
  const controller = new RunController({
    browser, vault, logger,
    runs: { update: (change) => (history = change(history)) },
    createAgent: () => (agents ? agents.shift() : scriptedAgent(plans, prompts)),
    emit: (type, data) => events.push({ type, ...data }),
  });
  return { controller, browser, events, logger, saved, get history() { return history; } };
}

const until = async (check) => {
  for (let i = 0; i < 500; i++) {
    if (check()) return;
    await new Promise((resolve) => setTimeout(resolve, 5));
  }
  assert.fail("condition was not reached");
};
const done = { plan: "finish", actions: [{ type: "done", params: { summary: "All set" } }] };
const click = { plan: "act", actions: [{ type: "click", params: { selector: "#x" } }, { type: "press", params: { key: "Tab" } }] };
const never = () => new Promise(() => {});

test("empty plans end as incomplete after three model calls", async () => {
  const prompts = [];
  const h = harness({ plans: [{ plan: "hm", actions: [] }], prompts });
  await h.controller.start({ instruction: "task" });
  await h.controller.run.finished;
  assert.equal(h.controller.run.status, "incomplete");
  assert.equal(prompts.length, 3);
  assert.equal(h.history[0].outcome, "incomplete");
});

test("a task the model declines stops at once and says so", async () => {
  const agent = new Agent({ provider: "anthropic", apiKey: "fixture", vision: false });
  let calls = 0;
  agent.client = { messages: { create: async () => { calls++; return { stop_reason: "refusal", content: [] }; } } };
  const h = harness({ agents: [agent] });
  await h.controller.start({ instruction: "task" });
  await h.controller.run.finished;
  assert.equal(h.controller.run.status, "failed");
  assert.equal(calls, 1);
  assert.match(JSON.stringify(h.events), /The model declined this task/);
});

test("done completes, and an unfinished done is reported as incomplete", async () => {
  for (const [params, expected] of [[{ summary: "ok" }, "completed"], [{ outcome: "incomplete" }, "incomplete"]]) {
    const h = harness({ plans: [{ plan: "", actions: [{ type: "done", params }] }] });
    await h.controller.start({ instruction: "task" });
    await h.controller.run.finished;
    assert.equal(h.controller.run.status, expected);
  }
});

test("the goal is in the prompt on every step, including after compaction", async () => {
  const prompts = [];
  let i = 0;
  const browser = fakeBrowser({ getPageContent: async () => page({ txt: `${i++} ` + "lorem ipsum dolor ".repeat(6000) }) });
  const agent = scriptedAgent([click], prompts);
  agent._contextBudget.maxTotal = 30000;
  const h = harness({ agents: [agent], browser });
  await h.controller.start({ instruction: "UNIQUE-GOAL-MARKER" });
  await h.controller.run.finished;
  assert.equal(prompts.length, 30);
  assert.equal(h.controller.run.status, "incomplete");
  assert.ok(prompts.every((prompt) => prompt.slice(prompt.lastIndexOf("Task:")).includes("UNIQUE-GOAL-MARKER")));
  assert.equal(h.logger.actions, h.browser.executed.length);
});

test("replacing a task waits for the first one to let go of the browser", async () => {
  let release;
  const browser = fakeBrowser({
    async execute() { await new Promise((resolve) => { release = resolve; }); return "late"; },
  });
  const h = harness({ agents: [scriptedAgent([click]), scriptedAgent([never])], browser });
  await h.controller.start({ instruction: "first" });
  await until(() => release);
  const first = h.controller.run;
  await assert.rejects(h.controller.start({ instruction: "second" }), /already running/);
  const replacing = h.controller.start({ instruction: "second", replace: true });
  await assert.rejects(h.controller.start({ instruction: "third", replace: true }), /already starting/);
  await tick();
  assert.equal(h.controller.run, first);
  assert.equal(first.status, "stopping");
  release();
  await replacing;
  const second = h.controller.run;
  const mark = h.events.length;
  first.agent._ui.message("stale");
  await tick();
  assert.equal(second.instruction, "second");
  assert.equal(second.status, "running");
  assert.equal(h.events.slice(mark).some((e) => e.runId === first.id), false);
  assert.equal(first.status, "stopped");
});

test("a sensitive selector click waits, and approval is bound to one request", async () => {
  const target = { kind: "click", url: "https://shop.example/", label: "Delete account", hook: "", submits: false, method: "" };
  const h = harness({ plans: [click, done], browser: fakeBrowser({ inspect: async () => target }) });
  await h.controller.start({ instruction: "task" });
  await until(() => h.controller.run.pending);
  const { pending, id: runId } = h.controller.run;
  assert.equal(h.browser.executed.length, 0);
  assert.match(pending.description, /Delete account/);
  assert.throws(() => h.controller.decide({ runId, actionId: "stale", decision: "approve" }));
  assert.throws(() => h.controller.decide({ runId: "other", actionId: pending.actionId, decision: "approve" }));
  h.controller.decide({ runId, actionId: pending.actionId, decision: "approve" });
  assert.throws(() => h.controller.decide({ runId, actionId: pending.actionId, decision: "approve" }));
  await until(() => h.browser.executed.length === 1);
  await h.controller.stop();
});

test("skipping a sensitive action drops the rest of its batch", async () => {
  const target = { kind: "click", url: "https://shop.example/", label: "Pay now", hook: "", submits: false, method: "" };
  const h = harness({ plans: [click, done], browser: fakeBrowser({ inspect: async (a) => (a.type === "click" ? target : null) }) });
  await h.controller.start({ instruction: "task" });
  await until(() => h.controller.run.pending);
  h.controller.decide({ runId: h.controller.run.id, actionId: h.controller.run.pending.actionId, decision: "skip" });
  await h.controller.run.finished;
  assert.deepEqual(h.browser.executed, []);
});

test("nothing runs if the target changes after approval", async () => {
  let label = "Pay $5";
  const inspect = async () => ({ kind: "click", url: "https://shop.example/", label, hook: "", submits: false, method: "" });
  const h = harness({ plans: [click, done], browser: fakeBrowser({ inspect }) });
  await h.controller.start({ instruction: "task" });
  await until(() => h.controller.run.pending);
  label = "Pay $500";
  h.controller.decide({ runId: h.controller.run.id, actionId: h.controller.run.pending.actionId, decision: "approve" });
  await h.controller.run.finished;
  assert.deepEqual(h.browser.executed, []);
});

test("manual input needs control, and a plan made before takeover is discarded", async () => {
  let answer;
  const agent = scriptedAgent([() => new Promise((resolve) => { answer = resolve; }), done]);
  const h = harness({ agents: [agent] });
  await h.controller.start({ instruction: "task" });
  await until(() => answer);
  const input = { action: "click", x: 1, y: 1 };
  await assert.rejects(h.controller.manual(input), /Take control/);
  await h.controller.takeOver();
  await h.controller.manual(input);
  answer(click);
  h.controller.handBack();
  await h.controller.run.finished;
  assert.deepEqual(h.browser.executed, []);
  assert.equal(h.controller.run.status, "completed");
});

test("a failed blocker check is never treated as a clear page", async () => {
  const prompts = [];
  const browser = fakeBrowser({ detectBlockers: async () => ({ type: "check_failed", signal: "boom" }) });
  const h = harness({ plans: [done], prompts, browser });
  await h.controller.start({ instruction: "task" });
  await until(() => h.controller.run.status === "takeover");
  assert.equal(prompts.length, 0);
  await h.controller.stop();
  assert.equal(h.controller.run.status, "stopped");
});

test("a reconnecting client receives the pending sign-in and missed events", async () => {
  let signedIn = false;
  const browser = fakeBrowser({
    detectLoginForm: async () => (signedIn ? null : FORM),
    fillLogin: async () => { signedIn = true; },
  });
  const h = harness({ plans: [done], browser });
  await h.controller.start({ instruction: "task" });
  await until(() => h.controller.run.pending);
  const snapshot = JSON.parse(JSON.stringify(h.controller.snapshot()));
  assert.equal(snapshot.pending.loginId, "form-1");
  assert.ok(snapshot.events.length > 0);
  const { id: runId } = h.controller.run;
  await assert.rejects(h.controller.submitLogin({ runId, loginId: "form-1", fields: [{ id: "f0", value: "a" }], save: true }), /Password/);
  assert.throws(() => h.controller.resume(), /open request/);
  await h.controller.submitLogin({ runId, loginId: "form-1", fields: [{ id: "f0", value: "a" }, { id: "f1", value: "hunter22" }], save: true });
  await h.controller.run.finished;
  assert.deepEqual(h.saved[0].fields, { username: "a", password: "hunter22" });
  assert.equal(JSON.stringify([h.events, h.history]).includes("hunter22"), false);
});

test("a failed fill keeps the sign-in request open", async () => {
  const browser = fakeBrowser({ detectLoginForm: async () => FORM, fillLogin: async () => { throw new Error("detached"); } });
  const h = harness({ plans: [done], browser });
  await h.controller.start({ instruction: "task" });
  await until(() => h.controller.run.pending);
  await assert.rejects(h.controller.submitLogin({
    runId: h.controller.run.id, loginId: "form-1", save: false,
    fields: [{ id: "f0", value: "a" }, { id: "f1", value: "b" }],
  }));
  assert.match(h.controller.run.pending.error, /detached/);
  await h.controller.stop();
});

test("one saved login is used automatically, several need a choice", async () => {
  const credential = (id) => ({ id, label: id, origin: FORM.origin, fields: { username: id, password: "p" } });
  for (const [credentials, expected] of [[[credential("a")], 1], [[credential("a"), credential("b")], 0]]) {
    let signedIn = false;
    let fills = 0;
    const browser = fakeBrowser({
      detectLoginForm: async () => (signedIn ? null : FORM),
      fillLogin: async () => { fills++; signedIn = true; },
    });
    const h = harness({ plans: [done], browser, credentials });
    await h.controller.start({ instruction: "task" });
    if (expected) await h.controller.run.finished;
    else await until(() => h.controller.run.pending?.choices.length === 2);
    assert.equal(fills, expected);
    await h.controller.stop();
  }
});

test("stop during a model request settles without waiting for it", async () => {
  const agent = scriptedAgent([(a) => new Promise((_, reject) => a._abort.signal.addEventListener("abort", () => reject(new Error("aborted"))))]);
  const h = harness({ agents: [agent] });
  await h.controller.start({ instruction: "task" });
  await tick();
  await h.controller.stop();
  assert.equal(h.controller.run.status, "stopped");
  assert.equal(h.events.filter((e) => e.type === "run_status").at(-1).status, "stopped");
});
