import { chromium } from "playwright";
import fs from "fs";
import { SESSION_FILE } from "./config.js";

// Blockers that require user intervention — auto-takeover
const USER_BLOCKERS = {
  captcha: [
    "i'm not a robot", "i am not a robot", "recaptcha", "hcaptcha", "captcha",
    "verify you are human", "are you a robot", "bot detection", "unusual traffic",
    "automated queries", "detected unusual traffic", "please verify",
    "security check", "challenge-platform", "cf-turnstile", "px-captcha",
    "verify before submitting",
  ],
  behavioral_detection: [
    "unusual activity detected", "automated traffic suspected",
    "suspicious activity", "please confirm you're human",
  ],
  interaction_required: [
    "move slider", "drag to verify", "press and hold", "slide to unlock",
    "drag the puzzle", "swipe to verify",
  ],
  permission_prompt: [
    "allow location", "allow notifications", "grant permission",
    "enable cookies", "accept cookies",
  ],
  payment_wall: [
    "enter card details", "payment required", "subscribe to continue",
    "upgrade to access", "premium only",
  ],
  ssl_error: [
    "connection not private", "ssl error", "your connection is not private",
    "net::err_cert", "certificate error",
  ],
  proxy_blocked: [
    "proxy detected", "vpn not allowed", "access denied",
    "ip has been blocked", "your ip address",
  ],
  mobile_only: [
    "open on mobile", "scan qr code", "download our app",
    "available on mobile only",
  ],
};

// Blockers the agent can attempt to handle automatically
const AUTO_HANDLE_SIGNALS = {
  element_covered: [
    "element is not clickable at point", "overlay blocking",
    "another element would receive the click",
  ],
  lazy_loaded_content: [
    "load more", "show more", "scroll to load", "infinite scroll",
  ],
  stale_dom: [
    "stale element reference", "detached node", "node is detached",
    "execution context was destroyed",
  ],
  hydration_pending: [
    "hydrating", "__next_data__", "loading shell", "loading...",
  ],
};

export class BrowserManager {
  constructor() {
    this.browser = null;
    this.context = null;
    this.page = null;
    this.screenshotInterval = null;
    this.isHeaded = false;
    this.navigationHistory = [];
    this.maxHistoryLen = 10;
    this._crashed = false;
    this.onCrash = null; // set externally for crash notifications
  }

  _attachCrashListener() {
    if (!this.browser) return;
    this.browser.on("disconnected", () => {
      console.error("[Browser] Browser process disconnected/crashed!");
      this._crashed = true;
      this.browser = null;
      this.context = null;
      this.page = null;
      this.stopStreaming();
      if (this.onCrash) this.onCrash();
    });
  }

  async ensureAlive() {
    if (this._crashed || !this.browser || !this.page) {
      console.log("[Browser] Re-launching after crash...");
      this._crashed = false;
      await this.launch();
    }
  }

  // Shared browser launch
  async _launchBrowser(cookies = [], navigateTo = null) {
    // Headless by default — the live view streams into the SurfAgent UI, so there's
    // no separate desktop browser window. Set HEADLESS=false to pop the real window
    // (useful for debugging via DevTools). Manual control still works via the UI overlay.
    const headless = process.env.HEADLESS !== "false";
    const args = ["--no-sandbox", "--disable-setuid-sandbox", "--disable-blink-features=AutomationControlled"];
    if (!headless) args.push("--start-maximized");

    this.browser = await chromium.launch({ headless, args });

    const contextOptions = {
      // Headless has no window to size to — pin a viewport for consistent screenshots;
      // headed uses the full maximized window.
      viewport: headless ? { width: 1366, height: 800 } : null,
      userAgent: "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36",
    };
    
    if (fs.existsSync(SESSION_FILE)) {
      contextOptions.storageState = SESSION_FILE;
    }

    this.context = await this.browser.newContext(contextOptions);
    
    await this.context.addInitScript(() => {
      Object.defineProperty(navigator, "webdriver", { get: () => false });
    });
    
    if (cookies.length > 0) await this.context.addCookies(cookies);
    this.page = await this.context.newPage();
    this._attachNewTabListener();
    if (navigateTo && navigateTo !== "about:blank") {
      await this.page.goto(navigateTo, { waitUntil: "domcontentloaded", timeout: 15000 }).catch(() => {});
    } else {
      await this.page.goto("about:blank");
    }
    this.isHeaded = process.env.HEADLESS === "false";
    this._crashed = false;
    this._newPages = [];
    this._attachCrashListener();
    
    // Auto-save session state periodically
    this._sessionSaveInterval = setInterval(() => this.saveSessionState(), 60000);
  }

  async saveSessionState() {
    if (this.context) {
      try {
        await this.context.storageState({ path: SESSION_FILE });
      } catch (err) {
        console.warn("[Browser] Failed to save session state:", err.message);
      }
    }
  }

  async launch() {
    if (this.browser) return;
    await this._launchBrowser();
  }

  // Track new tabs/popups opened by target="_blank" or window.open
  _attachNewTabListener() {
    if (!this.context) return;
    this.context.on("page", (newPage) => {
      console.log("[Browser] New tab opened:", newPage.url());
      this._newPages = this._newPages || [];
      this._newPages.push(newPage);
    });
  }

  // Switch to a new tab by index (0 = most recent)
  async switchToNewTab(index = 0) {
    this._newPages = this._newPages || [];
    if (this._newPages.length === 0) return "No new tabs to switch to";
    const idx = Math.min(index, this._newPages.length - 1);
    this.page = this._newPages[idx];
    await this.page.bringToFront();
    return `Switched to new tab: ${this.page.url()}`;
  }

  // Switch back to the original/main tab
  async switchToMainTab() {
    const pages = this.context?.pages() || [];
    if (pages.length > 0) {
      this.page = pages[0];
      await this.page.bringToFront();
      return "Switched to main tab";
    }
    return "No main tab found";
  }

  // Close current tab and switch to previous
  async closeCurrentTab() {
    const pages = this.context?.pages() || [];
    if (pages.length <= 1) return "Cannot close the only tab";
    await this.page.close();
    this.page = pages.find((p) => !p.isClosed()) || pages[0];
    await this.page.bringToFront();
    return `Closed tab, now on: ${this.page.url()}`;
  }

  async getScreenshot() {
    if (!this.page) return null;
    try {
      // JPEG is 3-5x smaller than PNG, much faster to encode and transmit
      const buffer = await this.page.screenshot({ type: "jpeg", quality: 70 });
      
      const pages = this.context?.pages() || [];
      const tabs = [];
      let activeIndex = 0;
      
      for (let i = 0; i < pages.length; i++) {
        const p = pages[i];
        if (p === this.page) activeIndex = i;
        try {
          tabs.push({ title: await p.title().catch(() => "Unknown"), url: p.url() });
        } catch {
          tabs.push({ title: "Closed", url: "" });
        }
      }

      return { image: buffer.toString("base64"), tabs, activeIndex, elements: this.interactiveElements || [] };
    } catch {
      return null;
    }
  }

  getUrl() {
    try {
      return this.page?.url() || "about:blank";
    } catch {
      return "about:blank";
    }
  }

  // Lean JPEG screenshot (base64) for visual grounding — no tab enumeration overhead.
  async captureScreenshotB64() {
    if (!this.page) return null;
    try {
      const buf = await this.page.screenshot({ type: "jpeg", quality: 70 });
      return buf.toString("base64");
    } catch {
      return null;
    }
  }

  startStreaming(callback, intervalMs = 500) {
    this.stopStreaming();
    this.screenshotInterval = setInterval(async () => {
      const data = await this.getScreenshot();
      if (data && data.image) callback({ image: data.image, url: this.getUrl(), tabs: data.tabs, activeTabIndex: data.activeIndex });
    }, intervalMs);
  }

  stopStreaming() {
    if (this.screenshotInterval) {
      clearInterval(this.screenshotInterval);
      this.screenshotInterval = null;
    }
  }

  // ─── Full blocker detection ────────────────────────────────────────

  async detectBlockers() {
    if (!this.page) return null;

    try {
      // 1. Check URL patterns — only specific captcha-dedicated URLs
      const url = this.getUrl().toLowerCase();
      if (url.includes("/sorry/") || url.match(/[?&]captcha/) || url.includes("/challenge/")) {
        return { category: "user", type: "captcha", signal: `URL indicates captcha: ${url.slice(0, 80)}`, needsTakeover: true };
      }

      // 2. Check page title
      const title = await this.page.title().catch(() => "");
      const titleLower = title.toLowerCase();
      if (titleLower.includes("unusual traffic") || titleLower.includes("are you a robot")) {
        return { category: "user", type: "captcha", signal: `Page title: "${title}"`, needsTakeover: true };
      }

      // 3. Check page content — only flag CAPTCHA if it's a VISIBLE challenge, not just a preloaded script
      const result = await this.page.evaluate((userBlockers, autoSignals) => {
        const body = document.body?.innerText?.toLowerCase() || "";

        // Check for VISIBLE CAPTCHA challenges (not preloaded scripts)
        // Only flag if the captcha-related text is in the VISIBLE body text, not just HTML source
        const captchaBodySignals = [
          "i'm not a robot", "i am not a robot", "verify you are human",
          "are you a robot", "unusual traffic", "automated queries",
          "detected unusual traffic", "security check",
        ];
        for (const signal of captchaBodySignals) {
          if (body.includes(signal)) {
            return { category: "user", type: "captcha", signal, needsTakeover: true };
          }
        }

        // Check for VISIBLE captcha widgets (not hidden/preloaded ones)
        const captchaWidgets = document.querySelectorAll(".g-recaptcha, .h-captcha, .cf-turnstile");
        for (const w of captchaWidgets) {
          const rect = w.getBoundingClientRect();
          const style = window.getComputedStyle(w);
          if (rect.width > 30 && rect.height > 30 && style.display !== "none" && style.visibility !== "hidden") {
            return { category: "user", type: "captcha", signal: "Visible CAPTCHA widget", needsTakeover: true };
          }
        }

        // Check other user-intervention blockers (skip captcha signals — handled above)
        for (const [type, signals] of Object.entries(userBlockers)) {
          if (type === "captcha") continue; // Already handled above with stricter checks
          for (const signal of signals) {
            if (body.includes(signal)) {
              return { category: "user", type, signal, needsTakeover: true };
            }
          }
        }

        // File upload
        const fileInputs = document.querySelectorAll('input[type="file"]');
        if (fileInputs.length > 0) {
          const visible = Array.from(fileInputs).some((el) => {
            const rect = el.getBoundingClientRect();
            return rect.width > 0 && rect.height > 0;
          });
          if (visible) {
            return { category: "user", type: "file_upload_required", signal: "visible file upload input", needsTakeover: true };
          }
        }

        // Auto-handleable issues
        for (const [type, signals] of Object.entries(autoSignals)) {
          for (const signal of signals) {
            if (body.includes(signal)) {
              return { category: "auto", type, signal, needsTakeover: false };
            }
          }
        }

        return null;
      }, USER_BLOCKERS, AUTO_HANDLE_SIGNALS);

      return result;
    } catch {
      return null;
    }
  }

  // Backward compat wrapper
  async detectCaptcha() {
    const blocker = await this.detectBlockers();
    return blocker?.needsTakeover || false;
  }

  // Detect login/sign-in forms — supports multi-step login (email-first, then password)
  async detectLoginForm() {
    if (!this.page) return null;
    try {
      return await this.page.evaluate(() => {
        const body = document.body?.innerText?.toLowerCase() || "";
        const url = window.location.href.toLowerCase();

        // SKIP if user is clearly already logged in
        const loggedInSignals = [
          "log out", "sign out", "logout", "signout",
          "my account", "my profile", "my network",
          "start a post", "messaging", "notifications",
          "my courses", "my learning", "dashboard",
        ];
        if (loggedInSignals.some((s) => body.includes(s))) return null;

        // Must be a login-like page (URL or content)
        const urlIsLogin = ["/login", "/signin", "/sign-in", "/sign_in", "/auth", "/session", "/sso", "authmode=login", "authredir"]
          .some((s) => url.includes(s));
        const bodyIsLogin = [
          "forgot password", "forgot your password", "don't have an account",
          "create account", "new to ", "join now", "sign in with",
          "continue with google", "continue with microsoft",
          "log in to", "sign in to", "welcome back",
          "enter your email", "enter your password",
        ].some((s) => body.includes(s));

        if (!urlIsLogin && !bodyIsLogin) return null;

        function isVis(el) {
          const r = el.getBoundingClientRect();
          const s = window.getComputedStyle(el);
          return r.width > 0 && r.height > 0 && s.display !== "none" && s.visibility !== "hidden";
        }

        // Check for password fields first (standard login)
        const pwFields = Array.from(document.querySelectorAll('input[type="password"]')).filter(isVis);

        // Also check for email-only forms (multi-step login — email first, password next)
        const emailFields = Array.from(document.querySelectorAll('input[type="email"], input[name="email"], input[name="username"], input[autocomplete="email"], input[autocomplete="username"]')).filter(isVis);

        if (pwFields.length === 0 && emailFields.length === 0) return null;

        // Find container from password field or email field
        const anchor = pwFields[0] || emailFields[0];
        const container = anchor.closest("form") || anchor.closest("[class*='form'], [class*='login'], [class*='auth'], section, main, [role='main']") || anchor.parentElement?.parentElement?.parentElement;
        if (!container) return null;

        const fields = [];
        const inputs = container.querySelectorAll('input:not([type="hidden"]):not([type="submit"]):not([type="checkbox"]):not([type="radio"]):not([type="button"])');

        for (const inp of inputs) {
          if (!isVis(inp)) continue;
          const type = inp.getAttribute("type") || "text";
          const name = inp.getAttribute("name") || "";
          const placeholder = inp.getAttribute("placeholder") || "";
          const ariaLabel = inp.getAttribute("aria-label") || "";
          const id = inp.getAttribute("id") || "";
          let label = ariaLabel || placeholder || "";
          if (!label) {
            if (id) {
              const lbl = document.querySelector(`label[for="${id}"]`);
              if (lbl) label = lbl.textContent?.trim() || "";
            }
          }
          if (!label) label = name || id || (type === "password" ? "Password" : "Email or username");
          fields.push(label);
        }

        // For email-only forms (no password visible), still return so vault can fill email
        if (fields.length === 0 && emailFields.length > 0) {
          fields.push("Email or username");
        }
        if (fields.length === 0 && pwFields.length > 0) {
          fields.push("Password");
        }

        if (fields.length === 0) return null;
        return { fields, isMultiStep: pwFields.length === 0 && emailFields.length > 0 };
      });
    } catch {
      return null;
    }
  }

  // Fill credentials into the login form — handles multi-step login
  async fillCredentials(creds) {
    if (!this.page) return;

    const credKeys = Object.keys(creds);

    // Determine which value is the password and which is username/email
    // Skip internal keys like _save, _domain, _label
    let passwordValue = null;
    let usernameValue = null;

    for (const key of credKeys) {
      if (key.startsWith("_")) continue;
      const lower = key.toLowerCase();
      if (lower.includes("pass")) {
        passwordValue = creds[key];
      } else {
        usernameValue = creds[key];
      }
    }

    // Strategy 1: Fill password field directly — most reliable anchor point
    if (passwordValue) {
      try {
        const pwField = this._visibleLocator(this.page.locator('input[type="password"]'));
        if (await pwField.isVisible().catch(() => false)) {
          await pwField.fill(passwordValue, { timeout: 3000 });
        }
      } catch { /* try next strategy */ }
    }

    // Strategy 2: Fill username/email field
    if (usernameValue) {
      const filled = await this._tryFillUsername(usernameValue);
      if (!filled) {
        console.log("[Browser] Could not find username field");
      }
    }

    await new Promise((r) => setTimeout(r, 500));

    // Check if password is visible — if yes, fill it and submit
    // If no password visible, this might be a multi-step login (email first)
    const pwVisible = await this._visibleLocator(this.page.locator('input[type="password"]')).isVisible().catch(() => false);

    if (!pwVisible && passwordValue) {
      // Multi-step login — submit email first, wait for password field
      await this._clickSubmitButton();
      // Wait for password field to appear
      try {
        await this.page.waitForSelector('input[type="password"]', { state: "visible", timeout: 5000 });
        await new Promise((r) => setTimeout(r, 500));
        // Now fill password
        const pwField = this._visibleLocator(this.page.locator('input[type="password"]'));
        await pwField.fill(passwordValue, { timeout: 3000 });
        await new Promise((r) => setTimeout(r, 300));
        await this._clickSubmitButton();
      } catch {
        // Password field didn't appear — try Enter
        await this.page.keyboard.press("Enter").catch(() => {});
      }
      return;
    }

    // Standard single-step login — submit
    await this._clickSubmitButton();
  }

  async _clickSubmitButton() {
    // Try submit button
    try {
      const submitBtn = this.page.locator('button[type="submit"], input[type="submit"]').first();
      if (await submitBtn.isVisible().catch(() => false)) {
        await submitBtn.click({ timeout: 3000 });
        return;
      }
    } catch { /* ignore */ }

    // Try sign-in/login/continue buttons
    try {
      const signInTexts = ["sign in", "log in", "login", "submit", "continue", "next"];
      for (const text of signInTexts) {
        const btn = this._visibleLocator(this.page.getByRole("button", { name: new RegExp(text, "i") }));
        if (await btn.isVisible().catch(() => false)) {
          await btn.click({ timeout: 3000 });
          return;
        }
      }
    } catch { /* ignore */ }

    // Fallback: Enter
    try {
      await this.page.keyboard.press("Enter");
    } catch { /* ignore */ }
  }

  async _tryFillUsername(value) {
    // Try multiple selectors for the username/email field
    const strategies = [
      () => this.page.locator('input[type="email"]'),
      () => this.page.locator('input[name="username"]'),
      () => this.page.locator('input[name="email"]'),
      () => this.page.locator('input[name="login"]'),
      () => this.page.locator('input[name="session_key"]'), // LinkedIn
      () => this.page.locator('input[name="identifier"]'), // Google
      () => this.page.locator('input[autocomplete="username"]'),
      () => this.page.locator('input[autocomplete="email"]'),
      () => this.page.getByPlaceholder(/email|phone|username/i),
      () => this.page.getByLabel(/email|phone|username/i),
    ];

    for (const getLocator of strategies) {
      try {
        const el = this._visibleLocator(getLocator());
        if (await el.isVisible().catch(() => false)) {
          await el.fill(value, { timeout: 3000 });
          return true;
        }
      } catch { continue; }
    }

    // Last resort: find the first visible text/email input that isn't the password
    try {
      const inputs = this.page.locator('input[type="text"], input[type="email"], input:not([type])');
      const count = await inputs.count();
      for (let i = 0; i < count; i++) {
        const inp = inputs.nth(i);
        if (await inp.isVisible().catch(() => false)) {
          const type = await inp.getAttribute("type").catch(() => "");
          if (type !== "password") {
            await inp.fill(value, { timeout: 3000 });
            return true;
          }
        }
      }
    } catch { /* ignore */ }

    return false;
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

  async execute(action) {
    await this.ensureAlive();
    if (!this.page) throw new Error("Browser not launched");

    const { type, params } = action;

    switch (type) {
      case "goto": {
        let url = params.url;
        if (!url.startsWith("http://") && !url.startsWith("https://")) {
          url = "https://" + url;
        }
        await this.page.goto(url, { waitUntil: "domcontentloaded", timeout: 15000 });
        this.trackNavigation();
        if (this.checkRedirectLoop()) {
          throw new Error("Redirect loop detected — the page keeps bouncing between URLs");
        }
        return `Navigated to ${url}`;
      }

      case "click": {
        return await this._smartClick(params);
      }

      case "type": {
        return await this._smartType(params);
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
        await new Promise((r) => setTimeout(r, 300));
        return `Scrolled ${direction} by ${amount}px`;
      }

      case "wait": {
        const ms = params.ms || 1000;
        await new Promise((r) => setTimeout(r, ms));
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
        return await this._typeSlowly(params);
      }

      case "select_option": {
        // Select an option from a <select> dropdown or custom dropdown
        return await this._selectOption(params);
      }

      case "switch_tab": {
        if (params.tab === "new") return await this.switchToNewTab(params.index || 0);
        if (params.tab === "main") return await this.switchToMainTab();
        if (params.tab === "close") return await this.closeCurrentTab();
        return "Unknown tab action";
      }

      case "set_viewport": {
        const width = params.width || 1280;
        const height = params.height || 800;
        await this.page.setViewportSize({ width, height });
        return `Viewport set to ${width}x${height}`;
      }

      case "screenshot": {
        return "Screenshot captured";
      }

      case "dismiss_overlay": {
        return await this._dismissOverlay();
      }

      case "check_validation": {
        // Check for form validation errors on the page
        return await this._checkValidation();
      }

      case "switch_to_iframe": {
        return await this._switchToIframe(params);
      }

      case "switch_to_main": {
        this.page = this.page.mainFrame().page();
        return "Switched back to main frame";
      }

      default:
        throw new Error(`Unknown action type: ${type}`);
    }
  }

  // Find a visible locator — filters out hidden/display:none elements
  _visibleLocator(baseLocator) {
    return baseLocator.locator("visible=true").first();
  }

  // Build locator strategies for click — tries different approaches per attempt
  _clickStrategies(text) {
    return [
      () => this._visibleLocator(this.page.getByText(text, { exact: false })),
      () => this._visibleLocator(this.page.getByRole("link", { name: text })),
      () => this._visibleLocator(this.page.getByRole("button", { name: text })),
      () => this._visibleLocator(this.page.locator(`[aria-label*="${text}" i]`)),
      () => this._visibleLocator(this.page.locator(`[title*="${text}" i]`)),
      () => this.page.getByText(text, { exact: false }).first(), // fallback: any match
    ];
  }

  async _smartClick(params) {
    if (!params.selector && !params.text) throw new Error("Click requires selector or text");

    const maxRetries = 3;
    let lastErr;

    for (let attempt = 0; attempt <= maxRetries; attempt++) {
      try {
        let el;

        if (params.selector) {
          el = this._visibleLocator(this.page.locator(params.selector));
          if (!(await el.isVisible().catch(() => false))) {
            el = this.page.locator(params.selector).first();
          }
        } else {
          // On each retry, try the NEXT strategy — don't repeat the same one
          const strategies = this._clickStrategies(params.text);
          el = null;
          for (let i = attempt; i < strategies.length; i++) {
            try {
              const candidate = strategies[i]();
              if (await candidate.isVisible().catch(() => false)) { el = candidate; break; }
            } catch { continue; }
          }
          if (!el) el = strategies[0](); // fallback
        }

        await el.scrollIntoViewIfNeeded({ timeout: 2000 }).catch(() => {});
        await this._humanDelay();
        await el.click({ timeout: 4000, force: attempt >= 2 });
        return `Clicked on "${params.selector || params.text}"`;
      } catch (err) {
        lastErr = err;
        const msg = err.message.toLowerCase();

        if (attempt >= maxRetries) break;

        // Different recovery per error type
        if (msg.includes("another element would receive") || msg.includes("not clickable")) {
          await this._dismissOverlay();
        } else if (msg.includes("not visible") || msg.includes("outside viewport")) {
          await this.page.mouse.wheel(0, 400);
        } else if (msg.includes("stale") || msg.includes("detached")) {
          // Just wait
        }
        await new Promise((r) => setTimeout(r, 500));
      }
    }
    throw lastErr;
  }

  async _smartType(params) {
    const target = params.selector || params.placeholder || params.label;
    const maxRetries = 2;

    for (let attempt = 0; attempt <= maxRetries; attempt++) {
      try {
        let el;
        if (params.selector) {
          el = this._visibleLocator(this.page.locator(params.selector));
          if (!(await el.isVisible().catch(() => false))) el = this.page.locator(params.selector).first();
        } else if (params.label) {
          el = this.page.getByLabel(params.label);
        } else if (params.placeholder) {
          el = this.page.getByPlaceholder(params.placeholder);
        } else {
          await this.page.keyboard.type(params.text);
          return `Typed "${params.text}"`;
        }
        await el.scrollIntoViewIfNeeded({ timeout: 2000 }).catch(() => {});
        await el.fill(params.text, { timeout: 4000 });
        return `Typed "${params.text}" into ${target}`;
      } catch (err) {
        if (attempt < maxRetries && /stale|detached|not visible|timeout/i.test(err.message)) {
          await new Promise((r) => setTimeout(r, 800));
          continue;
        }
        throw err;
      }
    }
  }

  // Human-like random delay between actions (anti-detection)
  async _humanDelay(min = 100, max = 400) {
    const delay = min + Math.random() * (max - min);
    await new Promise((r) => setTimeout(r, delay));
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
    await new Promise((r) => setTimeout(r, 500)); // Wait for hover effects
    return `Hovered on "${params.selector || params.text}"`;
  }

  // Type slowly for typeahead/autocomplete inputs
  async _typeSlowly(params) {
    let el;
    if (params.selector) {
      el = this._visibleLocator(this.page.locator(params.selector));
    } else if (params.placeholder) {
      el = this.page.getByPlaceholder(params.placeholder);
    } else if (params.label) {
      el = this.page.getByLabel(params.label);
    } else {
      // Type into focused element
      for (const char of params.text) {
        await this.page.keyboard.type(char, { delay: 80 + Math.random() * 120 });
      }
      await new Promise((r) => setTimeout(r, params.waitAfter || 1000));
      return `Typed "${params.text}" slowly (typeahead)`;
    }

    await el.scrollIntoViewIfNeeded({ timeout: 3000 }).catch(() => {});
    await el.click({ timeout: 3000 });
    // Clear existing value
    await el.fill("", { timeout: 2000 }).catch(() => {});
    // Type character by character
    for (const char of params.text) {
      await this.page.keyboard.type(char, { delay: 80 + Math.random() * 120 });
    }
    // Wait for suggestions to appear
    await new Promise((r) => setTimeout(r, params.waitAfter || 1000));
    return `Typed "${params.text}" slowly for typeahead`;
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

    // Wait for options to appear
    await new Promise((r) => setTimeout(r, 500));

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

    return `Attempted to select option "${text || value}"`;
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
  async _dismissOverlay() {
    const dismissed = await this.page.evaluate(() => {
      const dismissTexts = [
        "close", "dismiss", "no thanks", "maybe later", "not now",
        "accept", "got it", "ok", "i agree", "accept all", "reject all",
        "decline", "continue", "skip",
      ];

      // Try clicking close buttons / X buttons
      const closeButtons = document.querySelectorAll(
        '[aria-label="Close"], [aria-label="close"], .close, .dismiss, .modal-close, ' +
        'button[data-dismiss], [class*="close"], [class*="dismiss"], [role="button"][aria-label*="close"]'
      );
      for (const btn of closeButtons) {
        const rect = btn.getBoundingClientRect();
        if (rect.width > 0 && rect.height > 0) {
          btn.click();
          return "Clicked close button";
        }
      }

      // Try clicking buttons with dismiss text
      const buttons = document.querySelectorAll("button, a, [role='button']");
      for (const btn of buttons) {
        const text = btn.textContent?.trim().toLowerCase() || "";
        if (dismissTexts.some((d) => text === d || text.startsWith(d))) {
          const rect = btn.getBoundingClientRect();
          if (rect.width > 0 && rect.height > 0) {
            btn.click();
            return `Clicked "${btn.textContent.trim()}"`;
          }
        }
      }

      // Try removing fixed/sticky overlays
      const overlays = document.querySelectorAll('[class*="overlay"], [class*="modal"], [class*="popup"], [class*="banner"]');
      for (const overlay of overlays) {
        const style = window.getComputedStyle(overlay);
        if (style.position === "fixed" || style.position === "sticky") {
          overlay.remove();
          return "Removed overlay element";
        }
      }

      return null;
    });

    return dismissed || "No overlay found to dismiss";
  }

  // Switch to an iframe
  async _switchToIframe(params) {
    const frames = this.page.frames();
    if (params.index !== undefined && frames[params.index]) {
      // Can't reassign this.page to a frame, but can execute within it
      return `Found ${frames.length} frames (use frame-aware selectors)`;
    }
    if (params.selector) {
      const frameEl = this.page.frameLocator(params.selector);
      return `Switched to iframe "${params.selector}"`;
    }
    return `Page has ${frames.length} frames`;
  }

  // ─── Rich page content for LLM — perception layer ──────────────────

  // Capture a snapshot for state change detection
  async captureState() {
    return { url: this.getUrl(), title: await this.page?.title().catch(() => "") };
  }

  // ─── Accessibility tree snapshot (BrowserOS-style) ─────────────────
  // Uses Playwright's built-in a11y tree for robust element identification
  // This is far more reliable than CSS selectors — survives class name changes, dynamic DOM
  async getAccessibilitySnapshot() {
    if (!this.page) return null;
    try {
      const snapshot = await this.page.accessibility.snapshot();
      if (!snapshot) return null;

      // Flatten the tree into a list of interactive elements with paths
      const items = [];
      const walk = (node, depth = 0) => {
        if (!node) return;
        const { role, name, value, checked, disabled, expanded, level, children } = node;

        // Only include interactive/meaningful elements
        const interactiveRoles = new Set([
          "link", "button", "textbox", "searchbox", "combobox", "checkbox", "radio",
          "menuitem", "tab", "option", "switch", "slider", "spinbutton",
          "heading", "img", "listitem",
        ]);

        if (interactiveRoles.has(role) && name) {
          let desc = `[${role}] "${name}"`;
          if (value) desc += ` value="${value}"`;
          if (checked !== undefined) desc += checked ? " [checked]" : " [unchecked]";
          if (disabled) desc += " [disabled]";
          if (expanded !== undefined) desc += expanded ? " [expanded]" : " [collapsed]";
          if (level) desc += ` level=${level}`;
          items.push(desc);
        }

        if (children) {
          for (const child of children) {
            if (items.length < 150) walk(child, depth + 1);
          }
        }
      };
      walk(snapshot);
      return items;
    } catch {
      return null;
    }
  }

  // Execute action with timeout and metrics tracking
  async executeWithMetrics(action) {
    const start = Date.now();
    const type = action.type;
    try {
      // 60s timeout per action (BrowserOS uses 120s, we're faster)
      const result = await Promise.race([
        this.execute(action),
        new Promise((_, reject) => setTimeout(() => reject(new Error(`Action "${type}" timed out after 60s`)), 60000)),
      ]);
      const duration = Date.now() - start;
      return { result, metrics: { type, duration, success: true } };
    } catch (err) {
      const duration = Date.now() - start;
      return { result: null, error: err, metrics: { type, duration, success: false, error: err.message } };
    }
  }

  // ─── Compressed page content (TurboQuant-inspired) ──────────────────
  //
  // Compression philosophy from Google's TurboQuant:
  //   Keep the "direction" (what it is, what it does) — drop the "magnitude" (verbose attributes)
  //
  // Old format: <button role="button" type="submit" name="login" aria-label="Sign In" [required]>Sign In</button>
  //   = ~95 chars per element
  //
  // New format: btn "Sign In" [submit,req]
  //   = ~25 chars per element = ~70% compression
  //
  // Additional savings:
  //   - Dedup: skip elements with identical compressed representation
  //   - Priority: on-screen elements first, offscreen last
  //   - Differential: if _lastPageElements exists, mark unchanged elements as "="

  async getPageContent() {
    if (!this.page) return "";
    try {
      const contentObj = await this.page.evaluate(() => {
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
        const bboxes = [];
        const seen = new Set(); // Dedup

        document.querySelectorAll(
          "a,button,input,textarea,select,[role='button'],[role='link'],[role='tab'],[role='menuitem'],[role='combobox'],[contenteditable='true']"
        ).forEach((el) => {
          const tag = el.tagName.toLowerCase();
          const type = el.getAttribute("type") || "";
          if (type === "hidden" || !isVis(el)) return;

          const text = (el.getAttribute("aria-label") || el.textContent?.trim() || "").slice(0, 60);
          const ph = el.getAttribute("placeholder") || "";
          const name = el.getAttribute("name") || "";
          const role = el.getAttribute("role") || "";
          const href = el.getAttribute("href") || "";
          const val = (tag === "input" || tag === "textarea" || tag === "select") ? (el.value || "").slice(0, 40) : "";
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
          if (val) flags.push(`v="${val}"`);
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
            bboxes.push({
              text: desc,
              bbox: { x: rect.x, y: rect.y, width: rect.width, height: rect.height }
            });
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
          payload: JSON.stringify({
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
          }),
          bboxes: bboxes.slice(0, 80)
        };
      });
      
      this.interactiveElements = contentObj.bboxes;
      const content = contentObj.payload;

      // Enrich with Playwright APIs (outside evaluate)
      const parsed = JSON.parse(content);
      parsed.tabs = this.context?.pages()?.length || 1;

      // Add accessibility tree — even more compressed than DOM elements
      const a11y = await this.getAccessibilitySnapshot();
      if (a11y && a11y.length > 0) {
        parsed.a11y = a11y.slice(0, 80);
      }

      // Track for differential — store current element set for next comparison
      const currentSet = new Set(parsed.el || []);
      if (this._lastPageElements && this._lastPageElements.size > 0) {
        const unchanged = [];
        const added = [];
        for (const e of currentSet) {
          if (this._lastPageElements.has(e)) unchanged.push(e);
          else added.push(e);
        }
        // If most elements unchanged, only send the diff
        if (unchanged.length > added.length * 2 && unchanged.length > 10) {
          parsed.el = added;
          parsed.unchanged = unchanged.length;
        }
      }
      this._lastPageElements = currentSet;

      return JSON.stringify(parsed);
    } catch {
      return JSON.stringify({ title: "", url: this.getUrl(), headings: [], elements: [], meta: {} });
    }
  }

  async close() {
    this.stopStreaming();
    if (this._sessionSaveInterval) clearInterval(this._sessionSaveInterval);
    await this.saveSessionState();
    if (this.browser) {
      await this.browser.close();
      this.browser = null;
      this.context = null;
      this.page = null;
    }
  }
}
