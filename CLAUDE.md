# SurfAgent — project guide for Claude

SurfAgent is an AI browser agent (Manus-style): a Next.js client (`frontend/`) drives a
Playwright-backed Node agent (`backend/`) over a WebSocket, streaming live screenshots while the
user supervises, takes over, and hands back.

## UI / UX work — READ THIS FIRST (non-negotiable)

**`docs/UX_SPEC.md` (v3) is the canonical UX specification and the default UX operating system for
this project. Any change to the interface — new component, restyle, new interaction, animation, copy
— MUST conform to it.**

**Workflow (audit-plan-first):** for any redesign / audit / critique / spec, FIRST produce a short
**UX Audit Plan** (what you'll analyze, areas, deliverables, assumptions, missing info), then **wait
for explicit approval** before producing the redesign. Don't start deliverables immediately.

Before touching UI:
1. Read `docs/UX_SPEC.md`: the operating standard + the relevant journey (§3) + the action's state
   coverage (§4.6).
2. Specify every interaction across the **20 dimensions** (trigger · intent · response · feedback ·
   motion · loading · success · failure · recovery · undo · empty · offline/degraded · permission ·
   latency thresholds · accessibility · keyboard/focus · pointer/hover/pressed · mobile · telemetry ·
   wait/retry/cancel/switch/return-later). If an interaction isn't catalogued, add it **before** code.
3. **Motion** only from §5 tokens + the §5.3 animation table; every new animation needs a row naming
   its purpose (orient / confirm / hierarchy / explain change / reduce latency / build trust /
   comprehension). No purpose → no animation. Honor the reject list.
4. **Color** encodes state only (§3 / tokens in `globals.css` — never hardcode). **Reduced motion AND
   reduced transparency** are release gates (end-state correct at 0ms / without translucency).
   **Destructive/irreversible** → trapped `ConfirmDialog`; in-flight task never silently replaced;
   provide an **undo** or recovery for every destructive op. Secrets never enter logs/telemetry.
5. A control is "done" only when all §4.6 states + keyboard + accessible name are covered.
6. **Proactively** flag missing states, missing recovery, dead ends, silent loads, motion-only
   meaning, accessibility gaps, trust issues, and cognitive-load problems — even if not asked.
   Optimize for production quality, not demo quality.

Core non-negotiables: never leave the user wondering what happened · never show silent loading ·
never trap in a dead end · never jump the UI without explanation · never hide recovery · never use
decorative-only motion · every action gets immediate feedback · every long process shows progress +
meaning · every failure preserves momentum + offers recovery · every AI action is observable,
controllable, explainable.

Telemetry: instrument telemetry-worthy moments via `lib/telemetry.ts` (`track()` + the `T` event
names). When code and the spec disagree, fix one or the other **in the same PR** — never let them
drift. Keep §10 (known limits and engineering rules) and §11 (changelog) current.

Design lineage: `design.txt` ("Calm Intelligence v2") is the philosophical source; `docs/UX_SPEC.md`
is its operational form. `DESIGN.md` describes the look (color, type, components) and `PRODUCT.md` the audience,
scope and terms.

## Browser
The agent drives a browser through Playwright. `BROWSER_ENGINE` = `chromium` (default) | `blood`. Each keeps its own
sign-in file. Blood Browser is optional because it is new and has had no security audit.
`backend/blood.js` starts it on a free local port with a random token, and on Windows inside the WSL distribution
`surfagent-browser`. `backend/install-blood.js` (`npm run install:blood`) installs it: change the version and all
SHA-256 values together. It needs Playwright 1.66.1 or later, because `window.open` hangs with older versions. Open
addresses through `BrowserManager._goto`, which works around a Blood Browser bug. Blood Browser blocks local addresses unless
`BLOOD_PRIVATE_NETWORKS=on`, which the tests set. After a change to `browser.js`, run
`backend/test/browser.test.js` and `backend/e2e/app.mjs` with both engines. The end-to-end tests always use
Chromium as the *user's* browser.

## Backend / LLM providers
`LLM_PROVIDER` = `anthropic` | `openai` | `deepseek` | `openrouter`. Current Claude models reject a forced
`tool_choice`, so the Anthropic and OpenRouter calls use `auto` and the prompt asks for the tool. OpenRouter can report
a failure inside a 200 response. Don't send it an `HTTP-Referer`: that lists the app publicly. DeepSeek is OpenAI-compatible (custom
`baseURL`, default `deepseek-chat`) and **text-only**, so visual grounding is off for it unless `LLM_VISION` is set.
`backend/runs.js` owns the active run: its status, open request (`confirm` or `login`) and events. The
server sends `snapshot`, `run_status`, `run_event`, `browser_state`, `screenshot` and the history, macro and
login lists. It answers a command that has a `requestId` with `ack` or `rejected`, and `ping` with `pong`. Commands are validated in `backend/protocol.js`; the matching client types are in
`frontend/src/lib/protocol.ts`, so change both together. Runs persist to `~/.surfagent/runs.json`.
Run `npm test` from the root before opening a PR. Page state includes a `txt` field
(readable article prose) — keep it populated so text-only models can read content pages. Secrets
(`backend/.env`) are gitignored; never log credentials or send them to the LLM. Engineering/UX
"strict standards" also live in `GEMINI.md`.

## Repo conventions
- Scratch/working docs (`plan.md`, `resume.md`) are gitignored. `resume.md` is the running session
  log — append a dated entry at the top after meaningful work. Durable docs (`README.md`,
  `docs/UX_SPEC.md`, `design.txt`, this file) stay tracked.
- Frontend tokens live in `frontend/src/app/globals.css` (CSS vars) + `tailwind.config.ts`. Never
  hardcode colors/radii — use the tokens.
```
