<p align="center">
  <img src="frontend/src/app/icon.svg" width="96" alt="SurfAgent logo: a mouse pointer riding a wave" />
</p>

<h1 align="center">SurfAgent</h1>

<p align="center">
  <strong>AI-powered browser automation agent that understands the web.</strong><br/>
  Give it a task in plain English. Watch it execute in a real browser. Take control when needed.
</p>

<p align="center">
  <img src="https://img.shields.io/badge/Next.js-14-000000?style=flat-square&logo=next.js" alt="Next.js" />
  <img src="https://img.shields.io/badge/Playwright-Chromium-2EAD33?style=flat-square&logo=playwright" alt="Playwright with Chromium" />
  <img src="https://img.shields.io/badge/OpenAI-GPT--4o-412991?style=flat-square&logo=openai" alt="OpenAI" />
  <img src="https://img.shields.io/badge/Anthropic-Claude-D97706?style=flat-square" alt="Anthropic" />
  <img src="https://img.shields.io/badge/DeepSeek-OpenAI--compatible-4F46E5?style=flat-square" alt="DeepSeek" />
  <img src="https://img.shields.io/badge/OpenRouter-Many%20models-0B5440?style=flat-square" alt="OpenRouter" />
  <img src="https://img.shields.io/badge/TypeScript-Ready-3178C6?style=flat-square&logo=typescript" alt="TypeScript" />
  <img src="https://img.shields.io/badge/License-MIT-green?style=flat-square" alt="MIT License" />
</p>

<p align="center">
  <a href="#quick-start">Quick Start</a> &bull;
  <a href="#features">Features</a> &bull;
  <a href="#configuration">Configuration</a> &bull;
  <a href="#how-it-works">How It Works</a> &bull;
  <a href="#architecture">Architecture</a> &bull;
  <a href="#saved-logins">Saved Logins</a>
</p>

<p align="center">
  <img src="docs/screenshots/working.png" width="900" alt="SurfAgent comparing flights: the task and results on the left, the live page on the right, and a green Working strap with Pause, Take control and Stop." />
</p>

---

## Quick Start

You need Node.js 20 or later and an API key from Anthropic, OpenAI, DeepSeek or OpenRouter.

```bash
git clone https://github.com/vikast908/Surfagent.git
cd Surfagent
npm ci                                      # installs both parts and Chromium
cp backend/.env.example backend/.env        # then add your API key and set LLM_PROVIDER
npm start
```

SurfAgent starts its server and web app, waits until both respond, and opens a link that connects your browser. The link works once, and SurfAgent accepts one browser at a time. Logs, history and saved logins stay in `~/.surfagent`.

SurfAgent isn't published on npm. **The npm package called `surfagent` is a different project**, so don't run `npx surfagent`.

To run the two parts separately while developing, open the `#pair=` link that the backend prints:

```bash
npm run dev:backend     # agent server on :8080
npm run dev:frontend    # web app on :3000
```

---

## What It Does

SurfAgent runs a real browser without a window and streams the live view into the UI. It takes your natural language instructions and executes them step by step. It navigates websites, fills forms, clicks buttons, handles logins, and completes complex multi-step tasks while you watch.

When it hits a CAPTCHA, needs login credentials, or encounters something it can't handle — it pauses and lets you take control directly from the web UI. Click on the screenshot to interact, solve the problem, and hand back.

---

## The browser

The agent uses Playwright's **Chromium** by default. `npm ci` installs it, and `npm run install:browser` installs it again.

**[Blood Browser](https://github.com/context-dot-dev/blood-browser)** is an experimental alternative:

```bash
npm run install:blood        # downloads version 0.1.1 and checks its SHA-256
# then set BROWSER_ENGINE=blood in backend/.env
```

- **Windows:** Blood Browser has no server mode on Windows, so it goes into a small WSL distribution named `surfagent-browser`, which can't see your Windows drives. You need the "Windows Subsystem for Linux" feature, but not virtualization. Remove it with `wsl --unregister surfagent-browser`.
- **Linux (glibc 2.28 or later) and Apple silicon Macs:** it goes into `~/.surfagent/blood-browser`. This path hasn't been tested yet.

Blood Browser is new, and its authors say it hasn't had a security audit and shouldn't be relied on for secrets. Think twice before signing in to accounts that matter. Some heavy pages are slow or run out of memory, and sites that block automated browsers may block it.

Each browser keeps its own site sign-ins.

---

## Configuration

Backend config lives in `backend/.env` (copy from `backend/.env.example`); frontend config in `frontend/.env.local` (copy from `frontend/.env.example`).

### Backend — `backend/.env`

| Variable | Default | Description |
|----------|---------|-------------|
| `LLM_PROVIDER` | `anthropic` | `anthropic` · `openai` · `deepseek` · `openrouter` |
| `ANTHROPIC_API_KEY` | — | Required when provider is `anthropic` |
| `OPENAI_API_KEY` | — | Required when provider is `openai` |
| `DEEPSEEK_API_KEY` | — | Required when provider is `deepseek` (OpenAI-compatible, text-only) |
| `OPENROUTER_API_KEY` | — | Required when provider is `openrouter`: one key for models from many companies. Pages go through OpenRouter to the company that runs the model |
| `LLM_MODEL` | per-provider | Override the model. The defaults are `claude-sonnet-5-6`, `gpt-4o`, `deepseek-chat` and, for OpenRouter, `~anthropic/claude-sonnet-latest`. OpenRouter names have the form `company/model`; pick one that [supports tools](https://openrouter.ai/models?supported_parameters=tools) |
| `LLM_BASE_URL` | per-provider | Override API base URL (OpenAI-compatible providers) |
| `LLM_VISION` | `on` (`off` for deepseek) | Feed page screenshots to the model. Set it to `off` for an OpenRouter model that can't read images |
| `BROWSER_ENGINE` | `chromium` | `chromium` · `blood` (see [The browser](#the-browser)) |
| `BLOOD_PRIVATE_NETWORKS` | `off` | Blood Browser only: `on` lets pages reach this computer and your local network, for example a site you're developing |
| `HEADLESS` | `true` | Chromium only: `false` opens a real window for debugging |
| `PORT` | `8080` | Agent server port (listens on this computer only) |
| `FRONTEND_PORT` | `3000` | Web app port. Set it in your shell when using `npm start` |
| `ALLOWED_ORIGINS` | — | Extra web app origins allowed to connect, comma separated |
| `VAULT_SECRET` | random, per install | Encryption secret for saved logins. Without it, SurfAgent uses the key it creates in `~/.surfagent/install.json` |

### Frontend — `frontend/.env.local`

| Variable | Default | Description |
|----------|---------|-------------|
| `NEXT_PUBLIC_WS_PORT` | `8080` | Agent server port. `npm start` sets it for you |

---

## Features

### Tasks

| Feature | Description |
|---------|-------------|
| **Plain-language tasks** | "Go to LinkedIn and search for product manager jobs in Mumbai" |
| **Live page** | The agent's browser at full width, updated about twice a second |
| **Results as they come** | Extracted data appears in the chat, and the answer ends the run |
| **Steps and reasons** | Every step in plain words, newest first, beside the reason, risk and confidence |
| **History** | The last 30 runs with their steps. Any of them can be run again |
| **Macros** | Save a task and run it with one click |

### Staying in charge

| Feature | Description |
|---------|-------------|
| **Take control** | Click, scroll and type on the live page, then hand back. Works on a phone-sized screen too |
| **Approval** | Asks before buying, deleting, sending or submitting, based on the real page control. Each approval covers one action |
| **Blockers** | A CAPTCHA, payment page, certificate warning or "access denied" page hands control to you |
| **Pause and Stop** | Always in the same place, under the live page |
| **Recovery** | Reconnects to the running task and any open request, and restarts a browser that has crashed |

### How the agent copes

| Feature | Description |
|---------|-------------|
| **Two views of the page** | Page text and controls, plus a screenshot for models that can see (`LLM_VISION`) |
| **Stuck detection** | Notices when a page hasn't changed or an action keeps failing, and tries another way |
| **Form errors** | Reads validation messages and corrects the fields |
| **Long tasks** | Older steps are condensed into a ledger, so the conversation stays inside a 90k-token budget. A run ends after 30 steps |
| **Compact page state** | Short element names, no duplicates, and limits on how much of a long page is sent |

### Interface

Light and dark themes, a command palette (⌘/Ctrl+K), chat export, optional sounds, and full keyboard use. It respects the reduced motion and reduced transparency settings.

---

## How It Works

```
Your task
  → the model plans 1 to 3 actions and says why
    → invalid actions are dropped
      → steps that are hard to undo wait for your approval
        → the browser carries them out
          → the new page state goes back to the model
            → repeat until done, stopped, or 30 steps
```

The agent names controls the way a person would, by their text, role or label, and falls back to a CSS selector.

---

## Saved Logins

- **Encrypted** on your computer with AES-256-GCM, in `~/.surfagent/vault.enc`
- **Filled only on the exact site** they were saved for. If several match, you choose
- **Passwords are never sent to the model** or written to logs. The model can see a username that shows on the page
- **Email first, password next** sign-ins work too

Add them under **Settings → Add login**, or tick **Save** when the agent asks you to sign in.

---

## Architecture

```
SurfAgent/
├── cli.js                  Starts both parts and opens the pairing link
├── backend/
│   ├── server.js           HTTP pairing, WebSocket commands and startup
│   ├── runs.js             Owns the active run, its open request and its events
│   ├── agent.js            Plans, acts, observes and recovers
│   ├── browser.js          The agent's browser: actions, page state, blockers, live view
│   ├── blood.js            Starts Blood Browser and connects to it
│   ├── install-blood.js    Installs the pinned Blood Browser release
│   ├── protocol.js         Validates commands and planner actions
│   ├── auth.js             Pairing and the browser session cookie
│   ├── vault.js            Encrypted saved logins
│   ├── store.js            Atomic JSON files
│   ├── logger.js           Session logs in ~/.surfagent/logs
│   ├── config.js           Paths, provider and browser settings
│   ├── test/               Unit and browser tests
│   └── e2e/app.mjs         End-to-end tests against a production build
└── frontend/
    ├── src/app/            Page layout, theme tokens and motion
    ├── src/context/        AgentContext: state and commands
    ├── src/components/     RunStrap, BrowserView, StepFeed, ChatPanel, panels, dialogs,
    │                       LoginPrompt, PairingScreen, CommandPalette, ui
    ├── src/hooks/          WebSocket, dialogs, network status
    ├── src/lib/            Protocol types, run state, step wording, telemetry
    └── test/               Unit tests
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

These are the light theme's values. In the dark theme, Working is `#10644C` and Done is `#1A4235`.

The font is **Archivo**, bundled with the app. The theme follows your system, or pick one in Settings. Animations take 150-320ms, apart from the loading spinner, and each one has a purpose.

---

## Tech Stack

| Layer | Technology |
|-------|-----------|
| Frontend | Next.js 14, React 18, Tailwind CSS, TypeScript |
| Backend | Node.js (ES Modules) |
| Browser | Chromium through Playwright. Blood Browser is optional |
| LLM | OpenAI GPT-4o · Anthropic Claude · DeepSeek · any tool-using model on OpenRouter |
| Communication | WebSocket with acknowledged commands and a 15s heartbeat |
| Streaming | JPEG screenshots, up to 2 a second |
| Encryption | AES-256-GCM (Node.js crypto) |

---

## Documentation

| Doc | What's inside |
|-----|---------------|
| [`docs/UX_SPEC.md`](docs/UX_SPEC.md) | How the interface behaves: every interaction, state, animation and accessibility rule, with the changelog |
| [`DESIGN.md`](DESIGN.md) | How it looks: colors, type, layout and components |
| [`PRODUCT.md`](PRODUCT.md) | Who it is for, what it does and the terms it uses |
| [`design.txt`](design.txt) | "Calm Intelligence", the design philosophy |
| [`GEMINI.md`](GEMINI.md) | Engineering standards |
| [`CLAUDE.md`](CLAUDE.md) | Guide for AI coding agents working in this repo |

---

## Security

- **Passwords never reach the LLM.** Saved logins are AES-256-GCM encrypted at rest (`~/.surfagent/vault.enc`) and filled directly into the browser. Passwords, one-time codes and card fields are covered in screenshots. The model can see other text on the page, including usernames, ordinary form fields and dropdown choices.
- The agent server listens on `127.0.0.1` and accepts one paired browser from an allowed origin. It isn't designed to be exposed to a network.
- To share the code, use `npm pack` or `git archive`. Zipping the folder includes `backend/.env`, build output and other private files.
- `backend/.env` (your API keys) is gitignored — never commit it.
- The agent's browser is **not** a hardened sandbox. Chromium runs with its own sandbox turned off (`--no-sandbox`), so use SurfAgent on computers and accounts you trust, and don't send it to sites you don't.

---

## Contributing

Contributions are welcome!

1. Read [`GEMINI.md`](GEMINI.md) (engineering standards) and [`docs/UX_SPEC.md`](docs/UX_SPEC.md) (UX standards) before making UI changes.
2. Make sure `npm test` passes. It runs the backend tests, the frontend lint, type checks and unit tests, and end-to-end tests against a production build. If you change `backend/browser.js` and have Blood Browser, run it with `BROWSER_ENGINE=blood` too.
3. Keep changes surgical and well-scoped, and never commit secrets.

---

## License

[MIT](LICENSE) © Vikas

---

<p align="center">
  Built with Playwright, Next.js, and LLM APIs.<br/>
  <sub>If the agent understands how websites work, it can operate on any site.</sub>
</p>
