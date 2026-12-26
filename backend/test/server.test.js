import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { after, before, test } from "node:test";
import { WebSocket } from "ws";
import { SessionAuth, allowedOrigins, loadInstall } from "../auth.js";
import { Logger } from "../logger.js";
import { createServer } from "../server.js";
import { ListStore } from "../store.js";
import { CredentialVault } from "../vault.js";

const ORIGIN = "http://localhost:3000";
let app, base, auth, dir, frameSink;

const browser = {
  generation: 1, revision: 0, streams: 0,
  startStreaming(onFrame) { this.streams++; frameSink = onFrame; },
  stopStreaming() {}, close: async () => {}, settled: async () => {}, manual: async () => {},
  redact: (text) => text, restart: async () => {},
};
const createAgent = () => ({
  run: () => new Promise((resolve) => { createAgent.finish = () => resolve({ outcome: "stopped", summary: null }); }),
  stop: () => createAgent.finish(), pause() {}, resume() {}, provideDecision: () => true,
});

before(async () => {
  dir = fs.mkdtempSync(path.join(os.tmpdir(), "surfagent-server-"));
  const file = path.join(dir, "install.json");
  auth = new SessionAuth({ install: loadInstall(file), origins: allowedOrigins({}), pairingCode: "code", file });
  const list = (name) => new ListStore(path.join(dir, name), () => true, 30);
  app = createServer({
    browser, createAgent, auth,
    vault: new CredentialVault("secret", { file: path.join(dir, "vault.enc") }),
    logger: new Logger({ dir: path.join(dir, "logs") }),
    macros: list("macros.json"), runs: list("runs.json"),
  });
  await new Promise((resolve) => app.server.listen(0, "127.0.0.1", resolve));
  base = `http://127.0.0.1:${app.server.address().port}`;
});
after(() => app.close());

const pair = (code, origin = ORIGIN) =>
  fetch(`${base}/session`, { method: "POST", headers: { Origin: origin }, body: JSON.stringify({ code }) });

function connect(cookie, origin = ORIGIN) {
  const ws = new WebSocket(base.replace("http", "ws"), { headers: { Cookie: cookie || "", Origin: origin } });
  const messages = [];
  ws.on("message", (raw) => messages.push(JSON.parse(raw)));
  const closed = new Promise((resolve) => ws.on("close", resolve));
  const next = async (match) => {
    for (let i = 0; i < 400; i++) {
      const index = messages.findIndex(match);
      if (index >= 0) return messages.splice(index, 1)[0];
      await new Promise((resolve) => setTimeout(resolve, 5));
    }
    assert.fail("message did not arrive");
  };
  const call = (type, payload = {}) => {
    const requestId = crypto.randomUUID();
    ws.send(JSON.stringify({ type, requestId, ...payload }));
    return next((m) => m.requestId === requestId);
  };
  return { ws, next, call, closed };
}

test("only a paired page on an allowed origin can connect", async () => {
  assert.equal((await pair("code", "https://evil.example")).status, 403);
  assert.equal((await pair("wrong")).status, 401);
  assert.equal(await connect().closed, 4001);

  const cookie = (await pair("code")).headers.get("set-cookie").split(";")[0];
  assert.equal(await connect(cookie, "https://evil.example").closed, 4001);
  const client = connect(cookie);
  assert.equal((await client.next((m) => m.type === "snapshot")).run, null);

  const second = await pair(auth.code);
  assert.equal(second.status, 204);
  assert.equal(await client.closed, 4001);
  assert.equal(await connect(cookie).closed, 4001);
});

test("commands are acknowledged or rejected, and clients share one stream", async () => {
  const cookie = (await pair(auth.code)).headers.get("set-cookie").split(";")[0];
  const before = browser.streams;
  const a = connect(cookie);
  await a.next((m) => m.type === "snapshot");
  const b = connect(cookie);
  await b.next((m) => m.type === "snapshot");
  assert.equal(browser.streams, before + 1);
  frameSink({ image: "x", generation: 1 });
  await Promise.all([a, b].map((c) => c.next((m) => m.type === "screenshot")));

  assert.match((await a.call("task", { instruction: "x".repeat(2001) })).message, /2000/);
  const started = await a.call("task", { instruction: "go" });
  assert.equal(started.type, "ack");
  assert.equal((await b.call("task", { instruction: "again" })).type, "rejected");
  assert.equal((await b.call("control", { action: "pause", runId: "stale" })).type, "rejected");
  a.ws.close();

  const c = connect(cookie);
  assert.equal((await c.next((m) => m.type === "snapshot")).run.id, started.runId);
  assert.equal((await c.call("control", { action: "stop" })).type, "ack");
  assert.equal((await b.next((m) => m.type === "run_status" && m.status === "stopped")).runId, started.runId);
});

test("storage problems are reported and a failed save is rejected", async () => {
  const cookie = (await pair(auth.code)).headers.get("set-cookie").split(";")[0];
  const client = connect(cookie);
  client.ws.on("open", () => {});
  await client.next((m) => m.type === "snapshot");
  await client.call("macros_list");
  assert.deepEqual((await client.next((m) => m.type === "macros_list")).macros, []);
  fs.writeFileSync(path.join(dir, "macros.json"), "{broken");
  assert.equal((await client.call("macro_save", { title: "a", prompt: "b" })).type, "rejected");
  await client.call("macros_list");
  assert.equal((await client.next((m) => m.type === "macros_list")).status, "failed");
  await client.call("macros_reset");
  assert.equal((await client.call("macro_save", { title: "a", prompt: "b" })).type, "ack");
});

test("logs keep the kind of manual input but not its content", () => {
  const logger = new Logger({ dir: path.join(dir, "logs"), redact: (text) => text.replaceAll("hunter22", "[hidden]") });
  logger.startSession("type hunter22");
  logger.logBrowserAction("type", { text: "manual-secret" });
  logger.logLLMResponse({ plan: "fill it", actions: [{ type: "type", params: { text: "planned-secret" } }] });
  logger.logPageState("https://a.example/x?token=abc", "Title", "F", 4);
  logger.logAction("click", "Click");
  logger.endSession("completed", "ok");
  const text = fs.readdirSync(path.join(dir, "logs")).map((f) => fs.readFileSync(path.join(dir, "logs", f), "utf-8")).join();
  for (const secret of ["manual-secret", "planned-secret", "token=abc"]) assert.equal(text.includes(secret), false, secret);
  assert.match(text, /"elementCount": 4/);
  assert.match(text, /"totalActions": 1/);
});
