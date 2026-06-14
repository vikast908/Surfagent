import Anthropic from "@anthropic-ai/sdk";
import OpenAI from "openai";
import { encodingForModel } from "js-tiktoken";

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
- unchanged=N means N elements same as last step (only new elements in el)

### Element Encoding
Elements use compressed format: type "label" [flags]
- btn "Sign In" [submit] = button with text "Sign In", type submit
- link "Jobs" [/jobs/] = link with text "Jobs", href /jobs/
- in "Search" [search,req] = input with placeholder "Search", type search, required
- sel "Country" [v="US"] = select with value "US"
- Flags: off=disabled, req=required, chk=checked, v="..."=current value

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
  constructor({ provider, apiKey, model, vision, baseURL }) {
    this.provider = provider;
    // OpenAI-compatible providers (OpenAI itself + DeepSeek — https://api-docs.deepseek.com)
    // share the OpenAI SDK and the _callOpenAI code path; only baseURL/model differ.
    this.apiFormat = (provider === "openai" || provider === "deepseek") ? "openai" : "anthropic";
    if (this.apiFormat === "openai") {
      this.client = new OpenAI({ apiKey, ...(baseURL ? { baseURL } : {}) });
      this.model = model || (provider === "deepseek" ? "deepseek-chat" : "gpt-4o");
    } else {
      this.client = new Anthropic({ apiKey });
      this.model = model || "claude-sonnet-4-20250514";
    }
    // Visual grounding — feed the page screenshot to the (multimodal) model so it
    // can SEE the page, not just the text/a11y state. DeepSeek chat models are
    // text-only, so vision is forced off for them upstream (server.js).
    this.vision = vision !== false;
    this._pendingImage = null; // current-turn screenshot, attached at call time only
    // tiktoken only knows OpenAI model names — map unknown models (claude, deepseek) to gpt-4o.
    const tkModel = /claude|deepseek/.test(this.model) ? "gpt-4o" : this.model;
    try {
      this._tokenizer = encodingForModel(tkModel);
    } catch {
      this._tokenizer = encodingForModel("gpt-4o");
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
    this._actionLog = [];                 // human-readable successful actions (for the "what changed" summary)
    this._decision = null;                // pending per-action confirmation decision
    this._stuckCorrectionEmitted = false; // dedupe self-correction notices per stuck streak
    // Surfaced "Memory layer" — what the agent has seen/learned (sent to the UI)
    this._memory = { pagesVisited: [], keyFacts: [] };
    // Context window management
    this._taskLedger = null;   // Running structured summary of everything done
    this._contextBudget = {
      systemPrompt: 0,         // Measured once on first call
      maxTotal: 90000,         // Conservative limit (GPT-4o: 128k, Claude: 200k)
      reserveForResponse: 4000,
      reserveForPageState: 8000,
      reserveForRecent: 12000,
      reserveForVision: 1600,  // Approx tokens a screenshot adds to the current turn
    };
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
    this._actionLog = [];
    this._decision = null;
    this._stuckCorrectionEmitted = false;
    this._taskLedger = null;
    this._memory = { pagesVisited: [], keyFacts: [] };
  }

  // ─── Surfaced memory (UI "Memory layer") ───────────────────────────
  _recordPage(url) {
    if (!url) return;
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
  resume() { this.paused = false; }
  stop() { this.stopped = true; }

  // Per-action confirmation gate — the UI resolves these via provideDecision().
  provideDecision(d) { this._decision = d; }
  async awaitDecision() {
    this._decision = null;
    while (this._decision == null && !this.stopped) {
      await new Promise((r) => setTimeout(r, 150));
    }
    const d = this._decision; this._decision = null;
    return this.stopped ? "skip" : d;
  }

  async waitWhilePaused() {
    while (this.paused && !this.stopped) {
      await new Promise((r) => setTimeout(r, 200));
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
          const urlMatch = msg.content.match(/"url":\s*"([^"]+)"/);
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
      return { pageContent, needsLedger: false };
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
        return { pageContent: trimmed, needsLedger: !!this._taskLedger };
      }
      return { pageContent, needsLedger: !!this._taskLedger };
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
      return { pageContent: pageContent.slice(0, Math.round(trimTo)), needsLedger: true };
    }

    return { pageContent, needsLedger: true };
  }

  async getNextActions(taskInstruction, pageContent, extraContext, screenshot) {
    // Run context window management
    const { pageContent: trimmedPage, needsLedger } = this._manageContext(pageContent, extraContext || "");

    let userMessage;
    if (this.conversationHistory.length === 0) {
      userMessage = `Task: ${taskInstruction}\n\nCurrent page state:\n${trimmedPage}`;
    } else {
      userMessage = `Page state after actions:\n${trimmedPage}`;
    }

    // Inject session context (failed actions, stuck warnings)
    if (extraContext) {
      userMessage += `\n\n${extraContext}`;
    }

    // Inject ledger on first message after compaction so LLM has context
    if (needsLedger && this._taskLedger && this.conversationHistory.length <= 3) {
      userMessage = `${this._formatLedger()}\n\nTask: ${taskInstruction}\n\n${userMessage}`;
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
      console.error("[Agent] Failed to parse tool response:", text);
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
      max_tokens: 2048,
      system: SYSTEM_PROMPT,
      messages: this._buildCallMessages("anthropic"),
      tools: BROWSER_TOOLS,
      tool_choice: { type: "tool", name: "execute_browser_actions" }
    });

    const toolCall = response.content.find(c => c.type === "tool_use");
    if (toolCall) {
      return JSON.stringify(toolCall.input);
    }
    return '{"plan": "Waiting", "actions": []}';
  }

  async _callOpenAI() {
    const response = await this.client.chat.completions.create({
      model: this.model,
      max_tokens: 2048,
      messages: [{ role: "system", content: SYSTEM_PROMPT }, ...this._buildCallMessages("openai")],
      tools: OPENAI_TOOLS,
      tool_choice: { type: "function", function: { name: "execute_browser_actions" } }
    });

    const toolCall = response.choices[0]?.message?.tool_calls?.[0];
    if (toolCall) {
      // Returns { plan: "...", actions: [...] }
      return toolCall.function.arguments;
    }
    return '{"plan": "Waiting", "actions": []}';
  }

  // ─── Agent loop ────────────────────────────────────────────────────

  async run(taskInstruction, browser, callbacks) {
    const { onAction, onThinking, onMessage, onStatus, onError, onCaptcha, onLoginDetected, onConfidence, onMemory, onStage, onSelfCorrect, onPartial, onSummary, onConfirmAction, logger } = callbacks;
    this.reset();
    const emitMemory = () => { if (onMemory) onMemory(this._memorySnapshot()); };
    const emitStage = (s) => { if (onStage) onStage(s); };
    const buildSummary = () => ({
      actions: this._actionLog.slice(-15),
      pages: this._memory.pagesVisited.slice(-8),
      facts: this._memory.keyFacts.slice(-8),
    });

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
      emitStage("reading");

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
        this._stuckCorrectionEmitted = false;
      }
      this._lastPageState = currentState;
      this._recordPage(currentState.url);
      emitMemory();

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
        if (onSelfCorrect && !this._stuckCorrectionEmitted) {
          onSelfCorrect({ reason: `The page hasn't changed in ${this._stuckCount} steps — trying a different approach.` });
          this._stuckCorrectionEmitted = true;
        }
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
      // Visual grounding: grab the current frame so the model can see the page.
      let screenshotB64 = null;
      if (this.vision) {
        try { screenshotB64 = await browser.captureScreenshotB64(); } catch { /* text-only fallback */ }
      }

      let planObj;
      try {
        planObj = await this.getNextActions(taskInstruction, pageContent, extraContext, screenshotB64);
        consecutiveFailures = 0;
        if (logger) logger.logLLMResponse(planObj);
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

      const actions = planObj.actions || [];
      if (planObj.plan) {
        onMessage(`**Plan:** ${planObj.plan}`);
      }
      // Confidence layer — surface the model's self-assessment for this step
      if (onConfidence) {
        const risk = planObj.risk && String(planObj.risk).toLowerCase() !== "none" ? String(planObj.risk) : "";
        onConfidence({ level: planObj.confidence || "medium", risk });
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

        // Data Extraction
        if (action.type === "extract_data") {
          const extractedData = action.params?.data || "No data extracted";
          let host = browser.getUrl();
          try { host = new URL(host).hostname.replace("www.", ""); } catch { /* keep raw */ }
          onAction("extract_data", "done", `Extracted Data: ${extractedData.slice(0, 50)}...`);
          onMessage(`**Extracted Data:**\n\`\`\`json\n${extractedData}\n\`\`\``);
          if (onPartial) onPartial({ data: extractedData, url: browser.getUrl() });
          if (logger) logger.logAction("extract_data", extractedData);
          this._actionLog.push(`Extracted data from ${host}`);
          this._recordFact(`Extracted data from ${host}`);
          emitMemory();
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
          this._recordFact(`Completed: ${action.params?.summary || "task"}`);
          emitMemory();
          if (onSummary) onSummary(buildSummary());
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
            // First: check if user is ALREADY logged in — LLM may be wrong
            const alreadyLoggedIn = await browser.page?.evaluate(() => {
              const body = document.body?.innerText?.toLowerCase() || "";
              const signals = ["log out", "sign out", "logout", "signout", "my account", "my profile",
                "my network", "start a post", "messaging", "notifications", "my courses", "my learning",
                "dashboard", "home feed", "write a post"];
              return signals.some((s) => body.includes(s));
            }).catch(() => false);

            if (alreadyLoggedIn) {
              // User IS logged in — LLM hallucinated. Skip and continue.
              onAction("info", "done", "Already logged in — skipping login request");
              break;
            }

            const loginForm = await browser.detectLoginForm();
            if (!loginForm) {
              // No login form visible — try clicking "Sign In" / "Log In" on the page to get to the login form
              this._loginNavAttempts = (this._loginNavAttempts || 0) + 1;
              if (this._loginNavAttempts <= 2) {
                onAction("info", "running", "No login form found — clicking Sign In link");
                try {
                  // Try to find and click a sign-in link/button
                  const signInTexts = ["Sign in", "Log in", "Login", "Sign In", "Log In"];
                  let clicked = false;
                  for (const text of signInTexts) {
                    const el = this._visibleLocator ? null : null; // Can't use browser helpers here directly
                    try {
                      await browser.execute({ type: "click", params: { text } });
                      clicked = true;
                      break;
                    } catch { continue; }
                  }
                  if (!clicked) {
                    // Try common login URLs
                    const url = browser.getUrl();
                    const domain = new URL(url).origin;
                    await browser.execute({ type: "goto", params: { url: domain + "/login" } });
                  }
                  await new Promise((r) => setTimeout(r, 2000));
                } catch { /* ignore */ }
                break; // Re-check after navigation
              }
              // Tried twice, give up and ask user
              onAction("needs_user", "running", "Could not find login page — use Take Control");
              if (onCaptcha) await onCaptcha();
              await this.waitWhilePaused();
              if (this.stopped) break;
              break;
            }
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

        // Sensitive action gate — explicit user approval before irreversible clicks.
        const sensitivePatterns = ["delete", "remove", "purchase", "buy now", "place order", "confirm order", "pay ", "checkout"];
        if (action.type === "click" && action.params?.text) {
          const clickText = action.params.text.toLowerCase();
          if (sensitivePatterns.some((p) => clickText.includes(p))) {
            if (onConfirmAction) {
              emitStage("verifying");
              const riskNote = (planObj.risk && String(planObj.risk).toLowerCase() !== "none")
                ? String(planObj.risk)
                : "This looks irreversible (e.g. purchase, delete, or submit).";
              onConfirmAction({ description: `Click "${action.params.text}"`, risk: riskNote, confidence: planObj.confidence || "low" });
              onMessage(`Waiting for your decision on a sensitive action: click "${action.params.text}".`);
              const decision = await this.awaitDecision();
              if (this.stopped) break;
              if (decision === "approve") {
                emitStage("acting");
                onAction(action.type, "running", formatAction(action));
                const { result, error } = await browser.executeWithMetrics(action);
                if (error) {
                  onAction(action.type, "failed", `Failed: ${error.message}`);
                  this._failedActions.push(`${formatAction(action)} → ${error.message}`);
                  if (onSelfCorrect) onSelfCorrect({ reason: `Approved action failed (${error.message}).` });
                } else {
                  onAction(action.type, "done", result);
                  this._actionLog.push(`Approved & ${formatAction(action)}`);
                  await new Promise((r) => setTimeout(r, 300));
                }
                continue;
              } else if (decision === "takeover") {
                onMessage(`Please complete "${action.params.text}" manually, then click Hand Back.`);
                if (onCaptcha) await onCaptcha();
                await this.waitWhilePaused();
                if (this.stopped) break;
                break;
              } else {
                onAction("confirmation", "done", `Skipped "${action.params.text}" per your choice`);
                this._failedActions.push(`User skipped sensitive action: ${action.params.text}`);
                continue;
              }
            } else {
              onAction("confirmation", "running", `Sensitive action: Click "${action.params.text}" — switching to manual control for confirmation`);
              onMessage(`About to click "${action.params.text}" — this looks like a sensitive action. Please confirm by clicking it manually, then Hand Back.`);
              if (onCaptcha) await onCaptcha();
              await this.waitWhilePaused();
              if (this.stopped) break;
              break;
            }
          }
        }

        // Execute action with timeout + metrics tracking
        const desc = formatAction(action);
        emitStage(stageForAction(action.type));
        onAction(action.type, "running", desc);

        const { result, error, metrics } = await browser.executeWithMetrics(action);
        if (logger) logger.logAction(action.type, `${desc} [${metrics.duration}ms]`);

        if (error) {
          const clean = cleanErr(error.message);
          const errDesc = `${desc} → ${clean}`;
          onAction(action.type, "failed", `Failed: ${clean}`);
          this._failedActions.push(errDesc);
          if (onSelfCorrect) onSelfCorrect({ reason: `"${desc}" didn't work (${clean}). Trying a different approach.` });
          if (logger) logger.logActionError(desc, error, browser.getUrl());

          if (clean.toLowerCase().includes("redirect loop")) {
            onError("Redirect loop. Trying different approach.");
            break;
          }
          if (clean.toLowerCase().includes("timed out") || clean.toLowerCase().includes("timeout")) {
            onError(`Action timed out after ${Math.round(metrics.duration / 1000)}s`);
          } else {
            onError(`Action failed: ${clean}`);
          }
        } else {
          onAction(action.type, "done", result);
          this._actionLog.push(desc);
          if (logger) logger.logActionResult(action.type, "done", `${result} [${metrics.duration}ms]`);
          await new Promise((r) => setTimeout(r, 300));

          // Post-action blocker check
          emitStage("verifying");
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
      if (onSummary) onSummary(buildSummary());
      onMessage("Reached maximum steps. Task may be incomplete.");
      onStatus("completed");
    }
  }
}

// Strip ANSI color codes + collapse whitespace from provider/Playwright errors so the
// UI shows a clean one-line message (not raw escape codes or multi-line HTML dumps).
function cleanErr(msg) {
  return String(msg || "").replace(/\[[0-9;]*m/g, "").replace(/\s+/g, " ").trim().slice(0, 160);
}

// Coarse phase for the UI "stage rail" — maps each action type to a stage.
function stageForAction(type) {
  if (["goto", "switch_tab", "wait_for_network", "set_viewport"].includes(type)) return "navigating";
  if (["extract_data", "check_validation", "wait"].includes(type)) return "reading";
  if (type === "done") return "verifying";
  return "acting";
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
