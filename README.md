# SurfAgent

AI-powered browser automation agent. Give it a task in plain English, watch it execute in a real browser, and take control when needed.

Built with Next.js, Playwright, and LLM APIs (OpenAI / Anthropic).

---

## What It Does

SurfAgent runs a headless browser, takes your natural language instructions, and executes them step by step — navigating websites, filling forms, clicking buttons, searching, and more. You see everything happening live via screenshot streaming, and can take manual control at any point to handle CAPTCHAs, logins, or anything the agent can't do alone.

### Core Capabilities

- **Natural language task execution** — "Go to LinkedIn and search for product manager jobs in Mumbai"
- **Live browser streaming** — JPEG screenshots at 2fps streamed via WebSocket
- **Interactive manual control** — Click, scroll, and type directly on the browser view
- **Smart login handling** — Detects login forms, shows credential prompt in chat, fills securely
- **CAPTCHA/blocker detection** — Auto-detects 30+ blocker types, pauses for user intervention
- **Accessibility tree selection** — Uses Playwright's a11y API for reliable element targeting
- **17 action types** — goto, click, type, hover, scroll, type_slowly, select_option, switch_tab, set_viewport, wait_for_network, check_validation, dismiss_overlay, and more
- **Session logging** — Every action logged with timestamps, metrics, and error traces

---

## Architecture

```
frontend/                    Next.js + Tailwind CSS
  src/app/page.tsx           Main page — state management, WebSocket, UI composition
  src/components/
    ChatPanel.tsx            Chat with steps, credential forms, example tasks
    BrowserView.tsx          Interactive browser view with click/scroll/type forwarding
  src/hooks/
    useWebSocket.ts          Auto-reconnecting WebSocket with heartbeat

backend/                     Node.js
  server.js                  WebSocket server — routes messages, manages browser/agent lifecycle
  agent.js                   LLM agent loop — planning, execution, recovery, meta-reasoning
  browser.js                 Playwright browser manager — actions, detection, a11y snapshots
  logger.js                  Session logging — JSON + human-readable summaries
```

---

## Setup

### Prerequisites

- Node.js 18+
- npm

### Install

```bash
# Clone the repo
git clone https://github.com/your-username/SurfAgent.git
cd SurfAgent

# Install backend
cd backend
npm install
npx playwright install chromium

# Install frontend
cd ../frontend
npm install
```

### Configure

Edit `backend/.env`:

```env
# Pick one provider
LLM_PROVIDER=openai        # or "anthropic"

ANTHROPIC_API_KEY=sk-ant-...
OPENAI_API_KEY=sk-proj-...

PORT=8080
```

### Run

Terminal 1 (backend):
```bash
cd backend && npm run dev
```

Terminal 2 (frontend):
```bash
cd frontend && npm run dev
```

Open **http://localhost:3000**

---

## How It Works

### Agent Loop

```
User instruction
  -> LLM plans next 1-3 actions
    -> Execute each action in browser
      -> Capture page state (DOM + accessibility tree)
        -> Check for blockers (CAPTCHA, login, payment)
          -> Feed result back to LLM
            -> Repeat until done
```

### Blocker Handling

The agent detects 30+ blocker types across two categories:

**Auto-takeover (pauses agent, lets you interact):**
- CAPTCHA / reCAPTCHA / hCaptcha / Cloudflare Turnstile
- Login pages (shows credential form in chat)
- Payment flows (Stripe, Razorpay, PayPal iframes)
- OAuth / OTP / magic link authentication
- File upload requirements
- SSL errors, proxy blocks, mobile-only pages

**Auto-handled (agent resolves itself):**
- Cookie banners and overlays — dismissed automatically
- Lazy-loaded content — scrolls to trigger loading
- Stale DOM / hydration pending — waits and retries
- Element covered by overlay — dismisses and retries
- Redirect loops — detects and breaks out

### Element Selection Strategy

The agent uses multiple strategies in priority order:

1. **Accessibility tree** — `[button] "Apply Now"`, `[textbox] "Search"` — most reliable
2. **Text content** — `getByText("Sign In")`
3. **Role + name** — `getByRole("link", { name: "Jobs" })`
4. **Aria-label** — `[aria-label="Search"]`
5. **Placeholder** — `getByPlaceholder("Search...")`
6. **CSS selector** — last resort, least reliable

Each click retries with a different strategy per attempt. Hidden elements are filtered out. Human-like delays are added between actions.

### Smart Features

| Feature | How It Works |
|---------|-------------|
| **Context window management** | Tiered memory with Task Ledger prevents token overflow on unlimited-length tasks (see below) |
| **TurboQuant compression** | Page state compressed ~70% using element shorthand, dedup, and differential encoding |
| **Stuck detection** | If URL + title unchanged for 2+ steps, warns LLM to try a different approach |
| **Goal drift detection** | If 5+ different domains visited in 6 steps, warns LLM to stay focused |
| **Failed action memory** | Every failed action is tracked and injected as "do NOT repeat" context |
| **Sensitive action confirmation** | Auto-pauses before clicking delete, purchase, checkout, pay — user must confirm |
| **Validation error detection** | Reads HTML5 validation + visible error messages, feeds to LLM for re-fill |
| **Redirect loop detection** | Tracks navigation history, breaks out if URLs alternate |
| **Tool timeout + metrics** | Every action wrapped with 60s timeout, duration tracked in logs |

### Context Window Management

The agent never runs out of context, even on tasks with 50+ steps:

```
┌──────────────────────────────────────────┐
│           90k Token Budget               │
├──────────────────────────────────────────┤
│  System Prompt        ~4k   (fixed)      │
│  Task Ledger          ~1-3k (structured) │
│  Recent Messages      ~8-12k (full text) │
│  Current Page State   ~1-3k (compressed) │
│  Extra Context        ~500  (warnings)   │
│  Response Reserve     ~4k   (for LLM)    │
└──────────────────────────────────────────┘
```

When conversation exceeds budget:
1. Old messages are parsed into structured **Task Ledger** entries (pages visited, actions taken, outcomes)
2. Old messages are dropped, only last 4-6 kept in full
3. Ledger is injected as compact context so LLM knows what happened before
4. If still over budget, page state is trimmed to fit
5. Ledger itself is capped at 30 steps — older steps summarized as count

### Token Compression (TurboQuant-Inspired)

Inspired by [Google's TurboQuant](https://research.google/blog/turboquant-redefining-ai-efficiency-with-extreme-compression/) compression philosophy — keep the "direction" (what an element IS), drop the "magnitude" (verbose attributes):

| Technique | Before | After | Savings |
|-----------|--------|-------|---------|
| Element shorthand | `<button role="button" type="submit" name="login" aria-label="Sign In">Sign In</button>` | `btn "Sign In" [submit]` | 73% |
| JSON key compression | `title`, `url`, `pageType`, `headings` | `t`, `u`, `pt`, `h` | 15% |
| Deduplication | 120 elements (many duplicates) | ~80 unique elements | 33% |
| Differential encoding | Full element list every step | Only new/changed elements + `unchanged: 45` | 50% |
| Priority ordering | All elements mixed | On-screen first, offscreen capped at 20 | 40% |

**Net result:** ~70% fewer tokens per page state = ~70% cost reduction on the largest payload. Over a 20-step task, saves ~42,000 tokens.

---

## Manual Control

Click **Take Control** to interact with the browser directly from the web UI:

- **Click** — Click anywhere on the screenshot, coordinates mapped to browser viewport
- **Scroll** — Mouse wheel scrolls the real page
- **Type** — Keyboard input forwarded to the browser
- **Type bar** — Paste text or use Enter/Tab buttons
- **URL bar** — Click to edit, type a URL, press Enter to navigate
- **Hand back** — Click the button or press `Escape` to return control to the agent

A purple ripple animation confirms each click.

---

## UI Features

- **Resizable panels** — Drag the divider between chat and browser
- **Task persistence** — Messages saved to localStorage, survive page refresh
- **Example tasks** — Clickable suggestions on the empty state
- **Collapsible step groups** — Completed steps auto-collapse, click to expand
- **Task separators** — Visual dividers between different task runs
- **Copy responses** — Hover over agent messages to reveal copy button
- **Export session** — Download full session as JSON
- **Sound notifications** — Subtle tone when task completes or fails
- **Reconnection toast** — "Reconnected" notification after WebSocket recovery
- **Clear chat** — Clears messages and localStorage

---

## Session Logs

Every task run is logged to `backend/logs/`:

- **`{timestamp}.json`** — Full structured log with every action, LLM response, error, page state
- **`{timestamp}.summary.txt`** — Human-readable summary with step list, errors, duration

Example summary:
```
=== SurfAgent Session Summary ===
Task: go to linkedin and search for SPM jobs
Status: completed
Duration: 45.2s
Actions: 12
Errors: 1

Failed Actions:
  - Click "Sign in": element not visible (https://linkedin.com)

Steps:
  -> Navigate to https://linkedin.com
    v Navigated to https://linkedin.com
  -> Click "Jobs"
    v Clicked on text "Jobs"
  -> Type "SPM" into Search
    v Typed "SPM" into Search
```

---

## Design System

Uses the **Calm Intelligence v2** design system:

- Deep dark background (`#0B0F14`) — no pure black
- Single accent color (Indigo `#4F46E5`) — color = state, not decoration
- Inter for UI, JetBrains Mono for logs/code
- 150-200ms functional animations only
- State-aware UI: green = running, amber = paused/warning, red = error

---

## Tech Stack

| Layer | Technology |
|-------|-----------|
| Frontend | Next.js 14, React 18, Tailwind CSS, TypeScript |
| Backend | Node.js, ES Modules |
| Browser | Playwright (Chromium) |
| LLM | OpenAI (gpt-4o) or Anthropic (Claude Sonnet) |
| Communication | WebSocket with heartbeat |
| Streaming | JPEG screenshots at 2fps |

---

## Project Structure

```
SurfAgent/
  backend/
    server.js          WebSocket server, task routing, browser actions
    agent.js           LLM agent loop with 200-line system prompt
    browser.js         Playwright manager — 17 action types, a11y tree, blocker detection
    logger.js          Session logging with async batched writes
    logs/              Session log files (gitignored)
    .env               API keys (gitignored)
    package.json

  frontend/
    src/
      app/
        page.tsx       Main page — all state, WebSocket handlers, resizable layout
        layout.tsx     Root layout
        globals.css    Animations, scrollbar, ripple effects
      components/
        ChatPanel.tsx  Chat with steps, credentials, examples, copy, export
        BrowserView.tsx Interactive browser with click/scroll/type forwarding
      hooks/
        useWebSocket.ts Auto-reconnecting WebSocket with heartbeat
    tailwind.config.ts Calm Intelligence color system
    .env.local         WebSocket URL
    package.json

  plan.md              Build plan
  prd.txt              Product requirements
  design.txt           Design system spec
  .gitignore
```

---

## License

MIT
