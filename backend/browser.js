import crypto from "crypto";
import fs from "fs";
import { setTimeout as sleep } from "node:timers/promises";
import { chromium } from "playwright";
import { launchBlood } from "./blood.js";
import { BLOOD_SESSION_FILE, CHROMIUM_SESSION_FILE, resolveEngine } from "./config.js";
import { quarantine, writeFileAtomic } from "./store.js";
import { normalizeOrigin } from "./vault.js";

// Text that means a person has to step in. Only trusted on short interstitial
// pages, where it is the page's main message rather than part of an article.
const USER_BLOCKERS = {
  captcha: [
    "i'm not a robot", "i am not a robot", "verify you are human", "are you a robot",
    "unusual traffic", "automated queries", "security check", "please confirm you're human",
    "unusual activity detected", "suspicious activity",
    "move slider", "drag to verify", "press and hold", "slide to unlock", "drag the puzzle", "swipe to verify",
  ],
  payment_wall: ["payment required", "subscribe to continue", "upgrade to access"],
  ssl_error: ["connection is not private", "net::err_cert", "certificate error"],
  access_blocked: ["access denied", "proxy detected", "vpn not allowed", "ip has been blocked"],
  mobile_only: ["open on mobile", "available on mobile only"],
};
const INTERSTITIAL_LENGTH = 1500;

const SENSITIVE_LABEL = /\b(delete|remove|erase|destroy|purchase|buy|pay|place (?:your )?order|order now|checkout|check out|confirm|subscribe|unsubscribe|transfer|withdraw|donate|deactivate|close account|cancel (?:order|subscription|booking|account|plan)|book now|reserve|send|post|publish)\b/i;
const SENSITIVE_HOOK = /(?:^|[-_\s])(delete|remove|trash|purchase|checkout|buy|pay)(?:$|[-_\s])/i;
const ROUTINE_SUBMIT = /\b(search|filter|apply filters|next|log ?in|sign ?in)\b/i;
const SENSITIVE_PATH = /\/(delete|remove|purchase|unsubscribe|deactivate|cancel)(?:\/|$)/i;

const SECRET_FIELDS = 'input[type="password"], input[autocomplete*="password"], input[autocomplete="one-time-code"], input[autocomplete^="cc-"], [data-surfagent-secret]';
const ACTION_TIMEOUT_MS = 60000;
const FRAME_INTERVAL_MS = 500;
const EMPTY_PAGE = "about:blank";
const VIEWPORT = { width: 1366, height: 800 };

function toHttpUrl(value) {
  const text = String(value || "").trim();
  const url = new URL(/^https?:\/\//i.test(text) ? text : `https://${text}`);
  return url.href;
}

export function isSensitiveTarget(target) {
  if (!target) return false;
  if (target.kind === "navigate") return SENSITIVE_PATH.test(target.path);
  if (target.mayPost || (target.paymentForm && target.submits)) return true;
  if (SENSITIVE_LABEL.test(target.label) || SENSITIVE_HOOK.test(target.hook)) return true;
  return target.submits && target.method === "post" && !target.hasPassword && !ROUTINE_SUBMIT.test(target.label);
}

async function launchChromium() {
  // Headless by default: the live view streams into the SurfAgent UI. Set
  // HEADLESS=false to open the real window for debugging.
  const headless = process.env.HEADLESS !== "false";
  const args = ["--no-sandbox", "--disable-setuid-sandbox", "--disable-blink-features=AutomationControlled"];
  if (!headless) args.push("--start-maximized");
  const browser = await chromium.launch({
    headless, args,
    // The server saves the session first and then closes the browser itself.
    handleSIGINT: false, handleSIGTERM: false, handleSIGHUP: false,
  });
  const userAgent = "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36";
  return { browser, options: { viewport: headless ? VIEWPORT : null, userAgent } };
}

export class BrowserManager {
  // Each engine keeps its own session file, so neither reads or overwrites the other's sign-ins.
  constructor({ engine = resolveEngine(), sessionFile = engine === "blood" ? BLOOD_SESSION_FILE : CHROMIUM_SESSION_FILE, onState = () => {} } = {}) {
    this.engine = engine;
    this.sessionFile = sessionFile;
    this.onState = onState;
    this.browser = null;
    this.context = null;
    this.page = null;
    this.generation = 0;
    this.revision = 0;          // bumped when a person or a crash changes the page
    this.navigationHistory = [];
    this.maxHistoryLen = 10;
    this._queue = Promise.resolve();
    this._signal = undefined;
    this._titles = new WeakMap();
    this._crashed = new WeakSet();
    this._detoured = new WeakMap(); // pages with an empty page in their history, and their last address, see _open
    this._secrets = new Set();
    this._login = null;
    this._onFrame = null;
    this._frameTimer = null;
  }

  // ─── Lifecycle ─────────────────────────────────────────────────────

  async launch() {
    if (this.browser) return;
    const { browser, options } = this.engine === "blood"
      ? { browser: await launchBlood(), options: { viewport: VIEWPORT } }
      : await launchChromium();
    try {
      this.context = await this._newContext(browser, options);
      await this.context.addInitScript(() => {
        Object.defineProperty(navigator, "webdriver", { get: () => false });
      });
      this.context.setDefaultTimeout(10000);
      this.context.on("page", (page) => this._trackPage(page));
      this.page = await this.context.newPage();
    } catch (err) {
      await browser.close().catch(() => {});
      this.context = null;
      this.page = null;
      throw err;
    }
    this.browser = browser;
    this.navigationHistory = [];
    this.generation++;
    browser.on("disconnected", () => {
      if (this.browser !== browser) return;
      this.revision++;
      this._forget();
      this.onState("crashed");
    });
    this._sessionSaveInterval = setInterval(() => this.saveSessionState(), 60000);
    this.onState("ready");
    this._scheduleFrame(0);
  }

  async _newContext(browser, options) {
    if (!fs.existsSync(this.sessionFile)) return browser.newContext(options);
    try {
      return await browser.newContext({ ...options, storageState: this.sessionFile });
    } catch (err) {
      console.warn("[Browser] The saved session could not be read and was set aside:", err.message);
      quarantine(this.sessionFile);
      return browser.newContext(options);
    }
  }

  _forget() {
    clearInterval(this._sessionSaveInterval);
    this.browser = null;
    this.context = null;
    this.page = null;
    this._login = null;
  }

  async saveSessionState() {
    const { context } = this;
    if (!context) return;
    try {
      const state = JSON.stringify(await context.storageState());
      // A slow save must not overwrite what a later browser saved or the user cleared.
      if (this.context === context) writeFileAtomic(this.sessionFile, state);
    } catch (err) {
      console.warn("[Browser] Failed to save session state:", err.message);
    }
  }

  async close({ keepSession = true } = {}) {
    if (keepSession) await this.saveSessionState();
    const browser = this.browser;
    this._forget();
    if (browser) await browser.close();
  }

  // Cookies and site logins survive a restart unless clearSession is set.
  async restart({ clearSession = false } = {}) {
    return this.exclusive(async () => {
      await this.close({ keepSession: !clearSession });
      if (clearSession) fs.rmSync(this.sessionFile, { force: true });
      await this.launch();
    });
  }

  // ─── Tabs ──────────────────────────────────────────────────────────

  _trackPage(page) {
    const refreshTitle = () => page.title().then((title) => this._titles.set(page, title)).catch(() => {});
    page.on("domcontentloaded", refreshTitle);
    page.on("load", refreshTitle);
    page.on("crash", () => this._pageCrashed(page));
    page.on("framenavigated", (frame) => {
      if (frame !== page.mainFrame() || !this._detoured.has(page)) return;
      if (frame.url() !== EMPTY_PAGE) this._detoured.set(page, frame.url());
      else if (!this._detour) this._skipEmptyPage(page).catch(() => {});
    });
    page.on("close", async () => {
      if (page !== this.page || !this.context) return;
      const open = this._usablePages();
      try {
        this.page = open.at(-1) || (await this.context.newPage());
      } catch { /* the whole browser is closing */ }
    });
  }

  _usablePages() {
    return this.context?.pages().filter((p) => !p.isClosed() && !this._crashed.has(p)) ?? [];
  }

  // A site's Back and Forward buttons skip the empty page that _open left in the history.
  async _skipEmptyPage(page) {
    const cameFrom = this._detoured.get(page);
    const session = await this.context.newCDPSession(page);
    const { currentIndex, entries } = await session.send("Page.getNavigationHistory");
    await session.detach();
    const isForward = entries[currentIndex - 1]?.url === cameFrom && entries[currentIndex + 1]?.url !== cameFrom;
    await (isForward ? page.goForward({ timeout: 5000 }) : page.goBack({ timeout: 5000 }));
  }

  // A crashed page can't be used again. Other tabs stay open. Without any, the browser is
  // closed: the app offers a restart, and an agent at work opens a fresh one by itself.
  async _pageCrashed(page) {
    this._crashed.add(page);
    if (page === this.page) this.revision++; // a plan made for this page must not run on another
    const others = this._usablePages();
    if (others.length > 0) {
      if (page === this.page) this.page = others.at(-1);
      await Promise.race([page.close().catch(() => {}), sleep(2000)]);
      // One crash can take several tabs with it. The last one reports it.
      if (this._usablePages().length > 0) this.onState("tab_crashed");
      return;
    }
    if (page !== this.page) return;
    // Saving can stall on a dead page, so it gets two seconds.
    await Promise.race([this.saveSessionState(), sleep(2000)]);
    if (page !== this.page) return;
    await this.close({ keepSession: false }).catch(() => {});
    if (!this.browser) this.onState("crashed"); // unless the agent already opened a fresh one
  }

  async _activate(page) {
    this.page = page;
    await page.bringToFront();
  }

  async _switchTab({ tab, index }) {
    const pages = this._usablePages();
    if (tab === "close") {
      if (pages.length <= 1) return "Cannot close the only tab";
      const closing = this.page;
      await this._activate(pages.filter((p) => p !== closing).at(-1));
      await closing.close();
      return `Closed tab, now on: ${this.getUrl()}`;
    }
    const target = tab === "main" ? pages[0] : Number.isInteger(index) ? pages[index] : pages.at(-1);
    if (!target) throw new Error("That tab is no longer open");
    await this._activate(target);
    return `Switched to tab: ${this.getUrl()}`;
  }

  getUrl() {
    return this.page?.url() || "about:blank";
  }

  async _goto(address) {
    try {
      return await this._open(address);
    } catch (err) {
      if (this.engine !== "blood" || !err.message.includes("ERR_BLOCKED_BY_CLIENT")) throw err;
      throw new Error("Blood Browser blocked this address. If it's on this computer or your local network, set BLOOD_PRIVATE_NETWORKS=on in backend/.env and start SurfAgent again.");
    }
  }

  // Blood Browser can scramble or stall a page that is opened while the last one is
  // still loading. Passing through an empty page ends the old one first. (Replacing the
  // empty page with location.replace would lose the site's strict cookies.)
  async _open(address) {
    const page = this.page;
    const options = { waitUntil: "domcontentloaded", timeout: 15000 };
    const [current, target] = [page.url(), address].map((url) => url.split("#")[0]);
    const isJump = current === target && address.includes("#");
    if (this.engine !== "blood" || current === EMPTY_PAGE || isJump) return page.goto(address, options);
    this._detour = true; // the live view keeps the last page instead of flashing an empty one
    try {
      await page.goto(EMPTY_PAGE, options);
      this._detoured.set(page, current);
      return await page.goto(address, options);
    } catch (err) {
      if (page.url() === EMPTY_PAGE) await page.goBack({ ...options, timeout: 5000 }).catch(() => {});
      throw err;
    } finally {
      this._detour = false;
    }
  }

  // ─── Frames ────────────────────────────────────────────────────────

  // One capture loop serves every client. The next capture is scheduled only
  // after the current one finishes, so captures never overlap.
  startStreaming(onFrame) {
    this._onFrame = onFrame;
    this._scheduleFrame(0);
  }

  stopStreaming() {
    this._onFrame = null;
    clearTimeout(this._frameTimer);
    this._frameTimer = null;
  }

  _scheduleFrame(ms) {
    if (!this._onFrame || this._capturing) return;
    clearTimeout(this._frameTimer);
    this._frameTimer = setTimeout(async () => {
      this._capturing = true;
      const frame = await this.captureFrame();
      this._capturing = false;
      if (frame) this._onFrame?.(frame);
      this._scheduleFrame(FRAME_INTERVAL_MS);
    }, ms);
  }

  async captureFrame() {
    const page = this.page;
    const generation = this.generation;
    if (!page || this._detour) return null;
    try {
      const elements = await page.evaluate(visibleTargets);
      const buffer = await page.screenshot({ type: "jpeg", quality: 70, scale: "css" });
      if (page !== this.page || generation !== this.generation || this._detour) return null;
      const pages = this._usablePages();
      return {
        image: buffer.toString("base64"),
        url: page.url(),
        generation,
        elements,
        tabs: pages.map((p) => ({ title: this._titles.get(p) || p.url(), url: p.url() })),
        activeTabIndex: pages.indexOf(page),
      };
    } catch {
      return null;
    }
  }

  // Screenshot for the model, with secret fields covered.
  async captureForModel() {
    if (!this.page) return null;
    try {
      const buffer = await this.page.screenshot({
        type: "jpeg", quality: 70, scale: "css", mask: [this.page.locator(SECRET_FIELDS)],
      });
      return buffer.toString("base64");
    } catch {
      return null;
    }
  }

  // ─── Secrets ───────────────────────────────────────────────────────

  redact(text) {
    let clean = String(text);
    for (const secret of this._secrets) clean = clean.replaceAll(secret, "[hidden]");
    return clean;
  }

  // ─── Serialized page work ──────────────────────────────────────────

  exclusive(work) {
    const result = this._queue.then(work);
    this._queue = result.catch(() => {});
    return result;
  }

  // Resolves once work already queued on the page has finished.
  settled() {
    return this._queue;
  }

  _pause(ms) {
    return sleep(ms, undefined, { signal: this._signal });
  }

  async manual(input) {
    return this.exclusive(async () => {
      if (!this.page) await this.launch();
      this.revision++;
      switch (input.action) {
        case "navigate": return this._goto(toHttpUrl(input.url));
        case "click": return this.page.mouse.click(input.x, input.y);
        case "scroll":
          // The part of the page under the pointer is the part that scrolls.
          if (input.x !== undefined && input.y !== undefined) await this.page.mouse.move(input.x, input.y);
          return this.page.mouse.wheel(0, input.deltaY);
        case "type": return this.page.keyboard.type(input.text);
        case "press": return this.page.keyboard.press(input.key);
        case "switch_tab": return this._switchTab({ index: input.index });
      }
    });
  }

  // ─── Blocker detection ─────────────────────────────────────────────

  // Returns null for a clear page, a blocker, or { type: "check_failed" } when the
  // page could not be inspected. A failed check is never reported as clear.
  async detectBlockers() {
    try {
      // The agent looks at the page before it acts, so this is where a crashed browser comes back.
      if (!this.page) await this.exclusive(async () => { if (!this.page) await this.launch(); });
    } catch (err) {
      return { type: "check_failed", signal: err.message };
    }
    const url = this.getUrl().toLowerCase();
    if (url.includes("/sorry/") || /[?&]captcha/.test(url) || url.includes("/challenge/")) {
      return { type: "captcha", signal: "The address is a verification page", needsTakeover: true };
    }
    try {
      return await this.page.evaluate(({ blockers, maxLength }) => {
        for (const widget of document.querySelectorAll(".g-recaptcha, .h-captcha, .cf-turnstile")) {
          const rect = widget.getBoundingClientRect();
          const style = getComputedStyle(widget);
          if (rect.width > 30 && rect.height > 30 && style.display !== "none" && style.visibility !== "hidden") {
            return { type: "captcha", signal: "Visible CAPTCHA", needsTakeover: true };
          }
        }
        const body = `${document.title}\n${document.body?.innerText || ""}`.toLowerCase();
        if (body.length > maxLength) return null;
        for (const [type, signals] of Object.entries(blockers)) {
          const signal = signals.find((s) => body.includes(s));
          if (signal) return { type, signal, needsTakeover: true };
        }
        return null;
      }, { blockers: USER_BLOCKERS, maxLength: INTERSTITIAL_LENGTH });
    } catch (err) {
      return { type: "check_failed", signal: err.message.split("\n")[0] };
    }
  }

  // ─── Login forms ───────────────────────────────────────────────────

  // Finds a visible sign-in form and tags its fields so they can be filled by ID.
  async detectLoginForm() {
    if (!this.page) return null;
    const id = crypto.randomUUID();
    let form;
    try {
      form = await this.page.evaluate(markLoginFields, id);
    } catch {
      return null;
    }
    if (!form) return null;
    this._login = { id, page: this.page, origin: normalizeOrigin(this.getUrl()), fields: form.fields };
    return { id, origin: this._login.origin, url: this.getUrl(), fields: form.fields };
  }

  // Fills and submits the exact form that was detected. Multi-step sites show the
  // next step as a new form, which the agent detects again.
  async fillLogin(loginId, values) {
    return this.exclusive(async () => {
      const login = this._login;
      if (!login || login.id !== loginId || login.page !== this.page) throw new Error("That sign-in form is no longer open.");
      if (normalizeOrigin(this.getUrl()) !== login.origin) throw new Error("The page moved to a different site, so nothing was filled in.");
      this.revision++;
      for (const field of login.fields) {
        const value = values[field.id];
        if (!value) {
          if (field.required) throw new Error(`"${field.label}" is required.`);
          continue;
        }
        if (field.kind !== "username" && value.length >= 4) this._secrets.add(value);
        await this.page.locator(`[data-surfagent-field="${field.id}"]`).fill(value, { timeout: 5000 });
      }
      const submit = this.page.locator(`[data-surfagent-submit="${login.id}"]`);
      if (await submit.count()) await submit.click({ timeout: 5000 });
      else await this.page.locator(`[data-surfagent-field="${login.fields.at(-1).id}"]`).press("Enter", { timeout: 5000 });
      this._login = null;
      await this.page.waitForLoadState("networkidle", { timeout: 5000 }).catch(() => {});
    });
  }

  // Detect redirect loops
  checkRedirectLoop() {
    if (this.navigationHistory.length < 4) return false;
    const last4 = this.navigationHistory.slice(-4);
    // If the last 4 URLs alternate between 2 values, it's a loop
    if (last4[0] === last4[2] && last4[1] === last4[3] && last4[0] !== last4[1]) {
      return true;
    }
    // If last 3 are identical
    if (last4[1] === last4[2] && last4[2] === last4[3]) {
      return true;
    }
    return false;
  }

  trackNavigation() {
    const url = this.getUrl();
    this.navigationHistory.push(url);
    if (this.navigationHistory.length > this.maxHistoryLen) {
      this.navigationHistory.shift();
    }
  }

  // ─── Smart action execution with auto-recovery ─────────────────────

  // Describes what an action would hit, so approval is based on the real element
  // rather than the model's wording. The handle keeps execution on that element.
  async inspect(action) {
    const params = action.params || {};
    if (!this.page) return null;
    if (action.type === "goto") {
      const url = new URL(toHttpUrl(params.url));
      return { kind: "navigate", label: url.href, path: url.pathname, url: this.getUrl() };
    }
    let handle = null;
    if (action.type === "click") {
      handle = await this._resolveClick(params);
    } else if (action.type === "type" || action.type === "type_slowly") {
      const field = this._field(params);
      if (field) handle = await field.elementHandle({ timeout: 4000 });
      else handle = await this._focused();
    } else if (action.type === "select_option" && params.selector) {
      handle = await this.page.locator(params.selector).first().elementHandle({ timeout: 4000 });
    } else if (action.type === "press" && /(^|\+)(Enter|NumpadEnter|Space| )$/i.test(params.key)) {
      handle = await this._focused();
    }
    if (!handle) return null;
    const details = await handle.evaluate(describeTarget, {
      byKey: action.type === "press" || (action.type.startsWith("type") && /[\r\n]/.test(params.text)),
      isClick: action.type === "click",
      isPress: action.type === "press",
    });
    return { kind: action.type, url: this.getUrl(), handle, ...details };
  }

  async _focused() {
    const handle = await this.page.evaluateHandle(() => document.activeElement);
    return handle.asElement();
  }

  async execute(action, { target, signal } = {}) {
    return this.exclusive(async () => {
      signal?.throwIfAborted();
      if (!this.page) await this.launch();
      this._signal = signal;
      const page = this.page;
      const stopLoading = async () => {
        const session = await page.context().newCDPSession(page);
        await session.send("Page.stopLoading");
        await session.detach();
      };
      const onAbort = () => stopLoading().catch(() => {});
      signal?.addEventListener("abort", onAbort, { once: true });
      let timer;
      try {
        const timeout = new Promise((_, reject) => {
          timer = setTimeout(() => reject(new Error(`Action "${action.type}" timed out after 60s`)), ACTION_TIMEOUT_MS);
        });
        const work = this._perform(action, target);
        work.catch(() => {});
        return await Promise.race([work, timeout]).catch(async (err) => {
          // Closing the tab ends the stuck work, so it cannot act on the page later.
          if (/timed out after 60s/.test(err.message)) await page.close().catch(() => {});
          throw err;
        });
      } finally {
        clearTimeout(timer);
        signal?.removeEventListener("abort", onAbort);
        this._signal = undefined;
      }
    });
  }

  async _perform({ type, params = {} }, target) {
    switch (type) {
      case "goto": {
        const url = toHttpUrl(params.url);
        await this._goto(url);
        this.trackNavigation();
        if (this.checkRedirectLoop()) {
          throw new Error("Redirect loop detected — the page keeps bouncing between URLs");
        }
        return `Navigated to ${url}`;
      }

      case "click": {
        return await this._click(params, target);
      }

      case "type": {
        return await this._type(params, target);
      }

      case "press": {
        await this.page.keyboard.press(params.key);
        return `Pressed key "${params.key}"`;
      }

      case "scroll": {
        const direction = params.direction || "down";
        const amount = params.amount || 500;
        const delta = direction === "down" ? amount : -amount;
        await this.page.mouse.wheel(0, delta);
        await this._pause(150);
        return `Scrolled ${direction} by ${amount}px`;
      }

      case "wait": {
        const ms = Math.min(Math.max(params.ms || 1000, 0), 10000);
        await this._pause(ms);
        return `Waited ${ms}ms`;
      }

      case "wait_for_network": {
        // Smart wait — waits for network to be idle instead of fixed delay
        try {
          await this.page.waitForLoadState("networkidle", { timeout: params.timeout || 5000 });
        } catch { /* timeout is ok */ }
        return "Waited for network idle";
      }

      case "hover": {
        // Hover to reveal hidden menus, tooltips, dropdowns
        return await this._smartHover(params);
      }

      case "type_slowly": {
        // Type character by character with delay for typeahead/autocomplete
        return await this._typeSlowly(params, target);
      }

      case "select_option": {
        // Select an option from a <select> dropdown or custom dropdown
        return await this._selectOption(params);
      }

      case "switch_tab": {
        return await this._switchTab(params);
      }

      case "set_viewport": {
        const width = params.width || 1280;
        const height = params.height || 800;
        await this.page.setViewportSize({ width, height });
        return `Viewport set to ${width}x${height}`;
      }

      case "dismiss_overlay": {
        return await this._dismissOverlay();
      }

      case "check_validation": {
        // Check for form validation errors on the page
        return await this._checkValidation();
      }

      default:
        throw new Error(`Unknown action type: ${type}`);
    }
  }

  // Find a visible locator — filters out hidden/display:none elements
  _visibleLocator(baseLocator) {
    return baseLocator.locator("visible=true").first();
  }

  async _resolveClick({ selector, text }) {
    const candidates = selector
      ? [this.page.locator(selector)]
      : [
          this.page.getByRole("button", { name: text }),
          this.page.getByRole("link", { name: text }),
          this.page.getByText(text, { exact: false }),
          this.page.getByLabel(text),
          this.page.getByTitle(text),
        ];
    for (const candidate of candidates) {
      const element = this._visibleLocator(candidate);
      if (await element.isVisible().catch(() => false)) return element.elementHandle({ timeout: 2000 });
    }
    throw new Error(`Nothing visible matches "${selector || text}"`);
  }

  async _click(params, target) {
    const handle = target?.handle || (await this._resolveClick(params));
    await handle.scrollIntoViewIfNeeded({ timeout: 2000 }).catch(() => {});
    try {
      await handle.click({ timeout: 4000 });
    } catch (err) {
      if (!/intercepts pointer events|would receive/i.test(err.message)) throw err;
      await this._dismissOverlay();
      await handle.click({ timeout: 4000 });
    }
    return `Clicked on "${params.selector || params.text}"`;
  }

  _field({ selector, label, placeholder }) {
    if (selector) return this._visibleLocator(this.page.locator(selector));
    if (label) return this.page.getByLabel(label).first();
    if (placeholder) return this.page.getByPlaceholder(placeholder).first();
    return null;
  }

  async _type(params, target) {
    const name = params.selector || params.placeholder || params.label || "the focused field";
    if (target?.secret && params.text.length >= 4) this._secrets.add(params.text);
    if (this._field(params)) await target.handle.fill(params.text, { timeout: 4000 });
    else await this.page.keyboard.type(params.text);
    return `Typed into ${name}`;
  }

  // Hover to reveal hidden menus, tooltips, dropdowns
  async _smartHover(params) {
    let el;
    if (params.selector) {
      el = this._visibleLocator(this.page.locator(params.selector));
    } else if (params.text) {
      el = this._visibleLocator(this.page.getByText(params.text, { exact: false }));
      if (!(await el.isVisible().catch(() => false))) {
        el = this._visibleLocator(this.page.getByRole("menuitem", { name: params.text }));
      }
    } else {
      throw new Error("Hover requires selector or text");
    }
    await el.hover({ timeout: 5000 });
    await this._pause(300); // menus often open on a short hover delay
    return `Hovered on "${params.selector || params.text}"`;
  }

  // Type slowly for typeahead/autocomplete inputs
  async _typeSlowly(params, target) {
    if (target?.secret && params.text.length >= 4) this._secrets.add(params.text);
    if (this._field(params)) {
      await target.handle.click({ timeout: 3000 });
      await target.handle.fill("", { timeout: 2000 });
    }
    for (const char of params.text) {
      await this.page.keyboard.type(char);
      await this._pause(80);
    }
    await this.page.locator('[role="listbox"], [role="option"]').first().waitFor({ state: "visible", timeout: 1000 }).catch(() => {});
    return "Typed slowly for suggestions";
  }

  // Select option from <select> or custom dropdown
  async _selectOption(params) {
    const { selector, text, value } = params;

    // Strategy 1: native <select> element
    if (selector) {
      const el = this.page.locator(selector).first();
      const tag = await el.evaluate((e) => e.tagName.toLowerCase()).catch(() => "");
      if (tag === "select") {
        if (value) await el.selectOption({ value }, { timeout: 3000 });
        else if (text) await el.selectOption({ label: text }, { timeout: 3000 });
        return `Selected "${text || value}" from ${selector}`;
      }
    }

    // Strategy 2: custom dropdown — click to open, then click option
    if (selector) {
      await this.page.click(selector, { timeout: 3000 });
    } else if (text) {
      // Try to find dropdown trigger near the label
      const trigger = this._visibleLocator(this.page.locator(`[class*="select"], [class*="dropdown"], [role="combobox"], [role="listbox"]`));
      if (await trigger.isVisible().catch(() => false)) {
        await trigger.click({ timeout: 3000 });
      }
    }

    await this.page.getByRole("option").first().waitFor({ state: "visible", timeout: 1000 }).catch(() => {});

    // Click the option
    if (text) {
      // Try role=option first (accessible dropdowns)
      const option = this._visibleLocator(this.page.getByRole("option", { name: text }));
      if (await option.isVisible().catch(() => false)) {
        await option.click({ timeout: 3000 });
        return `Selected option "${text}"`;
      }
      // Fallback: click by text in the dropdown list
      const listItem = this._visibleLocator(this.page.getByText(text, { exact: false }));
      if (await listItem.isVisible().catch(() => false)) {
        await listItem.click({ timeout: 3000 });
        return `Selected "${text}" from dropdown`;
      }
    }

    throw new Error(`Option "${text || value}" was not found`);
  }

  // Check for form validation errors
  async _checkValidation() {
    const result = await this.page.evaluate(() => {
      const errors = [];

      // Check for HTML5 validation
      document.querySelectorAll("input, textarea, select").forEach((el) => {
        if (!el.checkValidity()) {
          const name = el.name || el.id || el.placeholder || el.type;
          errors.push({ field: name, message: el.validationMessage });
        }
      });

      // Check for visible error messages in the DOM
      const errorSelectors = [
        '[class*="error"]', '[class*="invalid"]', '[class*="validation"]',
        '[role="alert"]', '.field-error', '.form-error', '.error-message',
        '[aria-invalid="true"]',
      ];
      document.querySelectorAll(errorSelectors.join(", ")).forEach((el) => {
        const text = el.textContent?.trim();
        const rect = el.getBoundingClientRect();
        if (text && rect.height > 0 && text.length < 200) {
          errors.push({ field: "visible", message: text });
        }
      });

      return errors.length > 0 ? errors : null;
    });

    if (result) {
      return `Validation errors found: ${result.map((e) => `${e.field}: ${e.message}`).join("; ")}`;
    }
    return "No validation errors";
  }

  // Try to dismiss overlays, modals, cookie banners
  // Only touches controls inside something that looks like an overlay, and never
  // one that agrees to anything beyond cookies.
  async _dismissOverlay() {
    const dismissed = await this.page.evaluate(() => {
      const visible = (el) => { const r = el.getBoundingClientRect(); return r.width > 0 && r.height > 0; };
      const overlays = [...document.querySelectorAll(
        '[role="dialog"], [aria-modal="true"], [class*="overlay"], [class*="modal"], [class*="popup"], [class*="banner"], [class*="cookie"], [id*="cookie"], [id*="consent"]'
      )].filter(visible);
      const dismiss = /^(close|dismiss|no,? thanks|maybe later|not now|got it|reject( all)?|decline( all)?|skip|×|✕)$/i;
      const cookies = /^(accept( all)?( cookies)?|allow all( cookies)?)$/i;
      for (const overlay of overlays) {
        const about = overlay.innerText || "";
        for (const button of overlay.querySelectorAll('button, a, [role="button"]')) {
          const label = (button.getAttribute("aria-label") || button.innerText || "").trim();
          if (!visible(button)) continue;
          if (dismiss.test(label) || (/cookie/i.test(about) && cookies.test(label))) {
            button.click();
            return `Clicked "${label}"`;
          }
        }
      }
      return null;
    });
    return dismissed || "No overlay found to dismiss";
  }

  // ─── Rich page content for LLM — perception layer ──────────────────

  // Capture a snapshot for state change detection
  async captureState() {
    return { url: this.getUrl(), title: (await this.page?.title().catch(() => "")) || "" };
  }

  // Accessibility outline of controls and headings, without field contents.
  async getAccessibilitySnapshot() {
    const snapshot = await this.page.locator("body").ariaSnapshot({ timeout: 3000 }).catch(() => "");
    const wanted = /^- '?(link|button|textbox|searchbox|combobox|checkbox|radio|menuitem|tab|option|switch|slider|spinbutton|heading)\b/;
    const editable = /^(- '?(?:textbox|searchbox|combobox|spinbutton)(?: "(?:[^"\\]|\\.)*")?(?: \[[^\]]*\])*).*$/;
    return snapshot
      .split("\n")
      .map((line) => line.trim())
      .filter((line) => wanted.test(line))
      .map((line) => line.replace(editable, "$1").slice(2, 160))
      .slice(0, 80);
  }

  // Compact page description for the model: `btn "Sign In" [submit,req]` instead of
  // full markup. Field contents are reported only as "filled", never as values.
  // Schema: t title, u URL, pt page type, h headings, el on-screen controls, off
  // off-screen controls, sel select options, txt readable text, err visible errors.
  async getPageContent() {
    if (!this.page) return "";
    try {
      const page = await this.page.evaluate(() => {
        function isVis(el) {
          if (!el) return false;
          const s = window.getComputedStyle(el);
          if (s.display === "none" || s.visibility === "hidden" || s.opacity === "0") return false;
          if (el.offsetParent === null && s.position !== "fixed" && s.position !== "sticky") return false;
          const r = el.getBoundingClientRect();
          return r.width > 0 && r.height > 0;
        }

        // Compressed tag shorthand
        const TAG_MAP = { button: "btn", a: "link", input: "in", textarea: "txt", select: "sel" };

        const onscreen = [];
        const offscreen = [];
        const seen = new Set(); // Dedup

        document.querySelectorAll(
          "a,button,input,textarea,select,[role='button'],[role='link'],[role='tab'],[role='menuitem'],[role='combobox'],[contenteditable='true']"
        ).forEach((el) => {
          const tag = el.tagName.toLowerCase();
          const type = el.getAttribute("type") || "";
          if (type === "hidden" || !isVis(el)) return;

          const text = (el.getAttribute("aria-label") || (tag === "textarea" ? "" : el.textContent?.trim()) || "").slice(0, 60);
          const ph = el.getAttribute("placeholder") || "";
          const name = el.getAttribute("name") || "";
          const role = el.getAttribute("role") || "";
          const href = el.getAttribute("href") || "";
          const filled = (tag === "input" || tag === "textarea") && Boolean(el.value) && !["checkbox", "radio", "submit", "button"].includes(type);
          const rect = el.getBoundingClientRect();
          const isOff = rect.bottom < 0 || rect.top > window.innerHeight;

          // Build compact label: best identifier for this element
          const label = text || ph || name || type || tag;
          if (!label || label.length < 1) return;

          // Build compressed descriptor
          const short = TAG_MAP[tag] || role || tag;
          const flags = [];
          if (type && type !== "text") flags.push(type);
          if (el.hasAttribute("disabled") || el.getAttribute("aria-disabled") === "true") flags.push("off");
          if (el.hasAttribute("required") || el.getAttribute("aria-required") === "true") flags.push("req");
          if (el.checked) flags.push("chk");
          if (filled) flags.push("filled");
          if (href && tag === "a") flags.push(href.slice(0, 50));

          let desc = `${short} "${label}"`;
          if (flags.length > 0) desc += ` [${flags.join(",")}]`;

          // Dedup
          if (seen.has(desc)) return;
          seen.add(desc);

          if (isOff) {
            offscreen.push(desc);
          } else {
            onscreen.push(desc);
          }
        });

        // Select options — compressed
        const sels = [];
        document.querySelectorAll("select").forEach((sel) => {
          if (!isVis(sel)) return;
          const n = sel.name || sel.id || "";
          const opts = Array.from(sel.options).map((o) => o.text.trim()).slice(0, 8);
          if (opts.length > 0) sels.push(`${n}=[${opts.join("|")}] cur="${sel.value}"`);
        });

        // Page metadata — compressed
        const title = document.title;
        const url = window.location.href;
        const bodyText = document.body?.innerText?.toLowerCase() || "";
        const h = Array.from(document.querySelectorAll("h1,h2,h3")).map((e) => e.textContent?.trim()).filter(Boolean).slice(0, 6);
        const mainEl = document.querySelector("main,[role='main'],#content,.content,article");
        const vis = (mainEl || document.body)?.innerText?.slice(0, 250) || "";

        // Readable main-content text — paragraphs/headings/list items from the primary
        // content region, so the model can actually read & summarize prose. Interactive-
        // element extraction alone misses article bodies (the text-only failure mode).
        const readableText = () => {
          const pick = (root) => {
            if (!root) return "";
            const parts = [];
            const seenTx = new Set();
            let total = 0;
            for (const n of root.querySelectorAll("h1, h2, h3, p, li, blockquote")) {
              const tx = (n.innerText || "").replace(/\s+/g, " ").trim();
              if (tx.length < 2 || seenTx.has(tx)) continue;
              seenTx.add(tx);
              parts.push(tx);
              total += tx.length + 1;
              if (total > 3000) break;
            }
            return parts.join("\n").slice(0, 3000);
          };
          const root =
            document.querySelector("#mw-content-text .mw-parser-output") || // Wikipedia article body
            document.querySelector("article, [role='main'], main, #content, .content, #search, #rso, #center_col") || // articles + search/results pages
            document.body;
          let out = pick(root);
          // Sparse main region (e.g. results in nested divs) → scan the whole page so
          // headlines/list items are still captured for text-only models.
          if (out.length < 200) out = pick(document.body);
          return out;
        };
        const txt = readableText();

        // Page type detection — single char codes
        let pt = "?";
        const ul = url.toLowerCase();
        if (ul.includes("/search") || ul.includes("?q=")) pt = "S"; // Search
        else if (ul.includes("/login") || ul.includes("/signin")) pt = "L"; // Login
        else if (ul.includes("/cart") || ul.includes("/checkout")) pt = "C"; // Checkout
        else if (ul.includes("/job") || ul.includes("/career")) pt = "J"; // Job
        else if (ul.includes("/apply")) pt = "A"; // Application
        else if (document.querySelector("form")) pt = "F"; // Form

        // Flags — compact binary-style
        const fl = [];
        if (document.querySelector('[class*="loading"],[aria-busy="true"],.skeleton')) fl.push("loading");
        if (document.querySelector('[class*="overlay"][style*="display: block"],[class*="modal"][style*="display: block"]')) fl.push("overlay");

        // Validation errors
        const errs = [];
        document.querySelectorAll('[class*="error"],[role="alert"],[aria-invalid="true"]').forEach((el) => {
          const t = el.textContent?.trim();
          if (t && el.getBoundingClientRect().height > 0 && t.length < 100) errs.push(t);
        });

        // Auth type
        let auth = null;
        if (bodyText.includes("continue with google") || bodyText.includes("sign in with google")) auth = "oauth";
        else if (bodyText.includes("otp") || bodyText.includes("verification code")) auth = "otp";
        else if (bodyText.includes("magic link")) auth = "magic";

        // Payment iframe
        const pay = Array.from(document.querySelectorAll("iframe")).some((f) =>
          /stripe|razorpay|paypal|braintree/i.test(f.src || ""));

        const step = bodyText.match(/step\s+(\d+)\s+of\s+(\d+)/i);

        return {
            t: title, u: url, pt, h,
            el: onscreen.slice(0, 80),
            off: offscreen.slice(0, 20),
            sel: sels,
            vis: vis.slice(0, 200),
            txt,
            fl,
            err: errs.slice(0, 3),
            auth, pay,
            step: step ? [+step[1], +step[2]] : null,
            scroll: Math.round(window.scrollY),
            ph: document.body.scrollHeight,
            vh: window.innerHeight,
        };
      });
      
      page.tabs = this.context.pages().length;
      page.a11y = await this.getAccessibilitySnapshot();
      return this.redact(JSON.stringify(page));
    } catch (err) {
      return JSON.stringify({ t: "", u: this.getUrl(), pt: "?", h: [], el: [], err: [`Page could not be read: ${err.message.split("\n")[0]}`] });
    }
  }
}

// ─── Functions that run inside the page ──────────────────────────────

function visibleTargets() {
  const targets = [];
  for (const el of document.querySelectorAll("a,button,input,textarea,select,[role='button'],[role='link'],[role='tab'],[role='menuitem'],[role='combobox'],[contenteditable='true']")) {
    if (targets.length >= 80) break;
    const rect = el.getBoundingClientRect();
    if (rect.width < 1 || rect.height < 1 || rect.bottom < 0 || rect.right < 0 || rect.top > innerHeight || rect.left > innerWidth) continue;
    if (getComputedStyle(el).visibility === "hidden") continue;
    const text = el.getAttribute("aria-label") || el.getAttribute("placeholder") || (el.matches("input,textarea,select") ? el.name : el.innerText) || el.tagName.toLowerCase();
    targets.push({ text: text.trim().slice(0, 60), bbox: { x: rect.x, y: rect.y, width: rect.width, height: rect.height } });
  }
  return targets;
}

function describeTarget(node, { byKey, isClick, isPress }) {
  const control = node.closest('button, a, input, select, textarea, label, [role="button"], [role="link"], [role="menuitem"]') || node;
  const form = control.form || control.closest("form");
  const isSubmitter = control.matches('button:not([type]), button[type="submit"], input[type="submit"], input[type="image"]');
  const isTextArea = control.matches("textarea, [contenteditable]");
  const submits = Boolean(form) && ((isClick && isSubmitter) || (byKey && !isTextArea));
  const submitter = byKey && form && !isSubmitter
    ? form.querySelector('button:not([type]), button[type="submit"], input[type="submit"]')
    : control;
  const name = (el) => (el?.getAttribute("aria-label") || (el?.matches("input[type=submit],input[type=button]") ? el.value : el?.innerText) || el?.getAttribute("title") || "").replace(/\s+/g, " ").trim().slice(0, 120);
  const acts = isClick || (byKey && !isTextArea);
  const method = (form?.getAttribute("method") || "").toLowerCase();
  return {
    label: acts ? name(submitter) : "",
    // Enter in a message box usually sends it.
    mayPost: isPress && isTextArea && (!form || method === "post"),
    hook: acts ? [submitter?.id, submitter?.getAttribute("name"), submitter?.getAttribute("data-testid"), submitter?.getAttribute("class")].filter(Boolean).join(" ").slice(0, 300) : "",
    submits,
    method,
    hasPassword: Boolean(form?.querySelector('input[type="password"]')),
    paymentForm: Boolean(form?.querySelector('[autocomplete^="cc-"], [name*="card" i], iframe[src*="stripe" i]')),
    secret: control.matches('input[type="password"], [autocomplete*="password"], [autocomplete="one-time-code"], [autocomplete^="cc-"]'),
  };
}

function markLoginFields(id) {
  const visible = (el) => {
    const rect = el.getBoundingClientRect();
    const style = getComputedStyle(el);
    return rect.width > 0 && rect.height > 0 && style.display !== "none" && style.visibility !== "hidden";
  };
  const usernameSelector = 'input[type="email"], input[name="email"], input[name="username"], input[name="identifier"], input[name="session_key"], input[autocomplete~="email"], input[autocomplete~="username"]';
  const passwords = [...document.querySelectorAll('input[type="password"]')].filter(visible);
  const usernames = [...document.querySelectorAll(usernameSelector)].filter(visible);
  const anchor = passwords[0] || usernames[0];
  if (!anchor) return null;

  // An email box alone is only a login on a page that is clearly about signing in.
  if (!passwords.length) {
    const isLoginPage = /\/(login|signin|sign-in|sign_in|auth|session|sso)(\/|\?|$)/i.test(location.href);
    const heading = [...document.querySelectorAll("h1, h2, button, [type=submit]")].map((el) => el.innerText || el.value || "").join("\n");
    if (!isLoginPage && !/^(sign in|log in|welcome back)\b/im.test(heading)) return null;
  }
  // New-password fields mean account creation, which the user should do directly.
  if (passwords.length > 1 || passwords[0]?.autocomplete === "new-password") return null;

  const container = anchor.closest("form") || anchor.closest("section, main, [role='main'], [role='dialog']") || document.body;
  document.querySelectorAll("[data-surfagent-field]").forEach((el) => el.removeAttribute("data-surfagent-field"));
  document.querySelectorAll("[data-surfagent-submit]").forEach((el) => el.removeAttribute("data-surfagent-submit"));

  const inputs = [...container.querySelectorAll("input")].filter((el) =>
    visible(el) && !el.disabled && !el.readOnly && ["text", "email", "tel", "number", "password"].includes(el.type));
  const fields = inputs.map((el, index) => {
    const fieldId = `${id}-${index}`;
    el.setAttribute("data-surfagent-field", fieldId);
    let kind = "text";
    if (el.type === "password") kind = "password";
    else if (el.autocomplete === "one-time-code" || /otp|code|2fa|token/i.test(el.name)) kind = "code";
    else if (el.matches(usernameSelector) || (passwords.length && index === 0)) kind = "username";
    if (kind === "password" || kind === "code") el.setAttribute("data-surfagent-secret", "");
    const label = (el.getAttribute("aria-label") || el.labels?.[0]?.innerText || el.placeholder || "").trim().slice(0, 80);
    const fallback = { password: "Password", username: "Email or username", code: "Verification code", text: el.name || "Field" };
    return { id: fieldId, kind, label: label || fallback[kind], required: el.required || kind === "password" || kind === "username" };
  });
  if (!fields.length) return null;
  const buttons = [...container.querySelectorAll('button, input[type="submit"], [role="button"]')].filter(visible);
  const submit = buttons.find((el) => el.type === "submit" && /sign ?in|log ?in|continue|next|submit/i.test(el.innerText || el.value))
    || buttons.find((el) => /^(sign ?in|log ?in|continue|next|submit)$/i.test((el.innerText || el.value || "").trim()))
    || buttons.find((el) => el.type === "submit");
  submit?.setAttribute("data-surfagent-submit", id);
  return { fields };
}
