import assert from "node:assert/strict";
import fs from "node:fs";
import http from "node:http";
import os from "node:os";
import path from "node:path";
import { after, before, test } from "node:test";
import { BrowserManager, isSensitiveTarget } from "../browser.js";
import { resolveEngine } from "../config.js";

const PAGES = {
  "/login": `<title>Sign in</title><form action="/welcome"><label>Email <input name="email" type="email" required></label>
    <label>Password <input name="pw" type="password" required></label><button>Sign in</button></form>`,
  "/step1": `<h1>Sign in</h1><form action="/step2"><input type="email" name="identifier" aria-label="Email"><button>Next</button></form>`,
  "/newsletter": `<h1>Daily news</h1><form><input type="email" name="email"><button>Get updates</button></form>`,
  "/captcha": "<h1>Security check</h1><p>Verify you are human</p>",
  "/article": `<article><h1>How CAPTCHAs work</h1><p>${"A security check asks whether you are a robot. ".repeat(60)}</p></article>`,
  "/shop": `<button id="buy" onclick="document.title='bought'"><svg width="20" height="20"></svg><span class="sr">Buy now</span></button>
    <a href="/article">Read more</a><form method="post" action="/order"><input name="qty" value="1"><button id="go">Go</button></form>
    <form method="get" action="/article" role="search"><input name="q" id="q"><button>Search</button></form>`,
  "/values": `<h1>Profile</h1><input type="password" value="s3cret-pass"><input name="card" value="4111111111111111"><textarea>private note</textarea><button>Next page</button>`,
  "/popup": `<title>opener</title><button onclick="window.open('/article')">Continue with Example</button>`,
  "/busy": `<title>busy</title><script>for (let i = 0; i < 5; i++) fetch("/never");</script>`,
  "/cookies": `<div role="dialog">We use cookies <button onclick="this.parentNode.remove()">Reject all</button></div>
    <button onclick="document.title='continued'">Continue</button>`,
};
let server, base, browser;

process.env.BLOOD_PRIVATE_NETWORKS = "on"; // the test pages are on this computer
before(async () => {
  server = http.createServer((req, res) => {
    if (req.url === "/never") return;
    res.setHeader("Content-Type", "text/html");
    res.end(PAGES[req.url.split("?")[0]] || "<h1>Welcome</h1>");
  });
  await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
  base = `http://localhost:${server.address().port}`;
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "surfagent-browser-"));
  browser = new BrowserManager({ sessionFile: path.join(dir, "session.json") });
  await browser.launch();
});
after(async () => {
  browser.stopStreaming();
  await browser.close();
  server.closeAllConnections();
  server.close();
});
let visits = 0;
const open = (route) => browser.execute({ type: "goto", params: { url: `${base}${route}?visit=${++visits}` } });

test("blockers: visible challenge, article about them, and unreadable page", async () => {
  await open("/captcha");
  assert.equal((await browser.detectBlockers()).type, "captcha");
  await open("/article");
  assert.equal(await browser.detectBlockers(), null);
  const { page } = browser;
  browser.page = { url: () => "https://x.example", evaluate: async () => { throw new Error("destroyed"); } };
  assert.equal((await browser.detectBlockers()).type, "check_failed");
  browser.page = page;
});

test("login fields are typed, filled by ID and refused on another site", async () => {
  await open("/newsletter");
  assert.equal(await browser.detectLoginForm(), null);
  await open("/step1");
  assert.deepEqual((await browser.detectLoginForm()).fields.map((f) => f.kind), ["username"]);
  await open("/login");
  const form = await browser.detectLoginForm();
  assert.deepEqual(form.fields.map(({ kind, label }) => [kind, label]), [["username", "Email"], ["password", "Password"]]);
  const values = { [form.fields[0].id]: "a@b.c", [form.fields[1].id]: "s3cret-word" };
  await assert.rejects(browser.fillLogin("other", values), /no longer open/);
  await browser.fillLogin(form.id, values);
  assert.match(browser.getUrl(), /welcome\?email=a%40b.c&pw=s3cret-word/);
  assert.equal((await browser.getPageContent()).includes("s3cret-word"), false);

  await open("/login");
  const next = await browser.detectLoginForm();
  await browser.manual({ action: "navigate", url: base.replace("localhost", "127.0.0.1") + "/login" });
  await assert.rejects(browser.fillLogin(next.id, {}), /different site/);
});

test("page state never contains field values and uses the documented keys", async () => {
  await open("/values");
  const text = await browser.getPageContent();
  for (const secret of ["s3cret-pass", "4111111111111111", "private note"]) assert.equal(text.includes(secret), false, secret);
  const state = JSON.parse(text);
  assert.ok(state.u.includes("/values"));
  assert.ok(state.el.length >= 3);
  assert.ok(state.a11y.includes('button "Next page"'), state.a11y.join("|"));
});

test("sensitive targets are recognised from the element, not the wording", async () => {
  await open("/shop");
  const inspect = (type, params) => browser.inspect({ type, params });
  assert.equal(isSensitiveTarget(await inspect("click", { selector: "#buy" })), true);
  assert.equal(isSensitiveTarget(await inspect("click", { selector: "#go" })), true);
  assert.equal(isSensitiveTarget(await inspect("click", { text: "Read more" })), false);
  assert.equal(isSensitiveTarget(await inspect("click", { text: "Search" })), false);
  await browser.page.focus("[name=qty]");
  assert.equal(isSensitiveTarget(await inspect("press", { key: "Enter" })), true);
  await browser.page.focus("#q");
  assert.equal(isSensitiveTarget(await inspect("press", { key: "Enter" })), false);
  await assert.rejects(inspect("click", { text: "Nope" }), /Nothing visible/);
});

test("dismissing an overlay leaves other controls alone", async () => {
  await open("/cookies");
  await browser.execute({ type: "dismiss_overlay" });
  assert.equal(await browser.page.locator("[role=dialog]").count(), 0);
  await browser.execute({ type: "dismiss_overlay" });
  assert.notEqual(await browser.page.title(), "continued");
});

test("frames carry targets, tabs and the browser generation", async () => {
  await open("/shop");
  const frame = await browser.captureFrame();
  assert.ok(frame.elements.length > 0 && frame.elements[0].bbox.width > 0);
  assert.equal(frame.generation, browser.generation);
  assert.equal(frame.tabs.length, 1);
});

test("captures never overlap even when one is slow", async () => {
  const { captureFrame } = browser;
  let running = 0, most = 0, frames = 0;
  browser.captureFrame = async () => {
    most = Math.max(most, ++running);
    await new Promise((resolve) => setTimeout(resolve, 700));
    running--;
    return {};
  };
  browser.startStreaming(() => frames++);
  browser.startStreaming(() => frames++);
  await new Promise((resolve) => setTimeout(resolve, 2100));
  browser.stopStreaming();
  browser.captureFrame = captureFrame;
  assert.equal(most, 1);
  assert.ok(frames >= 1);
});

test("stop interrupts a wait, and queued manual input runs after agent work", async () => {
  await open("/shop");
  const stop = new AbortController();
  const waiting = browser.execute({ type: "wait", params: { ms: 9000 } }, { signal: stop.signal });
  const manual = browser.manual({ action: "press", key: "Tab" });
  setTimeout(() => stop.abort(), 100);
  const started = Date.now();
  await assert.rejects(waiting);
  await manual;
  assert.ok(Date.now() - started < 2000);
});

test("restart keeps cookies unless the session is cleared", async () => {
  await open("/shop");
  const cookie = { name: "sid", value: "1", url: base, expires: Date.now() / 1000 + 3600 };
  await browser.context.addCookies([cookie]);
  const { generation } = browser;
  await browser.restart();
  assert.equal(browser.generation, generation + 1);
  assert.equal((await browser.context.cookies(base)).length, 1);
  await browser.restart({ clearSession: true });
  assert.equal((await browser.context.cookies(base)).length, 0);
});

test("closing the active tab moves to one that is still open", async () => {
  await open("/shop");
  const popup = await browser.context.newPage();
  await browser.execute({ type: "switch_tab", params: { tab: "new" } });
  assert.equal(browser.page, popup);
  await popup.close();
  await new Promise((resolve) => setTimeout(resolve, 100));
  assert.equal(browser.page.isClosed(), false);
});

test("a pop-up window opens as a tab and leaves its opener usable", async () => {
  await open("/popup");
  await browser.execute({ type: "click", params: { text: "Continue with Example" } });
  await browser.execute({ type: "wait", params: { ms: 300 } });
  await browser.execute({ type: "switch_tab", params: { tab: "new" } });
  assert.match(browser.getUrl(), /article/);
  assert.ok((await browser.captureFrame()).tabs.length === 2);
  await browser.execute({ type: "switch_tab", params: { tab: "close" } });
  assert.equal(await browser.page.title(), "opener");
});

test("leaving a page that is still loading, and a failed address, both end on a real page", async () => {
  await open("/busy");
  await open("/shop");
  assert.ok(await browser.page.locator("#buy").isVisible());
  await assert.rejects(browser.execute({ type: "goto", params: { url: "http://nohost.invalid/" } }));
  // Chromium puts up its own error page a moment after the failure.
  await browser.execute({ type: "wait", params: { ms: 500 } });
  assert.notEqual(browser.getUrl(), "about:blank");
  if (browser.engine === "blood") assert.ok(await browser.page.locator("#buy").isVisible());
});

test("a crashed tab closes alone, and the other tab keeps what was typed", async () => {
  await open("/newsletter");
  const first = browser.page;
  await first.locator("input").first().fill("half@done.example");
  const states = [];
  browser.onState = (state) => states.push(state);
  browser.page = await browser.context.newPage();
  await open("/shop");
  const { revision } = browser;
  const session = await browser.context.newCDPSession(browser.page);
  session.send("Page.crash").catch(() => {});
  for (let i = 0; i < 50 && !states.length; i++) await new Promise((resolve) => setTimeout(resolve, 100));
  assert.deepEqual(states, ["tab_crashed"]);
  assert.equal(browser.page, first);
  assert.notEqual(browser.revision, revision, "a plan for the crashed tab could still run");
  assert.equal(browser.context.pages().length, 1);
  assert.equal(await first.locator("input").first().inputValue(), "half@done.example");
});

test("a crash that takes every tab with it offers a restart", async () => {
  await open("/shop");
  const states = [];
  browser.onState = (state) => states.push(state);
  const pages = [browser.page, await browser.context.newPage()];
  for (const page of pages) page.emit("crash", page);
  for (let i = 0; i < 50 && !states.length; i++) await new Promise((resolve) => setTimeout(resolve, 100));
  await new Promise((resolve) => setTimeout(resolve, 300));
  assert.deepEqual(states, ["crashed"]);
  assert.equal(browser.page, null);
  await open("/shop");
});

test("opening addresses keeps the site's Back and Forward working and unsaved text on a jump within the page", async () => {
  await open("/newsletter");
  const list = browser.getUrl();
  await browser.page.locator("input").first().fill("half@done.example");
  await browser.execute({ type: "goto", params: { url: `${list}#more` } });
  assert.equal(await browser.page.locator("input").first().inputValue(), "half@done.example");
  await open("/shop");
  const shop = browser.getUrl();
  const move = async (step, url) => {
    await browser.page.evaluate((n) => history.go(n), step);
    for (let i = 0; i < 50 && browser.getUrl() !== url; i++) await new Promise((resolve) => setTimeout(resolve, 100));
    assert.equal(browser.getUrl(), url);
    await browser.page.waitForLoadState();
  };
  await move(-1, `${list}#more`);
  await move(1, shop);
  await move(-1, `${list}#more`);
  await open("/shop");
  assert.ok(await browser.page.locator("#buy").isVisible());
});

test("Blood Browser blocks local addresses unless that is turned on", { skip: resolveEngine() !== "blood" }, async () => {
  process.env.BLOOD_PRIVATE_NETWORKS = "off";
  const other = new BrowserManager({ sessionFile: path.join(path.dirname(browser.sessionFile), "other.json") });
  try {
    await other.launch();
    await assert.rejects(other.execute({ type: "goto", params: { url: base } }), /BLOOD_PRIVATE_NETWORKS=on/);
  } finally {
    process.env.BLOOD_PRIVATE_NETWORKS = "on";
    await other.close({ keepSession: false });
  }
});

test("clearing sign-ins isn't undone by a save that was still running", async () => {
  const { context } = browser;
  const read = context.storageState;
  let release;
  context.storageState = () => new Promise((resolve) => { release = () => resolve({ cookies: [], origins: [] }); });
  const saving = browser.saveSessionState();
  await browser.restart({ clearSession: true });
  context.storageState = read;
  release();
  await saving;
  assert.equal(fs.existsSync(browser.sessionFile), false);
});

test("a crashed page is reported, and an agent at work gets a fresh browser", async () => {
  await open("/shop");
  const { revision } = browser;
  const states = [];
  browser.onState = (state) => states.push(state);
  const session = await browser.context.newCDPSession(browser.page);
  session.send("Page.crash").catch(() => {});
  for (let i = 0; i < 50 && !states.includes("crashed"); i++) await new Promise((resolve) => setTimeout(resolve, 100));
  assert.deepEqual(states, ["crashed"]);
  assert.notEqual(browser.revision, revision, "a plan for the crashed page could still run");
  assert.equal(await browser.detectBlockers(), null);
  assert.deepEqual(states, ["crashed", "ready"]);
  await open("/shop");
  assert.ok(await browser.page.locator("#buy").isVisible());
});

test("a fresh browser opened while the crashed one closes isn't reported as crashed", async () => {
  await open("/shop");
  const states = [];
  browser.onState = (state) => states.push(state);
  const old = browser.browser;
  const close = old.close.bind(old);
  let finish;
  const closed = new Promise((resolve) => { old.close = () => new Promise((ok) => { finish = ok; }).then(close).finally(resolve); });
  browser.page.emit("crash", browser.page);
  for (let i = 0; i < 50 && !finish; i++) await new Promise((resolve) => setTimeout(resolve, 100));
  assert.equal(await browser.detectBlockers(), null);
  finish();
  await closed;
  await new Promise((resolve) => setTimeout(resolve, 100));
  assert.deepEqual(states, ["ready"]);
});

test("a browser that dies is reported instead of leaving a frozen view", async () => {
  await open("/shop");
  const states = [];
  browser.onState = (state) => states.push(state);
  await browser.browser.close();
  assert.deepEqual(states, ["crashed"]);
  assert.equal(browser.page, null);
});
