<p align="center">
  <img src="https://img.shields.io/badge/SurfAgent-AI%20Browser%20Agent-4F46E5?style=for-the-badge&logo=google-chrome&logoColor=white" alt="SurfAgent" />
</p>

<h1 align="center">SurfAgent</h1>

<p align="center">
  <strong>AI-powered browser automation agent that understands the web.</strong><br/>
  Give it a task in plain English. Watch it execute in a real browser. Take control when needed.
</p>

<p align="center">
  <img src="https://img.shields.io/badge/npx-surfagent-4F46E5?style=for-the-badge&logo=npm" alt="npx surfagent" />
</p>

<p align="center">
  <img src="https://img.shields.io/badge/Next.js-14-000000?style=flat-square&logo=next.js" alt="Next.js" />
  <img src="https://img.shields.io/badge/Playwright-Chromium-2EAD33?style=flat-square&logo=playwright" alt="Playwright" />
  <img src="https://img.shields.io/badge/OpenAI-GPT--4o-412991?style=flat-square&logo=openai" alt="OpenAI" />
  <img src="https://img.shields.io/badge/Anthropic-Claude-D97706?style=flat-square" alt="Anthropic" />
  <img src="https://img.shields.io/badge/DeepSeek-OpenAI--compatible-4F46E5?style=flat-square" alt="DeepSeek" />
  <img src="https://img.shields.io/badge/TypeScript-Ready-3178C6?style=flat-square&logo=typescript" alt="TypeScript" />
  <img src="https://img.shields.io/badge/License-MIT-green?style=flat-square" alt="MIT License" />
</p>

<p align="center">
  <a href="#-quick-start-no-install">Quick Start</a> &bull;
  <a href="#features">Features</a> &bull;
  <a href="#configuration">Configuration</a> &bull;
  <a href="#how-it-works">How It Works</a> &bull;
  <a href="#architecture">Architecture</a> &bull;
  <a href="#token-compression">Token Compression</a> &bull;
  <a href="#credential-vault">Credential Vault</a>
</p>

---

## ⚡ Quick Start (No Install)

The fastest way to run SurfAgent is via `npx`. Ensure you have Node.js installed, then run:

```bash
# Set your API key (pick one provider)
export ANTHROPIC_API_KEY=sk-...                                  # Anthropic (Claude) — default
# export OPENAI_API_KEY=sk-...   && export LLM_PROVIDER=openai
# export DEEPSEEK_API_KEY=sk-... && export LLM_PROVIDER=deepseek # OpenAI-compatible, text-only
# Run directly
npx surfagent
```

SurfAgent starts its server and web app, waits until both respond, and opens a link that connects your browser. The link works once, and SurfAgent accepts one browser at a time. All logs and saved credentials are stored locally in `~/.surfagent`.

> **Note:** the `npx` flow requires the package to be published to npm. For local development or contributing, use **Manual Setup** below.

---

## What It Does

SurfAgent runs a Chromium browser **headless by default** — the live view streams into the UI, so no separate window pops up (set `HEADLESS=false` to open the real window for debugging). It takes your natural language instructions and executes them step by step. It navigates websites, fills forms, clicks buttons, handles logins, and completes complex multi-step workflows — all while you watch live via screenshot streaming.

When it hits a CAPTCHA, needs login credentials, or encounters something it can't handle — it pauses and lets you take control directly from the web UI. Click on the screenshot to interact, solve the problem, and hand back.

---

## 🛠️ Manual Setup

```bash
# Clone
git clone https://github.com/vikast908/Surfagent.git
cd Surfagent

# Install dependencies for both parts
npm ci            # also installs both parts and the matching Chromium

# Configure the backend
cd backend
cp .env.example .env     # add your API key + set LLM_PROVIDER
cd ..

# (optional) configure the frontend
cp frontend/.env.example frontend/.env.local

# Run both (backend + frontend, opens the UI)
npm start

# …or run them separately for development:
# npm run dev:backend     # WebSocket server + headless browser on :8080
# npm run dev:frontend    # Next.js UI on :3000
```

---

## Configuration

Backend config lives in `backend/.env` (copy from `backend/.env.example`); frontend config in `frontend/.env.local` (copy from `frontend/.env.example`).

### Backend — `backend/.env`

| Variable | Default | Description |
|----------|---------|-------------|
| `LLM_PROVIDER` | `anthropic` | `anthropic` · `openai` · `deepseek` |
| `ANTHROPIC_API_KEY` | — | Required when provider is `anthropic` |
| `OPENAI_API_KEY` | — | Required when provider is `openai` |
| `DEEPSEEK_API_KEY` | — | Required when provider is `deepseek` (OpenAI-compatible, text-only) |
| `LLM_MODEL` | per-provider | Override model (e.g. `gpt-4o`, `deepseek-chat`, `claude-sonnet-4-…`) |
| `LLM_BASE_URL` | per-provider | Override API base URL (OpenAI-compatible providers) |
| `LLM_VISION` | `on` (`off` for deepseek) | Feed page screenshots to the model (needs a vision-capable model) |
| `HEADLESS` | `true` | Run the browser headless (streamed to the UI). `false` opens a real window for debugging |
| `PORT` | `8080` | Agent server port (listens on this computer only) |
| `FRONTEND_PORT` | `3000` | Web app port. Set it in your shell when using `npm start` |
| `ALLOWED_ORIGINS` | — | Extra web app origins allowed to connect, comma separated |
| `VAULT_SECRET` | random, per install | Encryption secret for saved logins. Without it, SurfAgent uses the key it creates in `~/.surfagent/install.json` |

### Frontend — `frontend/.env.local`

| Variable | Default | Description |
|----------|---------|-------------|
| `NEXT_PUBLIC_WS_PORT` | `8080` | Agent server port. `npm start` sets it for you |

When you run the two parts separately, open the `#pair=` link printed by the backend.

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
| **Visual Grounding** | Feeds the page screenshot to the model so it can *see* canvas, icons, charts, and layout — not just the DOM (toggle with `LLM_VISION`) |
| **Multi-Provider LLM** | OpenAI (GPT-4o), Anthropic (Claude), or DeepSeek (`deepseek-chat`, OpenAI-compatible, text-only) — set `LLM_PROVIDER` |

### Smart Automation

| Feature | Description |
|---------|-------------|
| **Blocker Detection** | Visible CAPTCHAs and short blocking pages (payment, access denied, certificate errors) hand control to you |
| **Saved Logins** | Encrypted, and filled only on the exact site they were saved for |
| **Multi-Step Login** | Handles email-first → password-next flows (Google, Coursera) |
| **Sensitive Action Guard** | Asks before buying, deleting, sending or submitting, based on the real page control |
| **Stuck Detection** | Detects when page hasn't changed, warns LLM to change approach |
| **Failed Action Memory** | Tracks what failed, prevents LLM from repeating mistakes |
| **Validation Error Detection** | Reads form errors, feeds to LLM for re-fill |

### Agent Observability & Trust (v2.1)

| Feature | Description |
|---------|-------------|
| **Current Stage** | Navigating, Reading, Acting or Checking, shown with the current action |
| **Streamed Results** | Extracted data appears in the chat as it's gathered |
| **Self-Correction Visibility** | Surfaces "that didn't work — trying a different approach" on failures/stuck pages |
| **"What Changed" Summary** | Post-run recap of actions taken, pages visited, and key facts |
| **Approval Gate** | Approve, I'll do it, or Skip. Each approval covers one action on one target |
| **Run History + Re-run** | Past runs persisted to `~/.surfagent/runs.json`; one-click re-run |

### Context & Cost Management

| Feature | Description |
|---------|-------------|
| **Context Window Management** | Tiered memory with Task Ledger — never runs out of context |
| **TurboQuant Compression** | ~70% fewer tokens per page state |
| **Session Logging** | Every action logged with timestamps, metrics, error traces |

### UI / UX

| Feature | Description |
|---------|-------------|
| **Resizable Panels** | Drag divider between chat and browser |
| **Clear Chat** | Clears the conversation, with Undo. History is kept |
| **Settings Panel** | Manage saved credentials (add, edit, delete) |
| **Task Persistence** | Messages saved to localStorage across sessions |
| **Sound Notifications** | Tone on task complete/fail |
| **Export Session** | Download chat as JSON |
| **Editable URL Bar** | Type a URL and navigate directly |
| **Keyboard Shortcuts** | Escape to hand back control |
| **Reconnection** | Restores the run and any open request after a dropped connection |
| **Command Palette** | ⌘/Ctrl+K to run any action or macro — keyboard-first |
| **Instruction History** | ↑/↓ in the task input recalls previous instructions |
| **Soft-Undo** | "Undo" toast restores a cleared chat |
| **Offline / Disconnect Banner** | Always-visible recovery when the network or server drops |
| **Accessibility** | Focus-trapped dialogs, skip-to-content, reduced-motion & reduced-transparency aware |
| **Stall Signal** | "Still working…" when a step runs long, so silence never reads as a freeze |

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
- **Auto-fill** on the exact site only. Several matches are offered as choices
- **Multi-step login** support (email-first, then password)
- **Never sent to LLM** — credentials go directly to browser
- **Settings panel** in UI — add, edit, delete saved logins
- **Save on login** — checkbox to save credentials when entering them

```
Settings → Add login
  Site: linkedin.com
  Username: your-email
  Password: ••••••••
  [Save login]
```

Next time the agent hits LinkedIn login → auto-fills from vault → continues task.

---

## Architecture

```
SurfAgent/
├── cli.js                 Root orchestrator for npx usage
├── CLAUDE.md              Project guide + UI/UX governance for AI agents
├── docs/UX_SPEC.md        Canonical UX specification (v2.1)
├── backend/
│   ├── server.js          HTTP pairing, WebSocket commands and startup
│   ├── runs.js            Owns the active run, its open request and its events
│   ├── auth.js            Pairing and the browser session cookie
│   ├── protocol.js        Validates commands and planner actions
│   ├── store.js           Atomic JSON files
│   ├── agent.js           LLM agent loop — planning, execution, recovery
│   ├── browser.js         Playwright — 17 actions, a11y tree, blocker detection
│   ├── config.js          Paths and provider settings
│   ├── logger.js          Session logging (stores in ~/.surfagent/logs)
│   ├── vault.js           AES-256-GCM encrypted vault (stores in ~/.surfagent)
│   └── .env               API keys + vault secret (gitignored)
│
├── frontend/
│   ├── src/app/
│   │   ├── page.tsx       Main layout (consumes AgentContext)
│   │   ├── layout.tsx     Root layout with AgentProvider
│   │   └── globals.css    Theme tokens and motion
│   ├── src/context/
│   │   └── AgentContext.tsx Global state management & WebSocket logic
│   ├── src/components/
│   │   ├── ChatPanel.tsx  Tasks, answers, examples, task box, copy, export
│   │   ├── BrowserView.tsx Live page with click/scroll/type
│   │   ├── RunStrap.tsx   Who has control, the current step, run controls
│   │   ├── StepFeed.tsx   Steps and the reasons for them
│   │   ├── dialogs.tsx    Approval sheet and confirmations
│   │   ├── panels.tsx     History, macros, settings
│   │   └── CommandPalette.tsx ⌘/Ctrl+K command palette
│   ├── src/hooks/
│   │   ├── useWebSocket.ts Auto-reconnecting WebSocket with heartbeat
│   │   ├── useDialog.ts  Modal focus, Escape and restore
│   │   └── useOnlineStatus.ts Network reachability
│   ├── src/lib/
│   │   ├── plainSteps.ts  Step wording for people
│   │   └── telemetry.ts   Pluggable interaction telemetry
│   └── tailwind.config.ts Design tokens as Tailwind classes
```

---

## Design System

The look is built around one strap under the live page. Its color says who has control. [`DESIGN.md`](DESIGN.md) covers colors, type and components, and [`docs/UX_SPEC.md`](docs/UX_SPEC.md) covers behavior, motion, states and accessibility.

| Strap | Value | Meaning |
|-------|-------|---------|
| Green | `#0B5440` | The agent is working |
| Blue | `#1C4ABA` | You have control |
| Yellow | `#FFC42E` | It needs an answer from you |
| Pale green | `#C4E9D6` | Done |
| Red | `#A01A1A` | Failed or disconnected |

The font is **Archivo**, bundled with the app. The theme follows your system, or pick one in Settings. Animations take 150-320ms and each one has a purpose.

---

## Tech Stack

| Layer | Technology |
|-------|-----------|
| Frontend | Next.js 14, React 18, Tailwind CSS, TypeScript |
| Backend | Node.js (ES Modules) |
| Browser | Playwright (Chromium, headless — streamed to UI; `HEADLESS=false` for a window) |
| LLM | OpenAI GPT-4o · Anthropic Claude · DeepSeek (OpenAI-compatible) |
| Communication | WebSocket with acknowledged commands and a 15s heartbeat |
| Streaming | JPEG screenshots at 2fps |
| Encryption | AES-256-GCM (Node.js crypto) |

---

## Documentation

| Doc | What's inside |
|-----|---------------|
| [`docs/UX_SPEC.md`](docs/UX_SPEC.md) | Canonical UX spec — microinteractions, motion, state machines, accessibility |
| [`design.txt`](design.txt) | "Calm Intelligence" design philosophy |
| [`GEMINI.md`](GEMINI.md) | Engineering & UX strict standards |
| [`CLAUDE.md`](CLAUDE.md) | Guide for AI coding agents working in this repo |
| [`prd.txt`](prd.txt) | Original product requirements (historical) |

---

## Security

- **Credentials never reach the LLM.** Saved logins are AES-256-GCM encrypted at rest (`~/.surfagent/vault.enc`) and filled directly into the browser — never sent to the model or written to logs. Page state sent to the model says only that a field is filled, not what it contains.
- The agent server listens on `127.0.0.1` and accepts one paired browser from an allowed origin. It isn't designed to be exposed to a network.
- To share the code, use `npm pack` or `git archive`. Zipping the folder includes `backend/.env`, build output and other private files.
- `backend/.env` (your API keys) is gitignored — never commit it.
- The browser uses automation-detection mitigations but is **not** a hardened sandbox; run it on machines and accounts you trust.

---

## Contributing

Contributions are welcome!

1. Read [`GEMINI.md`](GEMINI.md) (engineering standards) and [`docs/UX_SPEC.md`](docs/UX_SPEC.md) (UX standards) before making UI changes.
2. Make sure `npm test` passes. It runs the backend tests, frontend lint and type checks, and browser tests against a production build.
3. Keep changes surgical and well-scoped, and never commit secrets.

---

## License

[MIT](LICENSE) © Vikas

---

<p align="center">
  Built with Playwright, Next.js, and LLM APIs.<br/>
  <sub>If the agent understands how websites work, it can operate on any site.</sub>
</p>
