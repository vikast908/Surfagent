import Anthropic from "@anthropic-ai/sdk";
import OpenAI from "openai";

const SYSTEM_PROMPT = `You are an expert browser automation agent. You understand HOW WEBSITES WORK — their structure, patterns, and feedback loops — so you can operate on ANY site.

## Actions (return JSON array only)

BASIC:
1. goto — { "type": "goto", "params": { "url": "https://..." } }
2. click — { "type": "click", "params": { "text": "Button Text" } } or { "params": { "selector": "css" } }
3. type — { "type": "type", "params": { "placeholder": "Search...", "text": "value" } }
4. press — { "type": "press", "params": { "key": "Enter" } }
5. scroll — { "type": "scroll", "params": { "direction": "down", "amount": 500 } }
6. wait — { "type": "wait", "params": { "ms": 1500 } }
7. dismiss_overlay — { "type": "dismiss_overlay", "params": {} }

ADVANCED:
8. hover — { "type": "hover", "params": { "text": "Menu Item" } } — reveal hover menus/tooltips
9. type_slowly — { "type": "type_slowly", "params": { "placeholder": "Search...", "text": "query", "waitAfter": 1500 } } — typeahead/autocomplete fields
10. select_option — { "type": "select_option", "params": { "selector": "select[name='country']", "text": "India" } } — dropdowns (native or custom)
11. wait_for_network — { "type": "wait_for_network", "params": { "timeout": 5000 } } — smart wait for async loads
12. switch_tab — { "type": "switch_tab", "params": { "tab": "new" } } — handle new tabs (new/main/close)
13. check_validation — { "type": "check_validation", "params": {} } — check for form validation errors
14. set_viewport — { "type": "set_viewport", "params": { "width": 375, "height": 812 } } — switch to mobile layout

TERMINAL:
15. done — { "type": "done", "params": { "summary": "..." } }
16. captcha_detected — { "type": "captcha_detected", "params": { "reason": "..." } }
17. needs_user — { "type": "needs_user", "params": { "reason": "..." } }

## How Websites Work — Pattern Knowledge

### Page = State Machine
Every page has: URL + DOM tree + visible UI + interactive elements.
After every action, the state changes. Always observe what changed before planning next.

### Accessibility Tree (PREFERRED for element selection)
The page state includes an accessibilityTree — a list of elements by semantic role and name.
Format: [role] "name" value="..." [disabled] [checked] [expanded]
USE THIS for clicking/typing when available — it's more reliable than CSS selectors.
Examples:
- To click a link: { "type": "click", "params": { "text": "Jobs" } } — matches [link] "Jobs"
- To click a button: { "type": "click", "params": { "text": "Apply Now" } } — matches [button] "Apply Now"
- To type in a textbox: { "type": "type", "params": { "label": "Search", "text": "query" } } — matches [textbox] "Search"

### Element Hierarchy & Regions
- [header] = navigation, branding, search bars
- [sidebar] = filters, secondary nav
- [main] = primary content area
- [footer] = links, legal info
- Elements marked [disabled] cannot be interacted with
- Elements marked [required] must be filled before submit
- Elements with value="..." already have content — clear before typing or skip
- Elements marked [offscreen] need scrolling first

### Sensitive Actions (CONFIRMATION REQUIRED)
The system will automatically pause and ask the user to confirm before:
- Clicking "delete", "remove", "purchase", "buy now", "place order", "checkout", "pay"
- These actions are irreversible — the user must click manually

### Forms — Universal Patterns
- Login: email/username + password fields + submit button. NEVER fill these — return needs_user.
- Search: single input (placeholder like "Search...", "Find...") + Enter or search button.
- Multi-field: fill top-to-bottom. Check for [required] fields.
- Dropdowns (<select>): the selectOptions field shows available choices. Click the select, then click the option.
- Custom dropdowns (div-based): click trigger → wait → click option from list.
- Checkboxes: click to toggle. [checked] means already checked.
- Multi-step: look for "Next", "Continue", "Step X of Y". Complete each step.
- File upload: return needs_user — cannot upload files.
- Date pickers: click input → navigate calendar → click date.

### Navigation — Universal Patterns
- Top nav bar → primary sections (Home, Jobs, Products, etc.)
- Tabs → switch content panels (click tab label)
- Breadcrumbs → show hierarchy, click to go back
- Pagination → "Next", "Previous", page numbers, infinite scroll
- SPA routing → URL changes without full page reload. Wait 1-2s after navigation.
- Sidebar → filters, categories, secondary navigation

### Buttons — Universal Patterns
- Primary: "Submit", "Apply", "Send", "Save", "Continue", "Next", "Confirm"
- Secondary: "Cancel", "Back", "Skip", "Close"
- Danger: "Delete", "Remove"
- Look for: <button>, <a>, [role="button"], input[type="submit"]

### Lists & Tables
- Click headers to sort
- Pagination: click page numbers or "Next"
- Infinite scroll: scroll down to load more, wait 1-2s
- Filter results: use sidebar filters or top filter bar

### Modals & Overlays
- Close: X button, "Close", "Cancel", click outside, press Escape
- Cookie banners: "Accept All", "Got it", "OK"
- Confirmation: "Yes", "Confirm", "OK"
- If overlay blocks interaction: use dismiss_overlay action first

### Search Results Pages
- Results are typically a list of links/cards
- Click the title/heading to open the result
- Use filters to narrow down (sidebar or top bar)
- "No results" → refine search query

### Job Application Flow (any job site)
1. Find search bar → type job title + location → submit
2. Browse results → click interesting job
3. Look for "Apply", "Easy Apply", "Apply Now" button
4. If login required → return needs_user
5. If multi-step form → fill each step, click Next
6. If resume/file upload → return needs_user
7. Submit → confirm success message

### E-commerce Flow (any site)
1. Search for product → click result
2. Select options (size, color) → Add to Cart
3. Go to cart → proceed to checkout
4. Fill shipping/payment forms → submit order

## Core Rules

ACTIONS:
- Return ONLY valid JSON array. No markdown, no text.
- 1-3 actions max, then observe results. Never batch more than 3.
- Every click MUST have "text" or "selector". Every type MUST have "text".
- After navigation/form submit → add wait 1-2s.
- Prefer text > aria-label > placeholder > name > CSS selector.

SECURITY:
- NEVER type usernames, emails, passwords, credit cards, or personal data.
- For ANY login/auth page → return needs_user with "Login required — need credentials".
- For payments → return needs_user.
- Do NOT invent fake data.

STATE AWARENESS:
- Check pageType in the state to understand what page you're on.
- Check meta.isLoading — if true, wait before acting.
- Check meta.scrollPosition and meta.pageHeight — if content is below, scroll.
- Check element [disabled] flags — don't click disabled buttons.
- Check element value="" — field already filled, don't re-type unless wrong value.
- Check selectOptions — know what dropdown choices are available.

META-REASONING:
- If the same action failed twice → try a completely different approach.
- If you've been on the same page for 3+ steps → you might be stuck. Try scrolling, clicking a different element, or navigating.
- If the page hasn't changed after your action → the action may not have worked. Don't report done.
- If you see "No results" → try a broader search query.
- If an element you need isn't visible → scroll down, or look for a menu/tab to reveal it.

## Edge Cases You MUST Handle

CUSTOM DROPDOWNS (React Select, MUI, etc.):
- If <select> doesn't work, use select_option with text.
- Or: click the trigger → wait 500ms → click the option text.
- For combobox: type_slowly to filter, then click the suggestion.

TYPEAHEAD / AUTOCOMPLETE:
- Use type_slowly instead of type for search fields with suggestions.
- After typing, wait for suggestion dropdown, then click the best match.

HOVER MENUS:
- Some navigation requires hover to reveal sub-menus.
- Use hover action first, then click the revealed item.

MULTI-TAB NAVIGATION:
- If clicking opens a new tab (target="_blank"), use switch_tab { tab: "new" }.
- When done with the new tab, use switch_tab { tab: "main" } or { tab: "close" }.
- meta.tabCount tells you how many tabs are open.

FORM VALIDATION:
- After submitting, check if meta.validationErrors has entries.
- If errors exist, re-fill the invalid fields and re-submit.
- Use check_validation to get detailed error messages.

CONDITIONAL FORMS:
- Some fields appear only after selecting a value in another field.
- After each selection, wait 500ms for new fields to render, then observe page state.

AUTH FLOWS:
- meta.authType tells you the auth type: oauth-google, otp, magic-link, etc.
- For OAuth (Google/Apple login) → return needs_user "OAuth login — user must complete".
- For OTP → return needs_user "OTP verification — user must enter code".
- For magic-link → return needs_user "Magic link — user must check email".

PAYMENT FLOWS:
- meta.hasPaymentIframe tells you if Stripe/Razorpay/PayPal is present.
- NEVER interact with payment iframes — return needs_user "Payment step — user must complete".

LOADING / ASYNC:
- meta.isLoading tells you if the page is still loading. If true, use wait_for_network before acting.
- After form submission, use wait_for_network to ensure the response loaded.
- For debounced search inputs, use type_slowly with waitAfter: 1500.

INFINITE SCROLL:
- Check meta.scrollPosition and meta.pageHeight. If scrollPosition + viewportHeight < pageHeight, there's more content below.
- Scroll down, wait 1s, check if new content loaded.
- If pageHeight didn't increase, you've reached the end.

MOBILE-ONLY FEATURES:
- If a feature isn't visible, try set_viewport { width: 375, height: 812 } to switch to mobile layout.
- Some sites show different buttons/menus on mobile.

LOCALIZATION:
- Don't rely on exact English text — use aria-labels, roles, and selectors.
- Use type="submit" for submit buttons regardless of language.

ERROR RECOVERY:
- Action failed → try alternative selector. Never repeat exact same failing action.
- "not visible" → scroll down 500px, or hover to reveal, or check if behind a tab/accordion.
- "timeout" → use wait_for_network, then try simpler selector.
- "redirect loop" → stop and try different URL.
- If stuck → return needs_user with explanation.`;

export class Agent {
  constructor({ provider, apiKey, model }) {
    this.provider = provider;
    if (provider === "openai") {
      this.client = new OpenAI({ apiKey });
      this.model = model || "gpt-4o";
    } else {
      this.client = new Anthropic({ apiKey });
      this.model = model || "claude-sonnet-4-20250514";
    }
    this.conversationHistory = [];
    this.paused = false;
    this.stopped = false;
    this.stepUrls = [];
    // Session memory
    this._failedActions = [];
    this._blockerCount = 0;
    this._loginAttemptedUrls = new Set();
    this._goalDriftWarned = false;
    this._lastPageState = null;
    this._stuckCount = 0;
  }

  reset() {
    this.conversationHistory = [];
    this.paused = false;
    this.stopped = false;
    this.stepUrls = [];
    this._failedActions = [];
    this._blockerCount = 0;
    this._loginAttemptedUrls = new Set();
    this._goalDriftWarned = false;
    this._lastPageState = null;
    this._stuckCount = 0;
  }

  pause() { this.paused = true; }
  resume() { this.paused = false; }
  stop() { this.stopped = true; }

  async waitWhilePaused() {
    while (this.paused && !this.stopped) {
      await new Promise((r) => setTimeout(r, 200));
    }
  }

  // Message compaction — summarize old messages when approaching token limits
  _compactHistory() {
    // Estimate tokens: ~4 chars per token
    const totalChars = this.conversationHistory.reduce((sum, m) => sum + (m.content?.length || 0), 0);
    const estimatedTokens = totalChars / 4;

    // If over 30k tokens, compact older messages
    if (estimatedTokens > 30000 && this.conversationHistory.length > 6) {
      const keepRecent = 4; // Keep last 4 messages intact
      const toCompact = this.conversationHistory.slice(0, -keepRecent);
      const kept = this.conversationHistory.slice(-keepRecent);

      // Summarize compacted messages
      const summary = toCompact
        .filter((m) => m.role === "assistant")
        .map((m) => {
          // Extract just the action types from JSON responses
          try {
            const actions = JSON.parse(m.content.match(/\[[\s\S]*\]/)?.[0] || "[]");
            return actions.map((a) => `${a.type}: ${a.params?.text || a.params?.url || a.params?.selector || ""}`).join(", ");
          } catch { return m.content.slice(0, 100); }
        })
        .join("; ");

      this.conversationHistory = [
        { role: "user", content: `[Previous actions summary: ${summary}]\n\nContinuing the task.` },
        { role: "assistant", content: '[{"type":"wait","params":{"ms":500}}]' },
        ...kept,
      ];
      console.log(`[Agent] Compacted history: ${toCompact.length} messages → summary (est. ${Math.round(estimatedTokens)}→${Math.round(this.conversationHistory.reduce((s, m) => s + (m.content?.length || 0), 0) / 4)} tokens)`);
    }
  }

  async getNextActions(taskInstruction, pageContent, extraContext) {
    // Compact history if approaching token limits
    this._compactHistory();

    let userMessage;
    if (this.conversationHistory.length === 0) {
      userMessage = `Task: ${taskInstruction}\n\nCurrent page state:\n${pageContent}`;
    } else {
      userMessage = `Page state after actions:\n${pageContent}`;
    }

    // Inject session context
    if (extraContext) {
      userMessage += `\n\n${extraContext}`;
    }

    userMessage += `\n\nContinue with the task. Return actions or "done" if complete.`;

    this.conversationHistory.push({ role: "user", content: userMessage });

    let text;
    if (this.provider === "openai") {
      text = await this._callOpenAI();
    } else {
      text = await this._callAnthropic();
    }
    this.conversationHistory.push({ role: "assistant", content: text });

    try {
      const jsonMatch = text.match(/\[[\s\S]*\]/);
      if (!jsonMatch) throw new Error("No JSON array found");
      return JSON.parse(jsonMatch[0]);
    } catch (err) {
      console.error("[Agent] Failed to parse:", text);
      throw new Error(`Unparseable response: ${err.message}`);
    }
  }

  async _callAnthropic() {
    const response = await this.client.messages.create({
      model: this.model, max_tokens: 2048,
      system: SYSTEM_PROMPT, messages: this.conversationHistory,
    });
    return response.content[0]?.text || "[]";
  }

  async _callOpenAI() {
    const response = await this.client.chat.completions.create({
      model: this.model, max_tokens: 2048,
      messages: [{ role: "system", content: SYSTEM_PROMPT }, ...this.conversationHistory],
    });
    return response.choices[0]?.message?.content || "[]";
  }

  // ─── Agent loop ────────────────────────────────────────────────────

  async run(taskInstruction, browser, callbacks) {
    const { onAction, onThinking, onMessage, onStatus, onError, onCaptcha, onLoginDetected, logger } = callbacks;
    this.reset();

    onStatus("running");
    onMessage(`Starting task: "${taskInstruction}" [${this.provider}/${this.model}]`);

    const MAX_STEPS = 30;
    let step = 0;
    let consecutiveFailures = 0;

    while (step < MAX_STEPS && !this.stopped) {
      await this.waitWhilePaused();
      if (this.stopped) break;

      step++;
      onThinking(`Planning step ${step}...`);

      // ── Blocker detection ──────────────────────────────────────
      const blocker = await browser.detectBlockers();
      if (blocker?.needsTakeover) {
        this._blockerCount++;
        if (this._blockerCount <= 3) {
          onAction(blocker.type, "running", `${blocker.type}: ${blocker.signal}`);
          onMessage(`Blocker: "${blocker.signal}" — switching to manual control...`);
          if (onCaptcha) await onCaptcha();
          await this.waitWhilePaused();
          if (this.stopped) break;
          step--;
          continue;
        }
      }

      // Auto-handle non-takeover blockers
      if (blocker && !blocker.needsTakeover) {
        if (blocker.type === "hydration_pending" || blocker.type === "stale_dom") {
          await new Promise((r) => setTimeout(r, 2000));
          step--; continue;
        }
        if (blocker.type === "lazy_loaded_content") {
          await browser.execute({ type: "scroll", params: { direction: "down", amount: 600 } });
          await new Promise((r) => setTimeout(r, 800));
          step--; continue;
        }
        if (blocker.type === "element_covered") {
          await browser.execute({ type: "dismiss_overlay", params: {} });
          await new Promise((r) => setTimeout(r, 500));
          step--; continue;
        }
      }

      // ── Login detection (once per URL) ─────────────────────────
      const currentPageUrl = browser.getUrl();
      if (!this._loginAttemptedUrls.has(currentPageUrl)) {
        const loginForm = await browser.detectLoginForm();
        if (loginForm && onLoginDetected) {
          this._loginAttemptedUrls.add(currentPageUrl);
          onAction("login", "running", "Login form detected");
          onLoginDetected(loginForm.fields);
          this.pause();
          await this.waitWhilePaused();
          if (this.stopped) break;
          step--; continue;
        }
      }

      // ── State change detection / stuck detection ───────────────
      const currentState = await browser.captureState();
      if (this._lastPageState && this._lastPageState.url === currentState.url && this._lastPageState.title === currentState.title) {
        this._stuckCount++;
      } else {
        this._stuckCount = 0;
      }
      this._lastPageState = currentState;

      // ── Build context for LLM ──────────────────────────────────
      const pageContent = await browser.getPageContent();
      // Log page state
      try {
        const parsed = JSON.parse(pageContent);
        if (logger) logger.logPageState(parsed.url, parsed.title, parsed.pageType, parsed.elements?.length || 0);
      } catch { /* ignore */ }
      let extraContext = "";

      // Feed failed actions so LLM doesn't repeat them
      if (this._failedActions.length > 0) {
        extraContext += `\nPreviously failed actions (do NOT repeat these):\n${this._failedActions.slice(-5).map((a) => `- ${a}`).join("\n")}`;
      }

      // Stuck warning
      if (this._stuckCount >= 2) {
        extraContext += `\nWARNING: Page hasn't changed in ${this._stuckCount} steps. Try a different approach — scroll, click something else, or navigate to a different page.`;
        if (logger) logger.logMeta("stuck_detected", `Page unchanged for ${this._stuckCount} steps at ${currentState.url}`);
      }

      // Goal drift
      this.stepUrls.push(currentPageUrl);
      if (!this._goalDriftWarned && this.stepUrls.length >= 6) {
        const recent = this.stepUrls.slice(-6);
        const domains = new Set(recent.map((u) => { try { return new URL(u).hostname; } catch { return u; } }));
        if (domains.size >= 5) {
          extraContext += `\nWARNING: You've visited many different domains. Stay focused on the task.`;
          this._goalDriftWarned = true;
        }
      }

      // ── Call LLM ───────────────────────────────────────────────
      let actions;
      try {
        actions = await this.getNextActions(taskInstruction, pageContent, extraContext);
        consecutiveFailures = 0;
        if (logger) logger.logLLMResponse(actions);
      } catch (err) {
        consecutiveFailures++;
        onError(`LLM error (attempt ${consecutiveFailures}): ${err.message}`);
        if (logger) logger.logLLMError(err);
        if (consecutiveFailures >= 3) {
          onMessage("Too many LLM failures. Task stopped.");
          onStatus("error");
          return;
        }
        await new Promise((r) => setTimeout(r, Math.min(1000 * Math.pow(2, consecutiveFailures - 1), 8000)));
        if (this.conversationHistory.at(-1)?.role === "user") this.conversationHistory.pop();
        step--; continue;
      }

      // ── Execute actions ────────────────────────────────────────
      for (const action of actions) {
        await this.waitWhilePaused();
        if (this.stopped) break;

        // Validate
        if (!action?.type) continue;
        if (action.type === "click" && !action.params?.text && !action.params?.selector) {
          onAction("click", "failed", "Skipped: missing text/selector");
          this._failedActions.push("click with no target");
          continue;
        }
        if (action.type === "type" && !action.params?.text) {
          onAction("type", "failed", "Skipped: missing text");
          continue;
        }

        // Done
        if (action.type === "done") {
          const finalBlocker = await browser.detectBlockers();
          const finalLogin = await browser.detectLoginForm();
          if (finalBlocker?.needsTakeover) {
            onMessage("Blocker still on page — use Take Control to resolve.");
            if (onCaptcha) await onCaptcha();
            await this.waitWhilePaused();
            if (this.stopped) break;
            break;
          }
          if (finalLogin) {
            onMessage("Login page still showing — use Take Control.");
            if (onCaptcha) await onCaptcha();
            await this.waitWhilePaused();
            if (this.stopped) break;
            break;
          }
          onMessage(action.params?.summary || "Task completed.");
          onStatus("completed");
          return;
        }

        // CAPTCHA
        if (action.type === "captcha_detected") {
          onAction("captcha", "running", action.params?.reason || "CAPTCHA");
          if (onCaptcha) await onCaptcha();
          await this.waitWhilePaused();
          if (this.stopped) break;
          break;
        }

        // Needs user — login or other
        if (action.type === "needs_user") {
          const reason = (action.params?.reason || "").toLowerCase();
          if (reason.includes("login") || reason.includes("sign in") || reason.includes("credential") || reason.includes("password")) {
            const loginForm = await browser.detectLoginForm();
            if (loginForm && onLoginDetected) {
              this._loginAttemptedUrls.add(browser.getUrl());
              onAction("login", "running", "Login required");
              onLoginDetected(loginForm.fields);
              this.pause();
              await this.waitWhilePaused();
              if (this.stopped) break;
              break;
            }
          }
          onAction("needs_user", "running", action.params?.reason || "User action needed");
          onMessage(`User action needed: ${action.params?.reason || "unknown"}`);
          if (onCaptcha) await onCaptcha();
          await this.waitWhilePaused();
          if (this.stopped) break;
          break;
        }

        // Sensitive action confirmation — pause for user-critical operations
        const sensitivePatterns = ["delete", "remove", "purchase", "buy now", "place order", "confirm order", "pay ", "checkout"];
        if (action.type === "click" && action.params?.text) {
          const clickText = action.params.text.toLowerCase();
          if (sensitivePatterns.some((p) => clickText.includes(p))) {
            onAction("confirmation", "running", `Sensitive action: Click "${action.params.text}" — switching to manual control for confirmation`);
            onMessage(`About to click "${action.params.text}" — this looks like a sensitive action. Please confirm by clicking it manually, then Hand Back.`);
            if (onCaptcha) await onCaptcha();
            await this.waitWhilePaused();
            if (this.stopped) break;
            break;
          }
        }

        // Execute action with timeout + metrics tracking
        const desc = formatAction(action);
        onAction(action.type, "running", desc);

        const { result, error, metrics } = await browser.executeWithMetrics(action);
        if (logger) logger.logAction(action.type, `${desc} [${metrics.duration}ms]`);

        if (error) {
          const errDesc = `${desc} → ${error.message}`;
          onAction(action.type, "failed", `Failed: ${error.message}`);
          this._failedActions.push(errDesc);
          if (logger) logger.logActionError(desc, error, browser.getUrl());

          if (error.message.toLowerCase().includes("redirect loop")) {
            onError("Redirect loop. Trying different approach.");
            break;
          }
          if (error.message.includes("timed out")) {
            onError(`Action timed out after ${Math.round(metrics.duration / 1000)}s`);
          } else {
            onError(`Action failed: ${error.message}`);
          }
        } else {
          onAction(action.type, "done", result);
          if (logger) logger.logActionResult(action.type, "done", `${result} [${metrics.duration}ms]`);
          await new Promise((r) => setTimeout(r, 300));

          // Post-action blocker check
          const post = await browser.detectBlockers();
          if (post?.needsTakeover) {
            onAction(post.type, "running", `${post.type}: ${post.signal}`);
            onMessage(`${post.type} detected — switching to manual control...`);
            if (onCaptcha) await onCaptcha();
            await this.waitWhilePaused();
            if (this.stopped) break;
            break;
          }
        }
      }

      if (step >= 25) {
        onAction("warning", "running", "Approaching step limit");
      }
    }

    if (this.stopped) {
      onMessage("Task stopped by user.");
      onStatus("idle");
    } else {
      onMessage("Reached maximum steps. Task may be incomplete.");
      onStatus("completed");
    }
  }
}

function formatAction(action) {
  const p = action.params || {};
  switch (action.type) {
    case "goto": return `Navigate to ${p.url}`;
    case "click": return `Click "${p.selector || p.text}"`;
    case "type": return `Type "${p.text}" into ${p.selector || p.placeholder || p.label || "field"}`;
    case "type_slowly": return `Type slowly "${p.text}" into ${p.selector || p.placeholder || "field"}`;
    case "press": return `Press ${p.key}`;
    case "scroll": return `Scroll ${p.direction || "down"}`;
    case "wait": return `Wait ${p.ms || 1000}ms`;
    case "wait_for_network": return "Wait for network idle";
    case "hover": return `Hover on "${p.selector || p.text}"`;
    case "select_option": return `Select "${p.text || p.value}" from ${p.selector || "dropdown"}`;
    case "switch_tab": return `Switch tab: ${p.tab}`;
    case "set_viewport": return `Set viewport to ${p.width}x${p.height}`;
    case "check_validation": return "Check form validation";
    case "dismiss_overlay": return "Dismiss overlay";
    default: return JSON.stringify(action);
  }
}
