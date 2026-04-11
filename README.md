<p align="center">
  <img src="https://img.shields.io/badge/SurfAgent-AI%20Browser%20Agent-4F46E5?style=for-the-badge&logo=google-chrome&logoColor=white" alt="SurfAgent" />
</p>

<h1 align="center">SurfAgent</h1>

<p align="center">
  <strong>AI-powered browser automation agent that understands the web.</strong><br/>
  Give it a task in plain English. Watch it execute in a real browser. Take control when needed.
</p>

<p align="center">
  <img src="https://img.shields.io/badge/Next.js-14-000000?style=flat-square&logo=next.js" alt="Next.js" />
  <img src="https://img.shields.io/badge/Playwright-Chromium-2EAD33?style=flat-square&logo=playwright" alt="Playwright" />
  <img src="https://img.shields.io/badge/OpenAI-GPT--4o-412991?style=flat-square&logo=openai" alt="OpenAI" />
  <img src="https://img.shields.io/badge/Anthropic-Claude-D97706?style=flat-square" alt="Anthropic" />
  <img src="https://img.shields.io/badge/TypeScript-Ready-3178C6?style=flat-square&logo=typescript" alt="TypeScript" />
  <img src="https://img.shields.io/badge/License-MIT-green?style=flat-square" alt="MIT License" />
</p>

<p align="center">
  <a href="#quick-start">Quick Start</a> &bull;
  <a href="#features">Features</a> &bull;
  <a href="#how-it-works">How It Works</a> &bull;
  <a href="#architecture">Architecture</a> &bull;
  <a href="#token-compression">Token Compression</a> &bull;
  <a href="#credential-vault">Credential Vault</a>
</p>

---

## What It Does

SurfAgent runs a headless Chromium browser, takes your natural language instructions, and executes them step by step. It navigates websites, fills forms, clicks buttons, handles logins, and completes complex multi-step workflows — all while you watch live via screenshot streaming.

When it hits a CAPTCHA, needs login credentials, or encounters something it can't handle — it pauses and lets you take control directly from the web UI. Click on the screenshot to interact, solve the problem, and hand back.

---

## Quick Start

```bash
# Clone
git clone https://github.com/vikast908/Surfagent.git
cd Surfagent

# Backend
cd backend
npm install
npx playwright install chromium
cp .env.example .env  # Add your API key

# Frontend
cd ../frontend
npm install

# Run (two terminals)
cd backend && npm run dev     # Terminal 1
cd frontend && npm run dev    # Terminal 2

# Open http://localhost:3000
```

**Set your API key** in `backend/.env`:
```env
LLM_PROVIDER=openai
OPENAI_API_KEY=sk-...
VAULT_SECRET=your-strong-secret-here
```

---

## Features

### Core

| Feature | Description |
|---------|-------------|
| **Natural Language Tasks** | "Go to LinkedIn and search for product manager jobs in Mumbai" |
| **Live Browser Stream** | JPEG screenshots at 2fps via WebSocket |
| **Interactive Manual Control** | Click, scroll, type directly on the browser screenshot |
| **17 Action Types** | goto, click, type, hover, scroll, type_slowly, select_option, switch_tab, set_viewport, wait_for_network, check_validation, dismiss_overlay, and more |
| **Accessibility Tree** | Uses Playwright's a11y API for reliable element targeting |
| **Multi-Provider LLM** | OpenAI (GPT-4o) or Anthropic (Claude Sonnet) |

### Smart Automation

| Feature | Description |
|---------|-------------|
| **30+ Blocker Detection** | CAPTCHA, login walls, payment flows, OAuth, OTP, file uploads |
| **Auto Login with Vault** | Encrypted credential storage, auto-fills on login pages |
| **Multi-Step Login** | Handles email-first → password-next flows (Google, Coursera) |
| **Sensitive Action Guard** | Pauses before clicking delete, purchase, checkout, pay |
| **Stuck Detection** | Detects when page hasn't changed, warns LLM to change approach |
| **Failed Action Memory** | Tracks what failed, prevents LLM from repeating mistakes |
| **Validation Error Detection** | Reads form errors, feeds to LLM for re-fill |

### Context & Cost Management

| Feature | Description |
|---------|-------------|
| **Context Window Management** | Tiered memory with Task Ledger — never runs out of context |
| **TurboQuant Compression** | ~70% fewer tokens per page state |
| **Differential Encoding** | Only sends changed elements between steps |
| **Session Logging** | Every action logged with timestamps, metrics, error traces |

### UI / UX

| Feature | Description |
|---------|-------------|
| **Resizable Panels** | Drag divider between chat and browser |
| **New Chat** | One-click to start fresh |
| **Settings Panel** | Manage saved credentials (add, edit, delete) |
| **Task Persistence** | Messages saved to localStorage across sessions |
| **Click Feedback** | Purple ripple on screenshot clicks |
| **Sound Notifications** | Tone on task complete/fail |
| **Export Session** | Download chat as JSON |
| **Editable URL Bar** | Type a URL and navigate directly |
| **Keyboard Shortcuts** | Escape to hand back control |
| **Reconnection Toast** | Notifies when WebSocket recovers |

---

## How It Works

### Agent Loop

```
User instruction
  → LLM plans 1-3 actions
    → Validate actions (skip malformed ones)
      → Check for blockers (CAPTCHA, login, payment)
        → Execute in browser with 60s timeout
          → Capture page state (DOM + accessibility tree)
            → Compress state (~70% token reduction)
              → Feed back to LLM
                → Repeat until done or max steps
```

### Element Selection Strategy

The agent uses multiple strategies per attempt, rotating on failure:

```
1. Accessibility tree  →  [button] "Apply Now"       (most reliable)
2. Visible text match  →  getByText("Sign In")
3. Role + name         →  getByRole("link", "Jobs")
4. Aria-label          →  [aria-label="Search"]
5. Placeholder         →  getByPlaceholder("Search")
6. CSS selector        →  button.submit              (last resort)
```

### Context Window Management

The agent never runs out of context, even on 50+ step tasks:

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

When conversation exceeds budget, old messages are parsed into a structured **Task Ledger** (pages visited, actions taken, outcomes) and dropped. The LLM always knows what happened before.

### Token Compression (TurboQuant-Inspired)

Inspired by [Google's TurboQuant](https://research.google/blog/turboquant-redefining-ai-efficiency-with-extreme-compression/) — keep the signal, drop the noise:

| Technique | Example | Savings |
|-----------|---------|---------|
| Element shorthand | `<button role="button" type="submit" aria-label="Sign In">Sign In</button>` → `btn "Sign In" [submit]` | 73% |
| JSON key compression | `title, url, pageType` → `t, u, pt` | 15% |
| Deduplication | 120 elements → ~80 unique | 33% |
| Differential encoding | Full list → only new/changed + `unchanged: 45` | 50% |

**Result:** ~70% fewer tokens per step = ~70% cost reduction on page state payloads.

---

## Credential Vault

Encrypted local credential storage for auto-login:

- **AES-256-GCM** encryption at rest
- **Auto-fill** when login page detected — matches by domain
- **Multi-step login** support (email-first, then password)
- **Never sent to LLM** — credentials go directly to browser
- **Settings panel** in UI — add, edit, delete saved logins
- **Save on login** — checkbox to save credentials when entering them

```
Settings (gear icon) → + Add
  Domain: linkedin.com
  Username: your-email
  Password: ••••••••
  [Save Credentials]
```

Next time the agent hits LinkedIn login → auto-fills from vault → continues task.

---

## Architecture

```
SurfAgent/
├── backend/
│   ├── server.js          WebSocket server — routes messages, manages lifecycle
│   ├── agent.js           LLM agent loop — planning, execution, recovery
│   ├── browser.js         Playwright — 17 actions, a11y tree, blocker detection
│   ├── logger.js          Session logging with async batched writes
│   ├── vault.js           AES-256-GCM encrypted credential storage
│   ├── logs/              Session logs (gitignored)
│   └── .env               API keys + vault secret (gitignored)
│
├── frontend/
│   ├── src/app/
│   │   ├── page.tsx       Main page — state, WebSocket, resizable layout
│   │   ├── layout.tsx     Root layout
│   │   └── globals.css    Animations, ripple effects
│   ├── src/components/
│   │   ├── ChatPanel.tsx  Chat, steps, credentials, examples, copy, export
│   │   └── BrowserView.tsx Interactive browser with click/scroll/type
│   ├── src/hooks/
│   │   └── useWebSocket.ts Auto-reconnecting WebSocket with heartbeat
│   └── tailwind.config.ts Calm Intelligence design system
│
├── plan.md                Build plan
├── prd.txt                Product requirements
└── design.txt             Design system spec
```

---

## Design System

**Calm Intelligence v2** — designed for AI agent interfaces.

| Token | Value | Usage |
|-------|-------|-------|
| `bg` | `#0B0F14` | Primary background |
| `surface` | `#111827` | Panels, cards |
| `elevated` | `#1F2937` | Inputs, hover states |
| `accent` | `#4F46E5` | Primary actions, focus |
| `success` | `#22C55E` | Completed, connected |
| `warning` | `#F59E0B` | Paused, Take Control |
| `error` | `#EF4444` | Failed, Stop |

Typography: **Inter** for UI, **JetBrains Mono** for logs/code. Animations: 150-200ms, functional only.

---

## Tech Stack

| Layer | Technology |
|-------|-----------|
| Frontend | Next.js 14, React 18, Tailwind CSS, TypeScript |
| Backend | Node.js (ES Modules) |
| Browser | Playwright (Chromium, headless) |
| LLM | OpenAI GPT-4o / Anthropic Claude Sonnet |
| Communication | WebSocket with 30s heartbeat |
| Streaming | JPEG screenshots at 2fps |
| Encryption | AES-256-GCM (Node.js crypto) |

---

## Session Logs

Every task logged to `backend/logs/`:

**JSON log** — full structured record:
```json
{
  "sessionId": "2026-04-11T14-30-22_a3f2",
  "task": "go to linkedin and search for PM jobs",
  "entries": [
    { "type": "action", "action": "goto", "detail": "Navigate to linkedin.com" },
    { "type": "action_result", "status": "done", "result": "Navigated [450ms]" },
    { "type": "action_error", "error": "element not visible", "pageUrl": "..." }
  ]
}
```

**Summary file** — human-readable:
```
=== SurfAgent Session Summary ===
Task: go to linkedin and search for PM jobs
Status: completed | Duration: 45.2s | Actions: 12 | Errors: 1
```

---

## Edge Cases Handled

| Category | What's Covered |
|----------|---------------|
| Custom UI | React Select, custom dropdowns, shadow DOM |
| Typeahead | Slow typing with suggestion wait |
| Hover menus | Hover action to reveal hidden content |
| Multi-tab | New tab detection, switch, close |
| Mobile layouts | Viewport switching |
| Infinite scroll | Scroll + lazy load detection |
| Form validation | HTML5 + visible error detection |
| Redirect loops | URL history tracking |
| Anti-automation | Human-like delays, stealth flags |
| Payment iframes | Stripe/Razorpay/PayPal detection |
| OAuth/OTP/Magic Link | Auth type detection + user handoff |

---

## Contributing

1. Fork the repo
2. Create a feature branch
3. Make your changes
4. Submit a PR

---

## License

MIT

---

<p align="center">
  Built with Playwright, Next.js, and LLM APIs.<br/>
  <sub>If the agent understands how websites work, it can operate on any site.</sub>
</p>
