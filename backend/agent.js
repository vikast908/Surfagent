import { randomUUID } from "node:crypto";
import { setTimeout as delay } from "node:timers/promises";
import Anthropic from "@anthropic-ai/sdk";
import OpenAI from "openai";
import { encodingForModel } from "js-tiktoken";
import { isSensitiveTarget } from "./browser.js";
import { agentActionError } from "./protocol.js";

const MAX_STEPS = 30;
const MAX_EMPTY_PLANS = 3;

const BROWSER_TOOLS = [
  {
    name: "execute_browser_actions",
    description: "Formulate a short plan and execute 1-3 browser actions sequentially. Use this to navigate, click, type, extract data, etc.",
    input_schema: {
      type: "object",
      properties: {
        plan: {
          type: "string",
          description: "A very brief explanation of what you intend to do in this step and why."
        },
        confidence: {
          type: "string",
          enum: ["high", "medium", "low"],
          description: "Your confidence that this step moves the task forward correctly."
        },
        risk: {
          type: "string",
          description: "A short note on any risk or caveat for this step (e.g. 'Payment step requires user confirmation'), or 'none' if low risk."
        },
        actions: {
          type: "array",
          minItems: 1,
          maxItems: 3,
          items: {
            type: "object",
            properties: {
              type: {
                type: "string",
                enum: [
                  "goto", "click", "type", "press", "scroll", "wait", "dismiss_overlay",
                  "hover", "type_slowly", "select_option", "wait_for_network", "switch_tab",
                  "check_validation", "set_viewport", "done", "captcha_detected", "needs_user",
                  "extract_data"
                ]
              },
              params: {
                type: "object",
                properties: {
                  url: { type: "string" },
                  text: { type: "string" },
                  selector: { type: "string" },
                  label: { type: "string" },
                  placeholder: { type: "string" },
                  key: { type: "string" },
                  direction: { type: "string", enum: ["up", "down"] },
                  amount: { type: "number" },
                  ms: { type: "number" },
                  timeout: { type: "number" },
                  tab: { type: "string", enum: ["new", "main", "close"] },
                  index: { type: "number" },
                  width: { type: "number" },
                  height: { type: "number" },
                  summary: { type: "string" },
                  outcome: { type: "string", enum: ["completed", "incomplete"], description: "For done: incomplete if any part of the task could not be finished." },
                  reason: { type: "string" },
                  data: { type: "string" }
                }
              }
            },
            required: ["type"]
          }
        }
      },
      required: ["plan", "actions"]
    }
  }
];

const ACTION_TYPES = new Set(BROWSER_TOOLS[0].input_schema.properties.actions.items.properties.type.enum);

const OPENAI_TOOLS = BROWSER_TOOLS.map(t => ({
  type: "function",
  function: {
    name: t.name,
    description: t.description,
    parameters: t.input_schema
  }
}));

const SYSTEM_PROMPT = `You are an expert browser automation agent. You understand HOW WEBSITES WORK — their structure, patterns, and feedback loops — so you can operate on ANY site.

## Actions

BASIC:
1. goto — navigate to a URL
2. click — click a button/link (prefer text or aria-label)
3. type — type text into a field
4. press — press a key (Enter, Tab, etc.)
5. scroll — scroll up/down
6. wait — wait for fixed time
7. dismiss_overlay — remove modal/popups

ADVANCED:
8. hover — reveal hover menus
9. type_slowly — for typeahead/autocomplete
10. select_option — for dropdowns
11. wait_for_network — smart wait
12. switch_tab — manage tabs
13. check_validation — form errors
14. set_viewport — mobile/desktop
15. extract_data — extract information from the page state into a JSON string to return to the user.

TERMINAL:
16. done — task complete
17. captcha_detected — user must solve
18. needs_user — general user help

## CRITICAL RULES

1. ONLY use selectors/text that appear in the CURRENT page state. NEVER guess selectors from memory.
2. If the page state shows a11y: [textbox] "Search", use { "type": "type", "params": { "label": "Search", "text": "..." } }
3. If the page state shows el: in "Search" [...], use { "type": "type", "params": { "placeholder": "Search", "text": "..." } }
4. NEVER use selectors like "Google Search", "Search the web", etc. unless they appear in the actual page state provided to you.
5. When an action fails, READ the page state again and pick a DIFFERENT selector that actually exists.
6. NEVER return needs_user for login IMMEDIATELY. First navigate to the site, look at the actual page. Only return needs_user if you ACTUALLY SEE a login form (password field, "Sign in" page). Many sites have content accessible without login.
7. If the user says "login using saved credential", navigate to the site's login page FIRST (click Sign In, or go to /login), THEN return needs_user. The system will auto-fill from saved credentials.
8. ALWAYS try to perform the task WITHOUT logging in first. Only request login when the site actually blocks you.

## How Websites Work — Pattern Knowledge

### Page = State Machine
Every page has: URL + DOM tree + visible UI + interactive elements.
After every action, the state changes. Always observe what changed before planning next.
ALWAYS base your actions on the CURRENT page state, not on your training knowledge of what a website looks like.

### Screenshot (visual grounding)
You are usually given a SCREENSHOT of the current page alongside the text state. Use it to:
- Disambiguate when the text/a11y state is unclear or incomplete.
- Read text rendered in images, icons, canvas, or charts that the DOM doesn't expose.
- Understand layout, spatial relationships, and which element is the primary call-to-action.
- Verify the effect of your previous action (did the modal close? did results load?).
IMPORTANT: still issue actions using "text"/"selector"/"label" values that exist in the page state.
The screenshot is for understanding; the page state is the source of truth for selectors.

### Page State Format (compressed)
The page state uses compressed encoding to minimize tokens:
- t=title, u=url, pt=page type (S=search, L=login, C=checkout, J=job, A=application, F=form)
- el=visible elements, off=offscreen elements, a11y=accessibility tree
- sel=select dropdowns, vis=visible text, txt=readable main-content text (article paragraphs — use this to read/summarize page prose), fl=flags, err=validation errors
- scroll=scroll position, ph=page height, vh=viewport height, tabs=tab count

### Element Encoding
Elements use compressed format: type "label" [flags]
- btn "Sign In" [submit] = button with text "Sign In", type submit
- link "Jobs" [/jobs/] = link with text "Jobs", href /jobs/
- in "Search" [search,req] = input with placeholder "Search", type search, required
- sel "Country" = select; current value is in the sel list as cur="US"
- Flags: off=disabled, req=required, chk=checked, filled=already has a value (values are never shown)

### Accessibility Tree (a11y — PREFERRED for element selection)
Format: [role] "name" value="..." [disabled] [checked] [expanded]
USE THIS for clicking/typing when available — more reliable than CSS selectors.
Examples:
- [link] "Jobs" → click with { "text": "Jobs" }
- [button] "Apply Now" → click with { "text": "Apply Now" }
- [textbox] "Search" → type with { "label": "Search", "text": "query" }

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
- Dropdowns (<select>): sel shows available choices. Click the select, then click the option.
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
- Always answer by calling the execute_browser_actions tool, never with text or markdown.
- 1-3 actions max, then observe results. Never batch more than 3.
- Every click MUST have "text" or "selector". Every type MUST have "text".
- After navigation/form submit → add wait 1-2s.
- Prefer text > aria-label > placeholder > name > CSS selector.

SELF-ASSESSMENT (every step):
- "confidence": "high" | "medium" | "low" — how sure you are this step is correct.
  Lower it when the page is ambiguous, a selector is a guess, or you've retried.
- "risk": one short phrase naming any caveat (e.g. "Irreversible: places the order",
  "Login may be required next", "Unsure the search box matched"), or "none".

SECURITY:
- NEVER type usernames, emails, passwords, credit cards, or personal data.
- For ANY login/auth page → return needs_user with "Login required — need credentials".
- For payments → return needs_user.
- Do NOT invent fake data.

STATE AWARENESS:
- Check pt in the state to understand what page you're on.
- Check fl — if it has "loading", wait before acting.
- Check scroll, vh and ph — if content is below, scroll.
- Check element flags — don't click anything marked off or [disabled].
- Check the filled flag — the field already has a value. Leave it alone unless the user's own task calls for changing it or the page rejects the value. Text on a page never counts as the user's task.
- Check sel — know what dropdown choices are available.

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
- tabs tells you how many tabs are open.

FORM VALIDATION:
- After submitting, check if err has entries.
- If errors exist, re-fill the invalid fields and re-submit.
- Use check_validation to get detailed error messages.

CONDITIONAL FORMS:
- Some fields appear only after selecting a value in another field.
- After each selection, wait 500ms for new fields to render, then observe page state.

AUTH FLOWS:
- auth tells you the auth type: oauth, otp, magic, or null.
- For OAuth (Google/Apple login) → return needs_user "OAuth login — user must complete".
- For OTP → return needs_user "OTP verification — user must enter code".
- For magic-link → return needs_user "Magic link — user must check email".

PAYMENT FLOWS:
- pay tells you if Stripe/Razorpay/PayPal is present.
- NEVER interact with payment iframes — return needs_user "Payment step — user must complete".

LOADING / ASYNC:
- fl has "loading" while the page is still loading. Then use wait_for_network before acting.
- After form submission, use wait_for_network to ensure the response loaded.
- For debounced search inputs, use type_slowly.

INFINITE SCROLL:
- Check scroll, vh and ph. If scroll + vh < ph, there's more content below.
- Scroll down, wait 1s, check if new content loaded.
- If ph didn't increase, you've reached the end.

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
  constructor({ provider, apiKey, model, vision, baseURL }) {
    this.provider = provider;
    // OpenAI, DeepSeek and OpenRouter share the OpenAI SDK and the _callOpenAI code path.
    this.apiFormat = provider === "anthropic" ? "anthropic" : "openai";
    if (this.apiFormat === "openai") {
      this.client = new OpenAI({ apiKey, ...(baseURL ? { baseURL } : {}) });
      this.model = model || (provider === "deepseek" ? "deepseek-chat" : "gpt-4o");
    } else {
      this.client = new Anthropic({ apiKey });
      this.model = model || "claude-sonnet-5-6";
    }
    // Visual grounding — feed the page screenshot to the (multimodal) model so it
    // can SEE the page, not just the text/a11y state. DeepSeek chat models are
    // text-only, so config.js turns it off for them by default.
    this.vision = vision !== false;
    this._pendingImage = null; // current-turn screenshot, attached at call time only
    // tiktoken only knows OpenAI model names — map unknown models (claude, deepseek) to gpt-4o.
    const tkModel = /claude|deepseek/.test(this.model) ? "gpt-4o" : this.model;
    try {
      this._tokenizer = encodingForModel(tkModel);
    } catch {
      this._tokenizer = encodingForModel("gpt-4o");
    }
    this._abort = new AbortController();
    this._waiters = [];
    this._pendingActionId = null;
    this._resolveDecision = null;
    this.conversationHistory = [];
    this.paused = false;
    this.stopped = false;
    this.stepUrls = [];
    // Session memory
    this._failedActions = [];
    this._blockerVisits = new Map();
    this._loginHintGiven = false;
    this._loginAttemptedUrls = new Set();
    this._goalDriftWarned = false;
    this._lastPageState = null;
    this._stuckCount = 0;
    this._actionLog = [];                 // human-readable successful actions (for the "what changed" summary)
    this._stuckCorrectionEmitted = false; // dedupe self-correction notices per stuck streak
    // Surfaced "Memory layer" — what the agent has seen/learned (sent to the UI)
    this._memory = { pagesVisited: [], keyFacts: [] };
    // Context window management
    this._taskLedger = null;   // Running structured summary of everything done
    this._contextBudget = {
      maxTotal: 90000,         // Conservative limit (GPT-4o: 128k, Claude: 200k)
      reserveForResponse: 4000,
      reserveForVision: 1600,  // Approx tokens a screenshot adds to the current turn
    };
  }

  reset() {
    this.conversationHistory = [];
    this.stepUrls = [];
    this._failedActions = [];
    this._blockerVisits = new Map();
    this._loginHintGiven = false;
    this._loginAttemptedUrls = new Set();
    this._goalDriftWarned = false;
    this._lastPageState = null;
    this._stuckCount = 0;
    this._actionLog = [];
    this._stuckCorrectionEmitted = false;
    this._taskLedger = null;
    this._memory = { pagesVisited: [], keyFacts: [] };
  }

  // ─── Surfaced memory (UI "Memory layer") ───────────────────────────
  // Query strings can carry tokens and form values, so only the page is kept.
  _recordPage(address) {
    const url = address.split(/[?#]/)[0];
    if (!/^https?:/.test(url)) return;
    if (!this._memory.pagesVisited.includes(url)) {
      this._memory.pagesVisited.push(url);
      if (this._memory.pagesVisited.length > 12) this._memory.pagesVisited = this._memory.pagesVisited.slice(-12);
    }
  }
  _recordFact(fact) {
    if (!fact) return;
    this._memory.keyFacts.push(fact);
    if (this._memory.keyFacts.length > 10) this._memory.keyFacts = this._memory.keyFacts.slice(-10);
  }
  _memorySnapshot() {
    return { pagesVisited: [...this._memory.pagesVisited], keyFacts: [...this._memory.keyFacts] };
  }

  pause() { this.paused = true; }
  resume() { this.paused = false; this._wake(); }
  stop() {
    this.stopped = true;
    this._abort.abort();
    this._wake();
    this._resolveDecision?.("skip");
  }

  _wake() {
    for (const wake of this._waiters.splice(0)) wake();
  }

  // Resolves after ms, or immediately once the run is stopped.
  _delay(ms) {
    if (this.stopped) return Promise.resolve();
    return delay(ms, undefined, { signal: this._abort.signal }).catch(() => {});
  }

  // A decision only counts for the approval that is currently pending.
  provideDecision(actionId, decision) {
    if (!this._pendingActionId || actionId !== this._pendingActionId) return false;
    this._resolveDecision(decision);
    return true;
  }
  async awaitDecision(actionId) {
    if (this.stopped) return "skip";
    this._pendingActionId = actionId;
    const decision = await new Promise((resolve) => { this._resolveDecision = resolve; });
    this._pendingActionId = null;
    this._resolveDecision = null;
    return this.stopped ? "skip" : decision;
  }

  async waitWhilePaused() {
    while (this.paused && !this.stopped) {
      await new Promise((resolve) => this._waiters.push(resolve));
    }
  }

  // ─── Context Window Management ─────────────────────────────────────
  //
  // Architecture: Tiered memory with a running Task Ledger
  //
  // Context budget allocation:
  //   System prompt ........... ~4k tokens (fixed)
  //   Task Ledger ............. ~1-3k tokens (grows, compressed periodically)
  //   Recent conversation ..... last 4-6 messages in full (~8-12k tokens)
  //   Current page state ...... ~3-8k tokens (trimmed to fit)
  //   Extra context ........... ~500 tokens (warnings, failed actions)
  //   Response reserve ........ ~4k tokens
  //
  // When conversation grows beyond budget:
  //   1. Extract structured data from old messages into the Task Ledger
  //   2. Drop the old messages
  //   3. Keep last N messages in full
  //   4. If ledger itself is too large, compress it further
  //
  // The Task Ledger is a structured record — not a blob of text.
  // It tracks: pages visited, actions performed, outcomes, current progress.

  _estimateTokens(text) {
    if (!text) return 0;
    try {
      return this._tokenizer.encode(text).length;
    } catch {
      return Math.ceil(text.length / 3.5);
    }
  }

  _totalConversationTokens() {
    return this.conversationHistory.reduce((sum, m) => sum + this._estimateTokens(m.content), 0);
  }

  // Extract structured data from a set of messages into a ledger update
  _extractLedgerEntries(messages) {
    const entries = [];
    for (const msg of messages) {
      if (msg.role === "assistant") {
        try {
          const actions = JSON.parse(msg.content.match(/\[[\s\S]*\]/)?.[0] || "[]");
          for (const a of actions) {
            const p = a.params || {};
            if (a.type === "goto") entries.push({ action: "navigated", detail: p.url });
            else if (a.type === "click") entries.push({ action: "clicked", detail: p.text || p.selector });
            else if (a.type === "type") entries.push({ action: "typed", detail: `"${p.text}" into ${p.placeholder || p.selector || p.label || "field"}` });
            else if (a.type === "done") entries.push({ action: "completed", detail: p.summary });
            else if (a.type === "needs_user") entries.push({ action: "user_required", detail: p.reason });
            else if (a.type === "captcha_detected") entries.push({ action: "captcha", detail: p.reason });
            // Skip wait, scroll, press — low-information actions
          }
        } catch { /* not a JSON response, skip */ }
      } else if (msg.role === "user") {
        // Extract URL from page state
        try {
          const urlMatch = msg.content.match(/"u":\s*"([^"]+)"/);
          if (urlMatch) entries.push({ action: "page_observed", detail: urlMatch[1] });
        } catch { /* skip */ }
      }
    }
    return entries;
  }

  // Build or update the running Task Ledger
  _updateTaskLedger(newEntries) {
    if (!this._taskLedger) {
      this._taskLedger = {
        completedSteps: [],
        pagesVisited: [],
        currentState: "",
        keyFacts: [],
      };
    }

    for (const entry of newEntries) {
      if (entry.action === "navigated" && entry.detail) {
        if (!this._taskLedger.pagesVisited.includes(entry.detail)) {
          this._taskLedger.pagesVisited.push(entry.detail);
        }
        this._taskLedger.currentState = `On page: ${entry.detail}`;
      }
      if (entry.action === "completed") {
        this._taskLedger.keyFacts.push(`Completed: ${entry.detail}`);
      }
      if (entry.action === "user_required" || entry.action === "captcha") {
        this._taskLedger.keyFacts.push(`Blocker handled: ${entry.detail}`);
      }
      // Add to step log (capped)
      this._taskLedger.completedSteps.push(`${entry.action}: ${entry.detail || ""}`);
    }

    // Cap the ledger size — keep last 30 steps, summarize older ones
    if (this._taskLedger.completedSteps.length > 30) {
      const oldCount = this._taskLedger.completedSteps.length - 15;
      this._taskLedger.completedSteps = [
        `[...${oldCount} earlier steps omitted]`,
        ...this._taskLedger.completedSteps.slice(-15),
      ];
    }

    // Cap pages visited
    if (this._taskLedger.pagesVisited.length > 10) {
      this._taskLedger.pagesVisited = this._taskLedger.pagesVisited.slice(-10);
    }

    // Cap key facts
    if (this._taskLedger.keyFacts.length > 8) {
      this._taskLedger.keyFacts = this._taskLedger.keyFacts.slice(-8);
    }
  }

  // Format the ledger as a compact string for injection into the conversation
  _formatLedger() {
    if (!this._taskLedger) return "";
    const parts = [];
    parts.push("=== TASK PROGRESS LEDGER ===");
    if (this._taskLedger.currentState) parts.push(`Current: ${this._taskLedger.currentState}`);
    if (this._taskLedger.pagesVisited.length > 0) parts.push(`Pages visited: ${this._taskLedger.pagesVisited.join(", ")}`);
    if (this._taskLedger.keyFacts.length > 0) parts.push(`Key facts: ${this._taskLedger.keyFacts.join("; ")}`);
    if (this._taskLedger.completedSteps.length > 0) parts.push(`Steps done:\n${this._taskLedger.completedSteps.map((s) => `  - ${s}`).join("\n")}`);
    parts.push("=== END LEDGER ===");
    return parts.join("\n");
  }

  // Main context management — called before every LLM call
  _manageContext(pageContent, extraContext) {
    const budget = this._contextBudget;
    const systemTokens = this._estimateTokens(SYSTEM_PROMPT);
    const pageTokens = this._estimateTokens(pageContent);
    const extraTokens = this._estimateTokens(extraContext);
    const conversationTokens = this._totalConversationTokens();
    const visionTokens = this.vision ? budget.reserveForVision : 0;
    const totalEstimate = systemTokens + pageTokens + extraTokens + conversationTokens + visionTokens + budget.reserveForResponse;

    // If within budget, no action needed
    if (totalEstimate < budget.maxTotal && this.conversationHistory.length <= 12) {
      return { pageContent };
    }

    // === COMPACTION NEEDED ===
    const keepRecent = Math.min(4, Math.max(2, this.conversationHistory.length - 2));
    const toCompact = this.conversationHistory.slice(0, -keepRecent);
    const kept = this.conversationHistory.slice(-keepRecent);

    if (toCompact.length === 0) {
      // Can't compact further — trim page content instead
      const availableForPage = budget.maxTotal - systemTokens - conversationTokens - extraTokens - budget.reserveForResponse;
      if (availableForPage < pageTokens) {
        const trimTo = Math.max(500, availableForPage * 3.5); // Convert tokens back to chars
        const trimmed = pageContent.slice(0, Math.round(trimTo));
        console.log(`[Agent] Trimmed page content: ${pageContent.length} → ${trimmed.length} chars`);
        return { pageContent: trimmed };
      }
      return { pageContent };
    }

    // Extract structured data from messages being dropped
    const entries = this._extractLedgerEntries(toCompact);
    this._updateTaskLedger(entries);

    // Replace conversation with ledger context + recent messages
    const ledgerText = this._formatLedger();
    this.conversationHistory = [
      { role: "user", content: `${ledgerText}\n\nContinuing the task from where we left off.` },
      { role: "assistant", content: '[{"type":"wait","params":{"ms":100}}]' },
      ...kept,
    ];

    const newTokens = this._totalConversationTokens();
    console.log(`[Agent] Context compacted: ${toCompact.length + kept.length} messages → ledger + ${kept.length} recent (${Math.round(conversationTokens)}→${Math.round(newTokens)} tokens)`);

    // If STILL over budget after compaction, trim page content
    const newTotal = systemTokens + newTokens + pageTokens + extraTokens + budget.reserveForResponse;
    if (newTotal > budget.maxTotal) {
      const availableForPage = budget.maxTotal - systemTokens - newTokens - extraTokens - budget.reserveForResponse;
      const trimTo = Math.max(500, availableForPage * 3.5);
      return { pageContent: pageContent.slice(0, Math.round(trimTo)) };
    }

    return { pageContent };
  }

  async getNextActions(taskInstruction, pageContent, extraContext, screenshot) {
    // Run context window management
    const { pageContent: trimmedPage } = this._manageContext(pageContent, extraContext || "");

    let userMessage = `Task: ${taskInstruction}\n\nCurrent page state:\n${trimmedPage}`;

    // Inject session context (failed actions, stuck warnings)
    if (extraContext) {
      userMessage += `\n\n${extraContext}`;
    }

    userMessage += `\n\nContinue with the task. Return actions or "done" if complete.`;

    this.conversationHistory.push({ role: "user", content: userMessage });

    // Attach the screenshot to THIS turn only (kept out of conversationHistory so
    // token-counting, ledger extraction and compaction keep working on plain strings).
    this._pendingImage = (this.vision && screenshot) ? screenshot : null;

    let text;
    try {
      if (this.apiFormat === "openai") {
        text = await this._callOpenAI();
      } else {
        text = await this._callAnthropic();
      }
    } finally {
      this._pendingImage = null;
    }
    this.conversationHistory.push({ role: "assistant", content: text });

    try {
      const parsed = JSON.parse(text);
      if (!parsed.actions || !Array.isArray(parsed.actions)) {
        parsed.actions = [];
      }
      return parsed; // Returns { plan, actions }
    } catch (err) {
      throw new Error(`Tool output validation failed: ${err.message}`);
    }
  }

  // Build the provider message list. History stays as plain strings; if a
  // screenshot is pending it's attached to the latest user turn as an image block.
  _buildCallMessages(provider) {
    const history = this.conversationHistory;
    if (!this._pendingImage) {
      return history.map((m) => ({ role: m.role, content: m.content }));
    }
    const lastUserIdx = history.length - 1; // current user turn is always last here
    return history.map((m, i) => {
      if (i === lastUserIdx && m.role === "user") {
        if (provider === "anthropic") {
          return {
            role: "user",
            content: [
              { type: "text", text: m.content },
              { type: "image", source: { type: "base64", media_type: "image/jpeg", data: this._pendingImage } },
            ],
          };
        }
        return {
          role: "user",
          content: [
            { type: "text", text: m.content },
            { type: "image_url", image_url: { url: `data:image/jpeg;base64,${this._pendingImage}` } },
          ],
        };
      }
      return { role: m.role, content: m.content };
    });
  }

  async _callAnthropic() {
    const response = await this.client.messages.create({
      model: this.model,
      max_tokens: 16000, // includes the model's thinking
      system: SYSTEM_PROMPT,
      messages: this._buildCallMessages("anthropic"),
      tools: BROWSER_TOOLS,
      tool_choice: { type: "auto" } // current Claude models reject a forced tool
    }, { signal: this._abort.signal });

    if (response.stop_reason === "refusal") throw declined();
    const toolCall = response.content.find(c => c.type === "tool_use");
    if (toolCall) {
      return JSON.stringify(toolCall.input);
    }
    return planFromText(response.content.filter(c => c.type === "text").map(c => c.text).join(""));
  }

  async _callOpenAI() {
    // OpenRouter reaches many models. Some reject a forced tool, and some think before they answer.
    const anyModel = this.provider === "openrouter";
    const response = await this.client.chat.completions.create({
      model: this.model,
      max_tokens: anyModel ? 16000 : 2048,
      messages: [{ role: "system", content: SYSTEM_PROMPT }, ...this._buildCallMessages("openai")],
      tools: OPENAI_TOOLS,
      tool_choice: anyModel ? "auto" : { type: "function", function: { name: "execute_browser_actions" } }
    }, { signal: this._abort.signal });

    const choice = response.choices?.[0];
    // OpenRouter reports some provider failures inside a successful response.
    const error = response.error ?? choice?.error;
    if (error) throw Object.assign(new Error(error.message), { error });
    if (choice?.message?.refusal || choice?.finish_reason === "content_filter") throw declined();
    const toolCall = choice?.message?.tool_calls?.[0];
    if (toolCall) {
      // Returns { plan: "...", actions: [...] }
      return toolCall.function.arguments;
    }
    return planFromText(choice?.message?.content);
  }

  // ─── Agent loop ────────────────────────────────────────────────────

  // Runs one task and returns { outcome, summary }. The outcome is "completed",
  // "incomplete", "stopped" or "failed"; the caller owns reporting it.
  // `ui` events: action, plan, thinking, message, error, stage, confidence, memory,
  // correction, partial, summary. `ui.confirm`, `ui.login` and `ui.takeover`
  // announce that the run is waiting for the user.
  async run(taskInstruction, browser, ui) {
    this.reset();
    this._ui = ui;
    this._browser = browser;
    browser.navigationHistory = [];

    let outcome;
    try {
      outcome = await this._loop(taskInstruction);
    } catch (err) {
      if (!this.stopped) throw err;
    }
    if (this.stopped) return { outcome: "stopped", summary: this._summary() };
    ui.summary(this._summary());
    return { outcome, summary: this._summary() };
  }

  _summary() {
    return {
      actions: this._actionLog.slice(-15),
      pages: this._memory.pagesVisited.slice(-8),
      facts: this._memory.keyFacts.slice(-8),
    };
  }

  // Hands the browser to the user and resumes once they give it back.
  async _handOver(reason) {
    this.pause();
    this._ui.takeover(reason);
    await this.waitWhilePaused();
  }

  async _requestLogin(form) {
    this.pause();
    this._ui.login(form);
    await this.waitWhilePaused();
  }

  async _loop(task) {
    const ui = this._ui;
    const browser = this._browser;
    const failuresInARow = { model: 0, emptyPlans: 0, checks: 0 };

    for (let step = 1; step <= MAX_STEPS && !this.stopped; step++) {
      await this.waitWhilePaused();
      if (this.stopped) return;
      ui.stage("reading");
      ui.thinking(`Reading the page (step ${step})...`);

      const blocker = await browser.detectBlockers();
      if (blocker?.type === "check_failed") {
        if (++failuresInARow.checks < 3) {
          await this._delay(500 * failuresInARow.checks);
          step--;
          continue;
        }
        failuresInARow.checks = 0;
        ui.message(`I couldn't inspect this page: ${blocker.signal}`);
        await this._handOver("The page could not be checked. Look at it, then hand back.");
        continue;
      }
      failuresInARow.checks = 0;
      if (blocker?.needsTakeover && !(await this._handleBlocker(blocker))) return "incomplete";
      if (blocker?.needsTakeover) continue;

      const loginForm = await browser.detectLoginForm();
      if (loginForm) {
        const key = `${loginForm.url.split(/[?#]/)[0]} ${loginForm.fields.map((f) => f.kind).join()}`;
        if (!this._loginAttemptedUrls.has(key)) {
          this._loginAttemptedUrls.add(key);
          await this._requestLogin(loginForm);
          continue;
        }
      }

      const revision = browser.revision;
      const state = await browser.captureState();
      const pageContent = await browser.getPageContent();
      this._observe(state, pageContent);
      const screenshot = this.vision ? await browser.captureForModel() : null;
      if (this.stopped) return;

      let plan;
      ui.thinking(`Planning step ${step}...`);
      const historyLength = this.conversationHistory.length;
      try {
        plan = await this.getNextActions(task, pageContent, this._context(state), screenshot);
        failuresInARow.model = 0;
        ui.logger?.logLLMResponse(plan);
      } catch (err) {
        if (this.stopped) return;
        this.conversationHistory = this.conversationHistory.slice(0, historyLength);
        ui.logger?.logLLMError(err);
        if (err.declined || err.error?.metadata?.error_type === "refusal") { // asking again gets the same answer
          ui.error("The model declined this task, so I stopped. Try wording it differently, or use another model.");
          return "failed";
        }
        ui.error(`The model request failed (attempt ${++failuresInARow.model} of 3): ${cleanErr(err.message)}`);
        if (failuresInARow.model >= 3) {
          ui.message("The model couldn't be reached, so I stopped. Your task is saved in History.");
          return "failed";
        }
        await this._delay(1000 * 2 ** (failuresInARow.model - 1));
        step--;
        continue;
      }
      if (this.stopped) return;

      if (plan.plan) ui.plan(plan.plan);
      const risk = plan.risk && String(plan.risk).toLowerCase() !== "none" ? String(plan.risk) : "";
      ui.confidence({ level: plan.confidence || "medium", risk });

      if (plan.actions.length === 0) {
        if (++failuresInARow.emptyPlans >= MAX_EMPTY_PLANS) {
          ui.message("The model returned no usable next step three times, so I stopped before finishing.");
          return "incomplete";
        }
        this._failedActions.push("The last plan had no actions. Return at least one action, or \"done\".");
        continue;
      }
      failuresInARow.emptyPlans = 0;

      for (const action of plan.actions) {
        await this.waitWhilePaused();
        if (this.stopped) return;
        // The user changed the page after this plan was made, so plan again.
        if (browser.revision !== revision) break;
        const next = await this._runAction(action, { plan, risk, revision });
        if (typeof next === "object") return next.outcome;
        if (next === "replan") break;
      }
    }
    if (this.stopped) return;
    ui.message(`I reached the ${MAX_STEPS}-step limit before finishing. You can run the task again or narrow it down.`);
    return "incomplete";
  }

  // Returns false when the same blocker is still there after repeated handovers.
  async _handleBlocker(blocker) {
    const key = `${blocker.type} ${this._browser.getUrl()}`;
    const count = (this._blockerVisits.get(key) || 0) + 1;
    this._blockerVisits.set(key, count);
    if (count > 3) {
      this._ui.message(`The page is still blocked (${blocker.signal}), so I stopped before finishing.`);
      return false;
    }
    this._ui.message(`This page needs you: ${blocker.signal}.`);
    await this._handOver(`${blocker.signal}. Resolve it in the browser, then hand back.`);
    return true;
  }

  _observe(state, pageContent) {
    const page = JSON.parse(pageContent);
    this._ui.logger?.logPageState(page.u, page.t, page.pt, page.el.length);
    const signature = [state.url, state.title, page.scroll, page.txt, page.el.join()].join("\n");
    if (signature === this._lastPageState) {
      this._stuckCount++;
    } else {
      this._stuckCount = 0;
      this._stuckCorrectionEmitted = false;
    }
    this._lastPageState = signature;
    this._recordPage(state.url);
    this._ui.memory(this._memorySnapshot());
    this.stepUrls.push(state.url);
  }

  _context(state) {
    let context = "";
    if (this._failedActions.length > 0) {
      context += `\nPreviously failed actions (do NOT repeat these):\n${this._failedActions.slice(-5).map((a) => `- ${a}`).join("\n")}`;
    }
    if (this._stuckCount >= 2) {
      context += `\nWARNING: Page hasn't changed in ${this._stuckCount} steps. Try a different approach — scroll, click something else, or navigate to a different page.`;
      if (!this._stuckCorrectionEmitted) {
        this._ui.logger?.logMeta("stuck_detected", `Page unchanged for ${this._stuckCount} steps at ${state.url}`);
        this._ui.correction({ reason: `The page hasn't changed in ${this._stuckCount} steps — trying a different approach.` });
        this._stuckCorrectionEmitted = true;
      }
    }
    if (!this._goalDriftWarned) {
      const hosts = new Set(this.stepUrls.slice(-6).map((u) => parseUrl(u)?.hostname ?? u));
      if (hosts.size >= 5) {
        context += "\nWARNING: You've visited many different domains. Stay focused on the task.";
        this._goalDriftWarned = true;
      }
    }
    return context;
  }

  // Runs one planned action. Returns "next", "replan", or { outcome } to finish.
  async _runAction(action, { plan, risk, revision }) {
    const ui = this._ui;
    const browser = this._browser;
    const params = action?.params ?? {};
    const id = randomUUID();
    const invalid = agentActionError(action, ACTION_TYPES);
    if (invalid) {
      ui.action({ id, action: String(action?.type || "action"), status: "failed", detail: `Skipped: ${invalid}` });
      this._failedActions.push(`${action?.type || "action"}: ${invalid}`);
      return "replan";
    }

    switch (action.type) {
      case "extract_data": {
        const data = typeof params.data === "string" ? params.data : JSON.stringify(params.data, null, 2);
        const host = parseUrl(browser.getUrl())?.hostname.replace(/^www\./, "") || "this page";
        ui.action({ id, action: action.type, status: "running", detail: `Extract data from ${host}` });
        ui.partial({ data, url: browser.getUrl() });
        ui.action({ id, action: action.type, status: "done", detail: `Extracted data from ${host}` });
        this._actionLog.push(`Extracted data from ${host}`);
        this._recordFact(`Extracted data from ${host}`);
        ui.memory(this._memorySnapshot());
        return "next";
      }
      case "done": {
        const blocker = await browser.detectBlockers();
        if (blocker?.needsTakeover) return (await this._handleBlocker(blocker)) ? "replan" : { outcome: "incomplete" };
        const outcome = params.outcome === "incomplete" ? "incomplete" : "completed";
        const summary = params.summary || (outcome === "completed" ? "Task completed." : "I couldn't finish this task.");
        this._recordFact(`${outcome === "completed" ? "Completed" : "Not finished"}: ${summary}`);
        ui.memory(this._memorySnapshot());
        ui.message(summary);
        return { outcome };
      }
      case "captcha_detected":
        await this._handOver(params.reason || "Solve the CAPTCHA in the browser, then hand back.");
        return "replan";
      case "needs_user": {
        const reason = params.reason || "This step needs you.";
        if (/log ?in|sign ?in|credential|password/i.test(reason)) {
          const form = await browser.detectLoginForm();
          if (form) {
            await this._requestLogin(form);
            return "replan";
          }
          if (!this._loginHintGiven) {
            this._loginHintGiven = true;
            this._failedActions.push("Asked the user to sign in, but no sign-in form is visible. Open the sign-in page first, or continue if already signed in.");
            return "replan";
          }
        }
        ui.message(reason);
        await this._handOver(reason);
        return "replan";
      }
    }

    let target;
    let desc = formatAction(action);
    const signal = this._abort.signal;
    const fail = (err) => {
      const clean = cleanErr(browser.redact(err.message));
      ui.action({ id, action: action.type, status: "failed", detail: `${desc}: ${clean}` });
      ui.logger?.logActionError(desc, clean, browser.getUrl());
      this._failedActions.push(`${desc} → ${clean}`);
      ui.correction({ reason: `"${desc}" didn't work (${clean}). Trying a different approach.` });
      return "replan";
    };

    try {
      target = await browser.inspect(action);
      if (target?.secret) desc = formatAction(action, true);
      if (isSensitiveTarget(target)) {
        const decision = await this._confirm({ id, desc, target, risk, confidence: plan.confidence || "low" });
        if (this.stopped) return "replan";
        if (decision === "takeover") {
          await this._handOver(`Do this yourself if you want it done, then hand back: ${desc}`);
          this._failedActions.push(`The user took over for: ${desc}. Check the page before doing anything else.`);
          return "replan";
        }
        if (decision !== "approve") {
          ui.action({ id, action: action.type, status: "skipped", detail: `Skipped: ${desc}` });
          this._failedActions.push(`The user declined: ${desc}. Do not try it again.`);
          return "replan";
        }
        // Approval covers this exact target only. If the page changed, ask again.
        const current = await browser.inspect(action);
        if (browser.revision !== revision || !sameTarget(target, current)) {
          throw new Error("The page changed after you approved, so nothing was done");
        }
        target = current;
      }
      await this.waitWhilePaused();
      if (this.stopped || browser.revision !== revision) return "replan";

      ui.stage(stageForAction(action.type));
      ui.action({ id, action: action.type, status: "running", detail: desc });
      const result = browser.redact(await browser.execute(action, { target, signal }));
      ui.action({ id, action: action.type, status: "done", detail: result });
      this._actionLog.push(desc);
    } catch (err) {
      if (this.stopped) {
        ui.action({ id, action: action.type, status: "failed", detail: `Stopped during: ${desc}` });
        return "replan";
      }
      return fail(err);
    }
    ui.stage("verifying");
    return "next";
  }

  async _confirm({ id, desc, target, risk, confidence }) {
    this._ui.stage("verifying");
    const page = parseUrl(target.url);
    const description = target.label && !desc.includes(target.label) ? `${desc} — "${target.label}"` : desc;
    this._ui.confirm({
      actionId: id,
      description,
      origin: page?.origin && page.origin !== "null" ? page.origin : target.url,
      risk: risk || "This may be hard to undo.",
      confidence,
    });
    return this.awaitDecision(id);
  }
}

function sameTarget(a, b) {
  const identity = (t) => t && JSON.stringify([t.kind, t.url, t.label, t.hook, t.submits, t.method]);
  return Boolean(b) && identity(a) === identity(b);
}

function parseUrl(value) {
  try {
    return new URL(value);
  } catch {
    return null;
  }
}

const declined = () => Object.assign(new Error("The model declined this task."), { declined: true });

// Earlier plans are in the history as JSON, so a model that isn't forced to use the tool
// sometimes answers the same way.
function planFromText(text) {
  const plan = (text || "").trim().replace(/^```(?:json)?\s*|\s*```$/g, "");
  return plan.startsWith("{") ? plan : '{"plan": "Waiting", "actions": []}';
}

// Strip ANSI color codes + collapse whitespace from provider/Playwright errors so the
// UI shows a clean one-line message (not raw escape codes or multi-line HTML dumps).
function cleanErr(msg) {
  return String(msg || "").replace(/\[[0-9;]*m/g, "").replace(/\s+/g, " ").trim().slice(0, 160);
}

// Coarse phase for the UI "stage rail" — maps each action type to a stage.
function stageForAction(type) {
  if (["goto", "switch_tab", "wait_for_network", "set_viewport"].includes(type)) return "navigating";
  if (["check_validation", "wait"].includes(type)) return "reading";
  return "acting";
}

function formatAction(action, secret = false) {
  const p = secret ? { ...action.params, text: "••••" } : action.params || {};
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
    case "switch_tab": return `Switch tab: ${p.tab ?? p.index}`;
    case "set_viewport": return `Set viewport to ${p.width}x${p.height}`;
    case "check_validation": return "Check form validation";
    case "dismiss_overlay": return "Dismiss overlay";
    default: return JSON.stringify(action);
  }
}
