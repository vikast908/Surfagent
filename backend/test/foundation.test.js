import assert from "node:assert/strict";
import { spawn, spawnSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import test from "node:test";
import { SessionAuth, allowedOrigins, loadInstall } from "../auth.js";
import { Agent } from "../agent.js";
import { resolveEngine, resolveProvider } from "../config.js";
import { bloodCommand } from "../blood.js";
import { BrowserManager } from "../browser.js";
import { MAX_TASK_LENGTH, agentActionError, parseCommand } from "../protocol.js";
import { ListStore } from "../store.js";
import { CredentialVault, normalizeOrigin } from "../vault.js";

const tempDir = () => fs.mkdtempSync(path.join(os.tmpdir(), "surfagent-test-"));
const request = (cookie) => ({ headers: { cookie } });

test("each provider only receives its own key", () => {
  assert.throws(() => resolveProvider({ LLM_PROVIDER: "deepseek", OPENAI_API_KEY: "openai-fixture" }), /DEEPSEEK_API_KEY/);
  assert.throws(
    () => resolveProvider({ LLM_PROVIDER: "openai", OPENAI_API_KEY: "k", LLM_BASE_URL: "https://api.deepseek.com" }),
    /points at deepseek/
  );
  assert.equal(resolveProvider({ LLM_PROVIDER: "deepseek", DEEPSEEK_API_KEY: "k" }).apiKey, "k");
});

test("pairing is single use, survives restart and revokes the earlier session", () => {
  const file = path.join(tempDir(), "install.json");
  const create = () => new SessionAuth({ install: loadInstall(file), origins: allowedOrigins({}), pairingCode: "code", file });
  const auth = create();
  assert.equal(auth.pair("wrong"), null);
  const first = auth.pair("code");
  assert.equal(auth.pair("code"), null);
  assert.equal(auth.sessionFor(request(first.cookie)).id, first.sessionId);
  assert.equal(auth.sessionFor(request(first.cookie.replace(first.sessionId, "other"))), null);

  const restarted = create();
  assert.equal(restarted.sessionFor(request(first.cookie)).id, first.sessionId);
  const second = restarted.pair("code");
  assert.equal(restarted.sessionFor(request(first.cookie)), null);
  assert.ok(restarted.sessionFor(request(second.cookie)));
  assert.equal(auth.originAllowed("https://evil.example"), false);
  // Windows has no such file modes.
  if (process.platform !== "win32") assert.equal(fs.statSync(file).mode & 0o777, 0o600);
});

test("vault matches the exact origin only", () => {
  const vault = new CredentialVault("secret", { file: path.join(tempDir(), "vault.enc") });
  vault.upsert({ origin: "example.com", fields: { username: "a", password: "b" } });
  assert.equal(vault.getForOrigin("https://www.example.com/login").length, 1);
  for (const url of ["https://example.com.evil.test", "https://notexample.com", "https://a.example.com", "https://example.com:8443", "http://example.com"]) {
    assert.equal(vault.getForOrigin(url).length, 0, url);
  }
  assert.equal(normalizeOrigin("com"), null);
});

test("vault edits are one entry and a failed write changes nothing", () => {
  const dir = tempDir();
  const file = path.join(dir, "vault.enc");
  const vault = new CredentialVault("secret", { file });
  const id = vault.upsert({ origin: "example.com", fields: { username: "a", password: "b" } });
  vault.upsert({ id, origin: "example.com", fields: { username: "a", password: "c" } });
  assert.equal(new CredentialVault("secret", { file }).getById(id).fields.password, "c");
  const before = fs.readFileSync(file);
  vault.file = path.join(file, "not-a-directory");
  assert.throws(() => vault.delete(id));
  assert.equal(vault.list().length, 1);
  assert.deepEqual(fs.readFileSync(file), before);
});

test("an unreadable vault stays locked and byte-identical until reset", () => {
  const file = path.join(tempDir(), "vault.enc");
  fs.writeFileSync(file, "damaged");
  const vault = new CredentialVault("secret", { file });
  assert.throws(() => vault.upsert({ origin: "example.com", fields: { password: "x" } }), /locked/);
  assert.equal(fs.readFileSync(file, "utf-8"), "damaged");
  vault.reset();
  assert.ok(vault.upsert({ origin: "example.com", fields: { password: "x" } }));
  assert.equal(fs.readdirSync(path.dirname(file)).filter((f) => f.includes("unreadable")).length, 1);
});

test("a vault written under a published secret moves to the install secret", () => {
  const file = path.join(tempDir(), "vault.enc");
  new CredentialVault(undefined, { file, installSecret: "surfagent-default-key-change-me" })
    .upsert({ origin: "example.com", fields: { password: "x" } });
  const migrated = new CredentialVault("your-vault-secret", { file, installSecret: "fresh" });
  assert.equal(migrated.list().length, 1);
  assert.equal(new CredentialVault("fresh", { file }).locked, false);
});

test("older entries are kept, and a loose domain matches no site", () => {
  const file = path.join(tempDir(), "vault.enc");
  const vault = new CredentialVault("secret", { file });
  vault._commit([
    { id: "1", domain: "example.com", label: "example.com", fields: { type: "credentials", "Email address": "a", Password: "b", _save: true } },
    { id: "2", domain: "linkedin", label: "linkedin", fields: { username: "a", password: "b" } },
  ]);
  const migrated = new CredentialVault("secret", { file });
  assert.deepEqual(migrated.getForOrigin("https://example.com")[0].fields, { username: "a", password: "b" });
  assert.equal(migrated.list().length, 2);
  assert.equal(migrated.getForOrigin("https://linkedin.com").length, 0);
});

test("corrupt lists report failure and are never overwritten", () => {
  const file = path.join(tempDir(), "runs.json");
  const store = new ListStore(file, (r) => typeof r.id === "string", 30);
  assert.deepEqual(store.read(), { status: "ready", items: [] });
  store.update(() => Array.from({ length: 31 }, (_, i) => ({ id: String(i) })));
  assert.equal(store.read().items.length, 30);
  fs.writeFileSync(file, "{broken");
  assert.equal(store.read().status, "failed");
  assert.throws(() => store.update((items) => items));
  assert.equal(fs.readFileSync(file, "utf-8"), "{broken");
  store.reset();
  assert.equal(store.read().status, "ready");
});

test("commands are validated before they reach a handler", () => {
  const parse = (value) => parseCommand(JSON.stringify(value));
  assert.equal(parse({ type: "task", instruction: "x".repeat(MAX_TASK_LENGTH) }).type, "task");
  for (const invalid of [
    null,
    { type: "constructor" },
    { type: "task", instruction: "  " },
    { type: "task", instruction: "x".repeat(MAX_TASK_LENGTH + 1) },
    { type: "vault_save", origin: "a.com", fields: null },
    { type: "browser_action", action: "click", x: "1", y: 2 },
    { type: "browser_action", action: "evaluate" },
    { type: "action_decision", decision: "approve" },
  ]) assert.throws(() => parse(invalid));
});

test("planner actions are checked by type and parameters", () => {
  const known = new Set(["click", "extract_data"]);
  assert.equal(agentActionError({ type: "click", params: { selector: "#a" } }, known), null);
  assert.ok(agentActionError({ type: "click", params: {} }, known));
  assert.ok(agentActionError({ type: "toString" }, known));
  assert.ok(agentActionError({ type: "extract_data" }, known));
});

test("Chromium is the default engine, and each engine keeps its own sign-ins", () => {
  assert.equal(resolveEngine({}), "chromium");
  assert.equal(resolveEngine({ BROWSER_ENGINE: "Blood" }), "blood");
  assert.throws(() => resolveEngine({ BROWSER_ENGINE: "firefox" }), /Unknown BROWSER_ENGINE/);
  assert.notEqual(new BrowserManager({ engine: "blood" }).sessionFile, new BrowserManager({ engine: "chromium" }).sessionFile);
  assert.equal(bloodCommand([], { platform: "win32" })[0], "wsl.exe");
  assert.equal(bloodCommand([], { platform: "linux" })[0], "sh");
});

test("a browser that stops at once is noticed, and closing our side ends one that runs", { skip: process.platform === "win32" && spawnSync("sh", ["-c", "true"]).error !== undefined }, async () => {
  const script = bloodCommand([], { platform: "linux" })[1][1];
  const closed = async (args, act = () => {}) => {
    const child = spawn("sh", ["-c", script, ...args], { stdio: ["pipe", "pipe", "pipe"] });
    const start = Date.now();
    const done = new Promise((resolve) => child.once("close", () => resolve(Date.now() - start)));
    act(child);
    return Promise.race([done, new Promise((resolve) => setTimeout(resolve, 8000, Infinity).unref())]);
  };
  assert.ok(await closed(["no-such-program"]) < 5000);
  assert.ok(await closed(["sleep", "30"], (child) => setTimeout(() => child.stdin.end(), 300)) < 5000);
});

test("Claude is asked for the tool without forcing it, and a plan written as text still counts", async () => {
  const agent = new Agent({ provider: "anthropic", apiKey: "fixture", vision: false });
  const plan = { plan: "Open it", actions: [{ type: "goto", params: { url: "https://a.example" } }] };
  let sent, reply;
  agent.client = { messages: { create: async (body) => { sent = body; return reply; } } };
  const ask = (content, stop_reason = "tool_use") => { reply = { content, stop_reason }; return agent._callAnthropic(); };
  assert.deepEqual(JSON.parse(await ask([{ type: "thinking", thinking: "" }, { type: "tool_use", input: plan }])), plan);
  assert.deepEqual(sent.tool_choice, { type: "auto" });
  for (const field of ["thinking", "temperature", "top_p", "top_k"]) assert.ok(!(field in sent));
  assert.deepEqual(JSON.parse(await ask([{ type: "text", text: JSON.stringify(plan) }], "end_turn")), plan);
  assert.deepEqual(JSON.parse(await ask([{ type: "text", text: "Sure!" }], "end_turn")).actions, []);
  await assert.rejects(ask([], "refusal"), /declined/);
});
