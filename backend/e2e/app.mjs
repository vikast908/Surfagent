// Full-stack checks: the built web app, the real server and a real browser. Only the
// model is scripted, and the site under automation is a local fixture.
import assert from "node:assert/strict";
import { execFileSync, spawn } from "node:child_process";
import fs from "node:fs";
import http from "node:http";
import os from "node:os";
import path from "node:path";
import { after, before, beforeEach, test } from "node:test";
import { fileURLToPath } from "node:url";
import { chromium } from "playwright";
import { Agent } from "../agent.js";
import { SessionAuth, allowedOrigins, loadInstall } from "../auth.js";
import { BrowserManager } from "../browser.js";
import { Logger } from "../logger.js";
import { createServer } from "../server.js";
import { ListStore } from "../store.js";
import { CredentialVault } from "../vault.js";

process.env.BLOOD_PRIVATE_NETWORKS = "on"; // the test site is on this computer
const WS_PORT = 18080;
const UI_PORT = 13000;
const UI = `http://localhost:${UI_PORT}`;
const frontend = fileURLToPath(new URL("../../frontend/", import.meta.url));
const dir = fs.mkdtempSync(path.join(os.tmpdir(), "surfagent-e2e-"));

const SITE = {
  "/shop": '<title>Shop</title><button id="buy" onclick="document.title=\'BOUGHT\'">Buy now</button><input id="note" aria-label="Note" style="display:block;margin:200px 100px;width:300px;height:40px">',
  "/login": '<title>Sign in</title><form action="/account"><label>Email <input name="email" type="email" required></label><label>Password <input name="pw" type="password" required></label><button>Sign in</button></form>',
};
let site, siteUrl, web, app, auth, browser, chrome, page, plan;

const act = (type, params = {}) => ({ plan: `${type} step`, confidence: "high", actions: [{ type, params }] });
const finish = act("done", { summary: "Everything is finished" });
const hang = (agent) => new Promise((_, reject) => agent._abort.signal.addEventListener("abort", () => reject(new Error("aborted"))));

function createAgent() {
  const agent = new Agent({ provider: "openai", apiKey: "fixture", vision: false });
  agent._callOpenAI = async () => {
    const next = plan.length > 1 ? plan.shift() : plan[0];
    return JSON.stringify(typeof next === "function" ? await next(agent) : next);
  };
  return agent;
}

before(async () => {
  site = http.createServer((req, res) => {
    res.setHeader("Content-Type", "text/html");
    res.end(SITE[req.url.split("?")[0]] || "<title>Account</title><h1>Welcome</h1>");
  });
  await new Promise((resolve) => site.listen(0, "127.0.0.1", resolve));
  siteUrl = `http://localhost:${site.address().port}`;

  const file = path.join(dir, "install.json");
  auth = new SessionAuth({ install: loadInstall(file), origins: allowedOrigins({ FRONTEND_PORT: String(UI_PORT) }), file });
  browser = new BrowserManager({ sessionFile: path.join(dir, "session.json") });
  app = createServer({
    browser, auth, createAgent,
    vault: new CredentialVault("secret", { file: path.join(dir, "vault.enc") }),
    logger: new Logger({ dir: path.join(dir, "logs"), redact: (text) => browser.redact(text) }),
    macros: new ListStore(path.join(dir, "macros.json"), () => true, 100),
    runs: new ListStore(path.join(dir, "runs.json"), () => true, 30),
  });
  await browser.launch();
  await new Promise((resolve) => app.server.listen(WS_PORT, "127.0.0.1", resolve));

  const next = "node_modules/next/dist/bin/next";
  execFileSync(process.execPath, [next, "build"], { cwd: frontend, stdio: "pipe", env: { ...process.env, NEXT_PUBLIC_WS_PORT: String(WS_PORT) } });
  web = spawn(process.execPath, [next, "start", "-p", String(UI_PORT)], { cwd: frontend, stdio: "ignore" });
  for (let i = 0; i < 100 && !(await fetch(UI).then((res) => res.ok, () => false)); i++) await new Promise((resolve) => setTimeout(resolve, 200));
  chrome = await chromium.launch();
});
after(async () => {
  await chrome?.close();
  web?.kill();
  await app?.close();
  site?.close();
});
beforeEach(async () => {
  await page?.context().close();
  await app.controller.stop();
  await open();
});

async function open(options = {}) {
  const context = await chrome.newContext({ viewport: { width: 1280, height: 800 }, ...options });
  page = await context.newPage();
  page.setDefaultTimeout(8000);
  await page.goto(`${UI}/#pair=${auth.code}`);
  await connected();
}
const connected = () => page.getByPlaceholder("Describe a task").waitFor();
async function finished(task) {
  for (let i = 0; i < 200; i++) {
    const run = app.controller.run;
    if (run?.instruction === task && run.settled) return run;
    await new Promise((resolve) => setTimeout(resolve, 50));
  }
  assert.fail(`"${task}" didn't finish`);
}
const send = async (task) => {
  await page.getByLabel("Task", { exact: true }).fill(task);
  await page.keyboard.press("Enter");
};
const button = (name) => page.getByRole("button", { name, exact: true });

test("pairing: the code leaves the address bar, and an unpaired browser is asked for one", async () => {
  assert.equal(new URL(page.url()).hash, "");
  await page.reload();
  await connected();
  const other = await (await chrome.newContext()).newPage();
  await other.goto(UI);
  await other.getByRole("heading", { name: "Connect this browser" }).waitFor();
  await other.getByLabel("Link or code").fill("wrong");
  await other.keyboard.press("Enter");
  await other.getByText("isn't valid any more").waitFor();
  await other.context().close();
});

test("pairing links: a bad one says why, and one pasted into the open tab connects", async () => {
  const context = await chrome.newContext();
  const other = await context.newPage();
  other.setDefaultTimeout(8000);
  const error = other.getByText("isn't valid any more");
  await other.goto(`${UI}/#pair=wrong`);
  await error.waitFor();
  assert.equal(new URL(other.url()).hash, "");
  await other.reload();
  await other.getByRole("heading", { name: "Connect this browser" }).waitFor();
  assert.equal(await error.count(), 0);
  await other.goto(`${UI}/#pair=still-wrong`);
  await error.waitFor();
  await other.goto(`${UI}/#pair=${auth.code}`);
  await other.getByPlaceholder("Describe a task").waitFor();
  assert.equal(new URL(other.url()).hash, "");
  await context.close();
});

test("pairing links: one pasted before the connection is confirmed still connects", async () => {
  const context = await chrome.newContext();
  const other = await context.newPage();
  other.setDefaultTimeout(8000);
  let sockets = 0;
  await other.routeWebSocket(`ws://localhost:${WS_PORT}/`, (ws) => {
    // The first socket opens but never says whether this browser is paired.
    if (++sockets > 1) ws.connectToServer();
  });
  await other.goto(UI);
  while (!sockets) await other.waitForTimeout(50);
  await other.waitForTimeout(200);
  await other.goto(`${UI}/#pair=${auth.code}`);
  await other.getByRole("status").getByText("Ready").waitFor();
  await context.close();
});

test("pairing links: a server failure isn't blamed on the code", async () => {
  const context = await chrome.newContext();
  const other = await context.newPage();
  other.setDefaultTimeout(8000);
  const { code } = auth;
  auth.pair = () => { throw new Error("disk full"); };
  try {
    await other.goto(`${UI}/#pair=${code}`);
    await other.getByText("The agent server had a problem").waitFor();
    assert.equal(await other.getByText("isn't valid any more").count(), 0);
  } finally {
    delete auth.pair;
  }
  await other.goto(`${UI}/#pair=${code}`);
  await other.getByPlaceholder("Describe a task").waitFor();
  await context.close();
});

test("pairing links: a failure is shown while reconnecting and cleared once connected", async () => {
  const error = page.getByText("isn't valid any more");
  let blocked = true;
  await page.routeWebSocket(`ws://localhost:${WS_PORT}/`, (ws) => {
    if (blocked) void ws.close({ code: 1011 });
    else ws.connectToServer();
  });
  await page.reload();
  await page.getByRole("status").getByText("Reconnecting").waitFor();
  await page.goto(`${UI}/#pair=wrong`);
  await error.waitFor();
  await button("Dismiss").click();
  await error.waitFor({ state: "detached" });
  await page.goto(`${UI}/#pair=wrong-again`);
  await error.waitFor();
  blocked = false;
  await page.getByRole("status").getByText("Ready").waitFor({ timeout: 15000 });
  assert.equal(await error.count(), 0);
});

test("pairing links: a server that never answers is reported instead of waiting forever", async () => {
  const context = await chrome.newContext();
  const other = await context.newPage();
  await other.route("**/session", () => {});
  await other.goto(`${UI}/#pair=${auth.code}`);
  await other.getByText("The agent server isn't responding").waitFor({ timeout: 15000 });
  await context.close();
});

test("pairing links: a refused address is named instead of blaming the link or the server", async () => {
  const context = await chrome.newContext();
  const other = await context.newPage();
  other.setDefaultTimeout(8000);
  auth.origins.delete(UI);
  try {
    await other.goto(`${UI}/#pair=${auth.code}`);
    await other.getByText(`doesn't accept connections from ${UI}`).waitFor();
  } finally {
    auth.origins.add(UI);
  }
  await context.close();
});

test("pairing links: a failure is still shown if an earlier session connects first", async () => {
  let release, answer, open;
  const released = new Promise((resolve) => { release = resolve; });
  const answered = new Promise((resolve) => { answer = resolve; });
  // The link has to arrive after the earlier session starts connecting.
  const opened = new Promise((resolve) => { open = resolve; });
  await page.routeWebSocket(`ws://localhost:${WS_PORT}/`, (ws) => {
    open();
    const server = ws.connectToServer();
    server.onMessage(async (message) => { await released; ws.send(message); });
  });
  await page.route("**/session", async (route) => { await answered; await route.continue(); });
  await page.reload();
  await opened;
  const posted = page.waitForRequest("**/session");
  await page.goto(`${UI}/#pair=wrong`);
  await posted;
  release();
  await page.getByRole("status").getByText("Ready").waitFor();
  answer();
  await page.getByText("That link didn't work, but this browser is still connected.").waitFor();
});

test("pairing links: one pasted while the connection is closing is used", async () => {
  await page.addInitScript(() => {
    const { get } = Object.getOwnPropertyDescriptor(WebSocket.prototype, "readyState");
    Object.defineProperty(WebSocket.prototype, "readyState", { get() { return window.closing ? WebSocket.CLOSING : get.call(this); } });
  });
  await page.reload();
  await page.getByRole("status").getByText("Ready").waitFor();
  const { code } = auth;
  await page.evaluate(() => { window.closing = true; });
  const paired = page.waitForResponse("**/session");
  await page.goto(`${UI}/#pair=${code}`);
  assert.equal((await paired).status(), 204);
  await page.evaluate(() => { window.closing = false; });
  await page.getByRole("status").getByText("Ready").waitFor();
});

test("a rejected task keeps the draft and an accepted one clears it", async () => {
  const input = page.getByLabel("Task", { exact: true });
  await page.keyboard.press("Tab");
  await input.press("Enter");
  await page.getByText("Describe a task first.").waitFor();
  await input.fill("x".repeat(2005));
  await page.getByText("Shorten this by 5 characters").waitFor();
  assert.equal(await button("Send task").isDisabled(), true);

  const { start } = app.controller;
  app.controller.start = async () => { throw new Error("Rejected by test"); };
  await send("keep me");
  await page.getByText("Rejected by test").waitFor();
  assert.equal(await input.inputValue(), "keep me");
  app.controller.start = start;
  plan = [finish];
  await input.press("Enter");
  await page.getByText("Everything is finished").waitFor();
  assert.equal(await input.inputValue(), "");
});

test("approval: focus starts on Skip, Tab stays inside, and nothing happens before Approve", async () => {
  plan = [act("goto", { url: `${siteUrl}/shop` }), act("click", { selector: "#buy" }), finish];
  await send("buy it");
  const dialog = page.getByRole("alertdialog");
  await dialog.waitFor();
  assert.equal(await page.evaluate(() => document.activeElement.textContent), "Skip it");
  for (let i = 0; i < 5; i++) {
    await page.keyboard.press("Tab");
    assert.equal(await page.evaluate(() => Boolean(document.activeElement.closest("[role=alertdialog]"))), true);
  }
  await page.keyboard.press("Control+k");
  assert.equal(await page.getByRole("dialog").count(), 0);
  assert.equal(await browser.page.title(), "Shop");
  await page.reload();
  await dialog.waitFor();
  await button("Approve").click();
  assert.equal((await finished("buy it")).status, "completed");
  assert.equal(await browser.page.title(), "BOUGHT");
});

test("approval on a phone: the page stays in view and every answer is on screen", async () => {
  for (const viewport of [{ width: 390, height: 640 }, { width: 320, height: 568 }]) {
    await page.context().close();
    await open({ viewport, hasTouch: true });
    const buy = { ...act("click", { selector: "#buy" }), plan: "The item matches everything that was asked for, so the next step is to buy it. ".repeat(4) };
    plan = [act("goto", { url: `${siteUrl}/shop` }), buy, finish];
    await send("buy it");
    await page.getByRole("alertdialog").waitFor();
    await page.waitForTimeout(400);
    const sheet = await page.getByRole("alertdialog").boundingBox();
    const live = await page.getByTestId("browser-surface").boundingBox();
    assert.equal(sheet.width, viewport.width);
    assert.ok(live.height > 100 && live.y + live.height <= sheet.y + 1, `the sheet covers the page at ${viewport.width}px`);
    for (const name of ["Skip it", "I'll do it", "Approve", "Stop task"]) {
      const box = await button(name).boundingBox();
      assert.ok(box.y >= sheet.y && box.y + box.height <= viewport.height, name);
    }
    await button("Skip it").click();
    assert.equal((await finished("buy it")).status, "completed");
    assert.equal(await browser.page.title(), "Shop");
  }
});

test("approval offers a way back when the server can't be reached, and closes when the task is stopped", async () => {
  await page.context().close();
  const context = await chrome.newContext({ viewport: { width: 1280, height: 800 } });
  page = await context.newPage();
  page.setDefaultTimeout(8000);
  await page.clock.install();
  let down = false, current;
  await page.routeWebSocket(`ws://localhost:${WS_PORT}/`, (ws) => {
    if (down) return void ws.close();
    current = ws;
    ws.connectToServer();
  });
  await page.goto(`${UI}/#pair=${auth.code}`);
  await connected();
  plan = [act("goto", { url: `${siteUrl}/shop` }), act("click", { selector: "#buy" }), finish];
  await send("buy it");
  const dialog = page.getByRole("alertdialog");
  await dialog.waitFor();
  down = true;
  await current.close();
  const reconnect = dialog.getByRole("button", { name: "Reconnect" });
  for (let i = 0; i < 40 && !(await reconnect.count()); i++) { await page.clock.runFor(10000); await page.waitForTimeout(30); }
  down = false;
  await reconnect.click();
  await dialog.getByRole("button", { name: "Stop task" }).click();
  await dialog.waitFor({ state: "detached" });
  assert.equal((await finished("buy it")).status, "stopped");
  assert.equal(await browser.page.title(), "Shop");
});

test("a task can be stopped from the chat on a phone", async () => {
  await page.context().close();
  await open({ viewport: { width: 320, height: 568 }, hasTouch: true });
  plan = [hang];
  await send("first");
  await button("Chat").click();
  const before = await button("Stop").boundingBox();
  await button("Take control").click();
  await button("Hand back").waitFor();
  assert.equal((await button("Stop").boundingBox()).x, before.x, "Stop moved when control changed");
  await button("Chat").click();
  // The chat can still show that the previous test's task was stopped.
  const stopped = page.getByText("Task stopped.");
  const earlier = await stopped.count();
  await button("Stop").click();
  await stopped.nth(earlier).waitFor({ state: "attached" });
  assert.equal((await finished("first")).status, "stopped");
});

test("manual control on a phone: the page is shown, a finger scrolls it, and a drag isn't a click", async () => {
  await page.context().close();
  await open({ viewport: { width: 390, height: 844 }, hasTouch: true });
  await browser.page.goto(`${siteUrl}/shop`);
  await browser.page.evaluate(() => {
    document.body.style.height = "4000px";
    document.body.style.minWidth = "100%";
    document.documentElement.onclick = () => { document.title = "CLICKED"; };
  });
  await button("Take control").click();
  const surface = page.getByTestId("browser-surface");
  await surface.waitFor();
  await page.getByAltText(/Live view of .*shop/).waitFor();
  await page.waitForTimeout(300);
  const box = await surface.boundingBox();
  assert.ok(box.height > 450, `the page is only ${box.height}px high`);
  const client = await page.context().newCDPSession(page);
  const touch = (type, y) => client.send("Input.dispatchTouchEvent", { type, touchPoints: type === "touchEnd" ? [] : [{ x: 60, y }] });
  await touch("touchStart", 500);
  for (let y = 480; y >= 200; y -= 20) await touch("touchMove", y);
  await touch("touchEnd");
  await page.waitForTimeout(500);
  await browser.settled();
  assert.ok(await browser.page.evaluate(() => scrollY) > 200);
  assert.equal(await browser.page.title(), "Shop");

  // A pane inside the page scrolls when the finger is on it, wherever the last click was.
  await browser.page.evaluate(() => {
    document.body.innerHTML = '<div style="height:100vh"><div style="height:30vh">Header</div><div id="pane" style="height:70vh;overflow:auto"><div style="height:5000px">List</div></div></div>';
    document.body.style.height = "auto";
  });
  await browser.page.mouse.move(5, 5);
  const list = box.y + box.height * 0.8;
  await touch("touchStart", list);
  for (let step = 1; step <= 10; step++) await touch("touchMove", list - step * 20);
  await touch("touchEnd");
  await page.waitForTimeout(500);
  await browser.settled();
  assert.ok(await browser.page.evaluate(() => document.querySelector("#pane").scrollTop) > 200);
  await button("Done").click();
  await button("Take control").waitFor();
});

test("a finished task on a phone leads to its answer, and an unfinished one can be tried again", async () => {
  await page.context().close();
  await open({ viewport: { width: 390, height: 844 }, hasTouch: true });
  // Enough earlier text to push the answer off the screen.
  const facts = Array.from({ length: 30 }, (_, i) => `Fact ${i}`).join("\n");
  plan = [act("extract_data", { key: "a", data: facts }), act("extract_data", { key: "b", data: facts }), finish];
  await send("one");
  for (const visit of ["first", "second"]) {
    await button("See answer").click();
    await page.waitForTimeout(300);
    const answer = await page.getByText("Everything is finished").boundingBox();
    const input = await page.getByLabel("Task", { exact: true }).boundingBox();
    assert.ok(answer.y > 56 && answer.y + answer.height < input.y, `${visit} visit: the answer is at ${answer.y}`);
    await page.getByText("Fact 0").first().scrollIntoViewIfNeeded();
    await button("Browser").click();
  }
  await button("See answer").click();
  await button("See answer").waitFor({ state: "detached" });
  plan = [act("done", { summary: "Half of it", outcome: "incomplete" })];
  await send("two");
  await button("See details").waitFor();
  plan = [finish];
  await button("Try again").click();
  await button("See answer").waitFor();
  assert.equal(app.controller.run.instruction, "two");

  // A run without an answer leads to its own ending, not to an earlier answer.
  plan = [hang];
  await button("Chat").click();
  await send("three");
  await button("Stop").click();
  await button("See details").click();
  await page.waitForTimeout(300);
  const ending = await page.getByText("Task stopped.").last().boundingBox();
  assert.ok(ending.y > 56 && ending.y < 844, `the ending is at ${ending.y}`);
  await button("Browser").click();
  plan = [finish];
  await button("Try again").click();
  assert.equal((await finished("three")).status, "completed");
});

test("reading older messages isn't interrupted", async () => {
  const facts = Array.from({ length: 40 }, (_, i) => `Row ${i}`).join("\n");
  let release;
  const gate = new Promise((resolve) => { release = resolve; });
  const next = act("extract_data", { key: "second", data: facts });
  plan = [act("extract_data", { key: "first", data: facts }), act("extract_data", { key: "more", data: facts }), async () => { await gate; return next; }, finish];
  await send("read");
  await page.getByRole("region", { name: /Found on/ }).nth(1).waitFor();
  await page.waitForTimeout(600);
  // The conversation's container is what scrolls.
  const chat = page.getByRole("log").locator("xpath=../..");
  const top = () => chat.evaluate((node) => node.scrollTop);
  const start = await top();
  assert.ok(start > 100, "the chat isn't long enough to scroll");
  await chat.evaluate((node) => { node.scrollTop = 40; });
  await page.waitForTimeout(200);
  release();
  await finished("read");
  await page.waitForTimeout(600);
  assert.equal(await top(), 40);
});

test("closing a panel or a form keeps keyboard focus", async () => {
  await button("Macros").click();
  await button("Add macro").click();
  await button("Cancel").click();
  assert.equal(await page.evaluate(() => document.activeElement.textContent), "Add macro");
  await button("Back to chat").click();
  assert.equal(await page.evaluate(() => document.activeElement.textContent), "Macros");

  await button("Settings").click();
  for (const site of ["one.example", "two.example"]) {
    await button("Add login").click();
    await page.getByLabel("Site", { exact: true }).fill(site);
    await page.getByLabel("Username or email", { exact: true }).fill("a@b.c");
    await page.getByLabel("Password").fill("hunter22-secret");
    await button("Save login").click();
    await button(`Edit login for ${site}`).waitFor();
  }
  await button("Edit login for two.example").click();
  await button("Cancel").click();
  assert.equal(await page.evaluate(() => document.activeElement.getAttribute("aria-label")), "Edit login for two.example");
});

test("sign-in on a phone is visible, validates, and leaves no password behind", async () => {
  await page.context().close();
  await open({ viewport: { width: 390, height: 640 }, hasTouch: true });
  plan = [act("goto", { url: `${siteUrl}/login` }), finish];
  await send("sign in");
  await page.getByRole("heading", { name: /Sign in to localhost/ }).waitFor();
  await page.waitForFunction(() => document.activeElement === document.querySelector('[autocomplete="username"]'));
  assert.equal(await page.getByLabel("Task", { exact: true }).isDisabled(), true);
  await button("Sign in").click();
  await page.getByText("Password is required.").waitFor();
  await page.getByLabel("Email").fill("a@b.c");
  await page.getByLabel("Password").fill("hunter22-secret");
  await page.getByLabel(/Save this login/).check();
  await button("Sign in").click();
  await finished("sign in");
  assert.equal(await browser.page.title(), "Account");

  const stored = await page.evaluate(() => JSON.stringify(localStorage));
  const files = fs.readdirSync(dir, { recursive: true }).map((f) => path.join(dir, f)).filter((f) => fs.statSync(f).isFile());
  assert.equal(stored.includes("hunter22-secret"), false);
  assert.deepEqual(files.filter((f) => fs.readFileSync(f, "utf-8").includes("hunter22-secret")), []);

  plan = [act("goto", { url: `${siteUrl}/login` }), finish];
  await page.getByRole("button", { name: "Chat", exact: true }).click();
  await send("again");
  await page.getByText(/Using your saved login/).waitFor({ state: "attached" });
  assert.equal((await finished("again")).status, "completed");
  assert.equal(await browser.page.title(), "Account");
});

test("manual control: clicks land where aimed, local fields keep their keys, Escape hands back", async () => {
  plan = [act("goto", { url: `${siteUrl}/shop` }), hang];
  await send("open the shop");
  await page.getByText("Planning step 2").first().waitFor();
  await button("Take control").click();
  await button("Hand back").waitFor();
  const surface = page.getByTestId("browser-surface");
  const note = page.getByRole("button", { name: "Click Note" });
  await note.click();
  await page.keyboard.type("hi ");
  await note.focus();
  await page.keyboard.press("Enter");
  await page.keyboard.type("there");
  await page.waitForFunction(() => true);
  await browser.settled();
  assert.equal(await browser.page.inputValue("#note"), "hi there");

  await page.setViewportSize({ width: 1100, height: 700 });
  await page.getByLabel("Text to type into the page").fill("local");
  await page.getByLabel("Task", { exact: true }).fill("draft");
  await browser.settled();
  assert.equal(await browser.page.inputValue("#note"), "hi there");

  await surface.focus();
  await page.keyboard.press("Tab");
  assert.notEqual(await page.evaluate(() => document.activeElement.dataset.testid), "browser-surface");
  await surface.focus();
  await page.keyboard.press("Escape");
  await button("Take control").waitFor();
  await button("Stop").click();
  assert.equal((await finished("open the shop")).status, "stopped");
});

test("replacing asks first, then runs only the new task", async () => {
  plan = [hang];
  await send("first");
  // The first task has to be waiting on the model before its reply is swapped below.
  await page.getByText("Planning step 1").first().waitFor();
  await send("second");
  await page.getByRole("alertdialog").waitFor();
  assert.equal(await page.evaluate(() => document.activeElement.textContent), "Cancel");
  plan = [finish];
  await button("Replace task").click();
  await page.getByText("Everything is finished").waitFor();
  // The run is saved when it ends, just after its answer appears.
  await finished("second");
  assert.deepEqual(app.controller.runs.read().items.slice(-2).map((r) => [r.instruction, r.outcome]), [["first", "stopped"], ["second", "completed"]]);
});

test("clear and undo keep messages that arrive in between", async () => {
  plan = [finish];
  await send("one");
  await page.getByText("Task completed.").waitFor();
  await button("Clear chat").click();
  await page.getByRole("alertdialog").getByRole("button", { name: "Clear chat" }).click();
  await send("two");
  await page.getByText("two", { exact: true }).first().waitFor();
  await button("Undo").click();
  await page.getByText("one", { exact: true }).first().waitFor();
  assert.ok(await page.getByText("two", { exact: true }).count());
});

test("the palette announces, wraps and scrolls its active option", async () => {
  await page.keyboard.press("Control+k");
  const box = page.getByRole("combobox");
  const active = () => box.evaluate((el) => {
    const option = document.getElementById(el.getAttribute("aria-activedescendant"));
    const list = option.parentElement.getBoundingClientRect();
    const rect = option.getBoundingClientRect();
    return { selected: option.getAttribute("aria-selected"), visible: rect.top >= list.top - 1 && rect.bottom <= list.bottom + 1 };
  });
  await page.keyboard.press("ArrowUp");
  assert.deepEqual(await active(), { selected: "true", visible: true });
  await box.fill("zzzz");
  await page.keyboard.press("ArrowDown");
  assert.equal(await box.getAttribute("aria-activedescendant"), null);
  await box.fill("history");
  await page.keyboard.press("Enter");
  await page.getByRole("region", { name: "History" }).waitFor();
});

test("macros: empty, damaged and failed saves are told apart", async () => {
  const file = path.join(dir, "macros.json");
  fs.rmSync(file, { force: true });
  await page.reload();
  await connected();
  await button("Macros").click();
  await page.getByText("No macros yet").waitFor();
  await button("Add macro").click();
  await page.getByLabel("Name").fill("Morning");
  await page.getByRole("region", { name: "Macros" }).getByLabel("Task").fill("check news");
  fs.writeFileSync(file, "{broken");
  await button("Save macro").click();
  await page.getByText(/could not be read/).waitFor();
  assert.equal(await page.getByLabel("Name").inputValue(), "Morning");
  await page.reload();
  await connected();
  await button("Macros").click();
  await page.getByText("Your macros couldn't be read").waitFor();
  await button("Set the file aside and start fresh").click();
  await page.getByText("No macros yet").waitFor();
});

test("the composer stays reachable on a small screen with long history open", async () => {
  const runs = Array.from({ length: 30 }, (_, i) => ({ id: String(i), instruction: `Run ${i}`, startedAt: new Date().toISOString(), outcome: "completed", steps: [] }));
  fs.writeFileSync(path.join(dir, "runs.json"), JSON.stringify(runs));
  await page.context().close();
  await open({ viewport: { width: 320, height: 568 } });
  await button("History").click();
  await page.getByText("Run 29").waitFor();
  const box = await page.getByLabel("Task", { exact: true }).boundingBox();
  assert.ok(box.y + box.height < 568);
  assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), true);
});

test("the app loads when browser storage is blocked", async () => {
  await page.context().close();
  const context = await chrome.newContext();
  await context.addInitScript(() => {
    for (const name of ["getItem", "setItem"]) Storage.prototype[name] = () => { throw new DOMException("blocked"); };
  });
  page = await context.newPage();
  await page.goto(`${UI}/#pair=${auth.code}`);
  await connected();
  await page.getByRole("separator").focus();
  await page.keyboard.press("ArrowRight");
  assert.equal(await page.getByRole("separator").getAttribute("aria-valuenow"), "416");
});

test("a crashed tab is explained, and the other tab is shown", async () => {
  const first = browser.page;
  await first.goto(`${siteUrl}/shop`);
  browser.page = await browser.context.newPage();
  const session = await browser.context.newCDPSession(browser.page);
  session.send("Page.crash").catch(() => {});
  await page.getByText("A browser tab crashed and was closed.").waitFor();
  assert.equal(browser.page, first);
  assert.equal(await page.getByText("The browser isn't running").count(), 0);
});

test("restarting the browser reports progress and brings back a fresh view", async () => {
  const { generation } = browser;
  await button("Restart browser").click();
  await page.getByRole("alertdialog").getByRole("button", { name: "Restart browser" }).click();
  await page.getByText("Restarting the browser…").waitFor();
  await page.getByText("Restarting the browser…").waitFor({ state: "detached" });
  assert.equal(browser.generation, generation + 1);
  await page.getByAltText(/Live view of about:blank/).waitFor();
});

test("text contrast is at least 4.5:1 in both themes, and fonts are local", async () => {
  const requests = [];
  page.on("request", (request) => requests.push(new URL(request.url()).hostname));
  plan = [act("goto", { url: `${siteUrl}/shop` }), { ...act("click", { selector: "#missing" }), risk: "Might fail" }, hang];
  await send("fill the screen");
  await page.getByText("Adjusting:").waitFor();
  for (const theme of ["Dark", "Light"]) {
    await button("Settings").click();
    await button(theme).click();
    await page.mouse.move(0, 0);
    await page.waitForTimeout(400);
    const failures = [...(await page.evaluate(lowContrast))];
    await button("Settings").click();
    await page.waitForTimeout(300);
    failures.push(...(await page.evaluate(lowContrast)));
    assert.deepEqual(failures, [], theme);
  }
  await page.reload();
  await connected();
  assert.deepEqual([...new Set(requests)].filter((host) => host !== "localhost"), []);
  assert.equal(await page.evaluate(() => document.fonts.load('14px "Archivo Variable"').then((faces) => faces.length > 0)), true);
});

test("every status colour is readable in both themes", async () => {
  const failures = [];
  const check = async (state) => {
    for (const theme of ["dark", "light"]) {
      await page.evaluate((value) => { document.documentElement.dataset.theme = value; }, theme);
      await page.waitForTimeout(400);
      failures.push(...(await page.evaluate(lowContrast)).map((text) => `${state} ${theme} ${text}`));
    }
  };
  plan = [act("goto", { url: `${siteUrl}/shop` }), { ...act("click", { selector: "#buy" }), risk: "Places an order" }, finish];
  await send("buy it");
  await page.getByRole("alertdialog").waitFor();
  await check("approval");
  await button("I'll do it").click();
  await button("Hand back").waitFor();
  await check("takeover");
  await button("Hand back").click();
  await page.getByText("Task completed.").waitFor();
  await check("done");
  plan = [act("goto", { url: `${siteUrl}/login` }), finish];
  await send("sign in");
  await page.getByRole("heading", { name: /Sign in to localhost/ }).waitFor();
  await check("sign-in");
  assert.deepEqual(failures, []);
});

test("the logo is the tab icon, and the header fits narrow phones", async () => {
  for (const [rel, type] of [["icon", "image/svg+xml"], ["apple-touch-icon", "image/png"]]) {
    const icon = await fetch(new URL(await page.locator(`link[rel="${rel}"]`).getAttribute("href"), UI));
    assert.equal(icon.headers.get("content-type").split(";")[0], type);
  }
  await page.context().close();
  await open({ viewport: { width: 320, height: 568 }, hasTouch: true });
  await button("Chat").click();
  const header = page.locator("header");
  for (const [width, logos] of [[320, 0], [360, 0], [380, 1], [390, 1]]) {
    await page.setViewportSize({ width, height: 700 });
    assert.equal(await header.locator("h1 svg:visible").count(), logos, `logo at ${width}px`);
    assert.ok(await header.evaluate((node) => node.scrollWidth <= node.clientWidth && node.clientHeight < 60), `the header doesn't fit at ${width}px`);
  }
});

test("the theme follows the system until one is chosen", async () => {
  const theme = () => page.evaluate(() => document.documentElement.dataset.theme);
  await page.emulateMedia({ colorScheme: "dark" });
  await page.waitForFunction(() => document.documentElement.dataset.theme === "dark");
  await page.emulateMedia({ colorScheme: "light" });
  await page.waitForFunction(() => document.documentElement.dataset.theme === "light");
  await button("Settings").click();
  await button("Dark").click();
  await page.reload();
  await connected();
  assert.equal(await theme(), "dark");
});

test("reduced motion leaves no lasting animation", async () => {
  await page.context().close();
  await open({ reducedMotion: "reduce" });
  plan = [hang];
  await send("work");
  await button("Stop").waitFor();
  await page.waitForTimeout(100);
  assert.equal(await page.evaluate(() => document.getAnimations().length), 0);
});

function lowContrast() {
  const parse = (color) => {
    const [r, g, b, a = 1] = color.match(/[\d.]+/g).map(Number);
    return [r, g, b, a];
  };
  const over = (top, under) => top.slice(0, 3).map((c, i) => c * top[3] + under[i] * (1 - top[3]));
  const luminance = (rgb) => {
    const [r, g, b] = rgb.map((c) => (c / 255 <= 0.04045 ? c / 255 / 12.92 : ((c / 255 + 0.055) / 1.055) ** 2.4));
    return 0.2126 * r + 0.7152 * g + 0.0722 * b;
  };
  const failures = [];
  const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
  while (walker.nextNode()) {
    const el = walker.currentNode.parentElement;
    if (!walker.currentNode.data.trim() || el.closest("script, style, :disabled, .sr-only, .skip-link") || !el.getClientRects().length) continue;
    const chain = [];
    for (let node = el; node; node = node.parentElement) chain.unshift(parse(getComputedStyle(node).backgroundColor));
    const background = chain.reduce((under, top) => over(top, under), [255, 255, 255]);
    const text = over(parse(getComputedStyle(el).color), background);
    const [high, low] = [luminance(text), luminance(background)].sort((a, b) => b - a);
    const ratio = (high + 0.05) / (low + 0.05);
    if (ratio < 4.5) failures.push(`${walker.currentNode.data.trim().slice(0, 30)}: ${ratio.toFixed(2)}`);
  }
  return failures;
}
