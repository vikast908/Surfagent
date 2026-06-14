# SurfAgent — Production UX Specification (v2)

> **Status:** Canonical. Source of truth for every microinteraction, state, and animation.
> All UI/UX work — human or AI — must conform. Supersedes v1.
> **Workflow:** Any redesign/audit/critique starts with a short **UX Audit Plan**, then waits for
> approval, before producing deliverables. (Established 2026-06-14.)
> **Audience:** product + interaction designers and frontend engineers.
> **Scope:** the web client (`frontend/`), grounded in the real components
> (`app/page.tsx`, `components/{ChatPanel,BrowserView,CommandPalette}.tsx`,
> `context/AgentContext.tsx`, `hooks/{useWebSocket,useFocusTrap,useOnlineStatus}.ts`,
> `lib/telemetry.ts`, `app/globals.css`, `tailwind.config.ts`).
> **Lineage:** `design.txt` ("Calm Intelligence v2") → this operational spec.

**What changed in v2 (shipped this pass — see §11 for the diff):** dialog focus-trap + focus
restore · global offline/disconnected banner with Reconnect · restart freeze-frame (no blanking) ·
first-paint skeleton · `↑/↓` instruction history · `⌘/Ctrl+K` command palette · soft-undo for Clear
chat · toast queue (stacked, max 3) · latency/stall "still working" signal · skip-to-content link ·
`prefers-reduced-transparency` fallbacks · a pluggable telemetry layer instrumenting the
telemetry-worthy moments.

**What changed in v2.1 (backend agentic loop — shipped & verified):** stage rail (Navigating ·
Reading · Acting · Verifying) · streamed partial results · self-correction visibility · a "what
changed" run summary · a per-action confidence gate (Approve / I'll do it / Skip) · run history +
one-click re-run. The agent now emits `stage`, `partial_result`, `self_correction`, `summary`,
`confirm_action`, and `run_history`; the client renders each. (Limitation: deterministic
retry-from-arbitrary-step mid-run isn't feasible with live browser state — replay = re-run the
instruction.)

---

## The operating standard (applies to all future design work)

Evaluate every flow, component, state, and interaction against this bar:

**Never** leave the user wondering what happened · show silent loading · trap the user in a dead end
· make the UI jump without explanation · hide a recovery path · use decorative-only motion.
**Always** give immediate feedback · show progress + meaning for long work · preserve momentum and
offer recovery on failure · make every AI action observable, controllable, explainable.

**UX layers we design for:** cognitive-load reduction · uncertainty reduction · information scent ·
spatial continuity · progressive disclosure · anticipatory design · perceived intelligence ·
emotional reassurance · error prevention · error recovery · trust-building · power-user mastery.

**Heuristics:** Nielsen · Fitts · Hick · Gestalt · WCAG 2.2 · strong focus management · clear
affordances · predictable patterns · obvious recovery.

**Every interaction is specified across 20 dimensions:** trigger · user intent · system response ·
immediate feedback · motion · loading · success · failure · recovery · undo · empty · offline/degraded
· permission/access · latency thresholds · accessibility · keyboard & focus order · pointer/hover/
pressed · mobile/touch · telemetry · wait/retry/cancel/switch/return-later behavior.

---

## 1. UX diagnosis (concise)

SurfAgent is an **autonomous agent that operates a real browser for the user**. It is already
unusually mature: a cognitive panel (Intent → Plan → Confidence/Risk → Memory), optimistic control
transitions, an in-stream error model, reduced-motion support, `aria-live` status, a vault, and
macros. The dominant risk in this product class is **not aesthetics — it's loss of trust and loss of
control during the seconds the agent is acting on the user's behalf.**

The v1 audit found the bones excellent and the gaps concentrated in three places: (a) **dead-end and
silence moments** (a 50-retry disconnect with no global recovery; mid-run silence reading as a
freeze; a blanked frame on restart), (b) **missing recovery/undo** (clear-chat was irreversible),
and (c) **power-user + a11y ceilings** (no command palette, no history recall, no focus trap, no skip
link). v2 closes all of these on the frontend; what remains (§10) needs backend event support.

**Verdict:** evolve, don't rebuild. No surface should be removed. One feature is over-scoped vs.
value and is flagged for *simplification not deletion* (per-character manual typing — §7).

## 2. Problems found (prioritized) — and disposition

| # | Problem (heuristic) | Severity | Disposition |
|---|---|---|---|
| 1 | Disconnect dead-end: after 50 retries, recovery lived only inside the browser empty state; chat side just disabled the input ("Visibility of system status", "Help users recover"). | High | **Fixed** — global offline/disconnected banner + Reconnect, always visible. |
| 2 | Mid-run silence indistinguishable from a freeze (no latency threshold). | High | **Fixed** — 12s stall detector → "Still working…" in the status bar + `aria-live` + `task_stall` telemetry. |
| 3 | Clear chat irreversible (no undo). | High | **Fixed** — soft-undo: snapshot + 6s "Undo" toast. |
| 4 | Dialogs auto-focused confirm but didn't trap Tab or restore focus (WCAG 2.4.3). | High | **Fixed** — `useFocusTrap` cycles + restores to trigger. |
| 5 | Restart blanked the workspace ("don't make the UI jump"). | Med | **Fixed** — freeze-frame: last frame dimmed + "Restarting…" until a fresh frame arrives. |
| 6 | No keyboard-first command surface; no instruction recall (power-user ceiling). | Med | **Fixed** — `⌘/Ctrl+K` palette; `↑/↓` history in the input. |
| 7 | No skip link; first-paint regions showed bare text, not a skeleton. | Med | **Fixed** — skip-to-content; `skeleton-frame` shimmer on the browser frame while connecting. |
| 8 | A single toast could clobber another; state meaning could rely on translucency over a busy screenshot. | Low | **Fixed** — toast queue (max 3, stacked); `prefers-reduced-transparency` solid fallbacks. |
| 9 | No interaction telemetry. | Low | **Fixed** — pluggable `track()` layer; canonical event names instrumented. |
| 10 | Per-character manual typing is fiddly and a11y-opaque. | Low | **Spec'd for simplification** (§7), not removed. |
| 11 | Replay / step-back / partial-results / "what changed" (promised in `design.txt`) absent. | Med | **Backend-dependent** — designed in §9, backlog in §10. |

## 3. Redesigned microinteraction system

Two formats. **3a** runs the flagship journeys through all 20 dimensions. **3b** is the compact
catalog for every remaining action. Status: ✅ shipped · 🟡 partial · 🔵 backend-dependent.

### 3a. Flagship journeys (20-dimension)

**J1 · Submit a task** ✅
1 *Trigger* `Enter`/Send in `#task-input`. 2 *Intent* "do this in the browser." 3 *Response*
`dispatchTask`: clear prior plan/steps/memory, push user msg, send `task`, **optimistically** set
`running`. 4 *Feedback* user bubble slide-in; status pill→accent+pulse; Current-Task strip appears.
5 *Motion* 200ms `ease-out` slide-in. 6 *Loading* live-step block w/ spinner as `thinking`/`action`
stream; **after 12s idle → "Still working…"**. 7 *Success* agent message replaces spinner; steps→✓;
"Task completed" toast + 800Hz. 8 *Failure* in-stream `role="alert"` card; failed step→✗; "Task
failed" toast/tone; frame error overlay. 9 *Recovery* read reason, edit, re-send. 10 *Undo* n/a
(starting a task is not destructive; replacing a running one is gated — J3). 11 *Empty* pre-send,
the hero + 3 prefill examples teach the input. 12 *Offline/degraded* input disabled + global banner;
queued intent stays in the field. 13 *Permission* credential request appears inline if login needed
(J5). 14 *Latency* optimistic `running` < 16ms; stall threshold 12s. 15 *A11y* `sr-only` label;
`role="log" aria-live="polite"`; alert card is `role="alert"`. 16 *Keyboard* `Enter` send; `↑/↓`
history; `⌘/Ctrl+K` palette → "New chat". 17 *Pointer* Send hover/active/disabled states. 18 *Mobile*
on run-start, auto-switch to Browser pane; `●` marker on the Browser tab. 19 *Telemetry*
`task_submit{replacing}` → `task_complete`/`task_error`/`task_stall`. 20 *Wait/return* messages
persist to `localStorage` (last 100) → returning shows the prior conversation.

**J2 · Take control ⇄ hand back** ✅
1 *Trigger* "Take Control" / auto on blocker (`takeover_ready`). 2 *Intent* "let me resolve this
myself." 3 *Response* `control:takeover`, manual mode on, `role="application"` region. 4 *Feedback*
warning banner (Esc hint), crosshair cursor, focusable overlay buttons over detected elements.
5 *Motion* banner 200ms slide; frame drops exec-pulse. 6 *Loading* page reacts at frame cadence
(~500ms). 7 *Success* user drives directly; clicks confirmed by ripple. 8 *Failure* out-of-bounds
clicks ignored (no ripple). 9 *Recovery* "Hand Back" or `Esc`. 10 *Undo* hand back restores agent
control. 11 *Empty* n/a. 12 *Offline* manual actions no-op while socket down; banner shows. 13
*Permission* this **is** the human-in-the-loop permission gate. 14 *Latency* client switch is
instant; ripple bridges frame latency. 15 *A11y* overlay targets are labeled buttons → manual mode is
fully keyboard-operable; explicit Type-bar for non-pointer text entry. 16 *Keyboard* printable→type,
`Enter/Tab/Esc/Arrows`→keys, **Ctrl/Cmd/Alt chords never intercepted**; `Esc`→hand back. 17 *Pointer*
overlay hover/focus outlines accent; crosshair signals "armed." 18 *Mobile* tap = click; type-bar
covers text entry (no physical keyboard). 19 *Telemetry* `control_takeover`/`control_handback`,
`manual_click`. 20 *Return-later* handing back resumes the agent where it paused.

**J3 · Replace a running task** ✅ — 1 Send while `running|paused|takeover`. 2 "switch to a new goal."
3 No state change; `pendingTask` set; replace dialog. 6/9/10 Confirm→stop, **300ms** settle, fire
new (delay hidden under dialog dismiss); Cancel/`Esc`/backdrop keeps current task. 15/16 `aria-modal`,
auto-focus confirm, **focus trapped + restored**. 19 `task_replace_confirm`. *No silent task kill.*

**J4 · Connection loss → recovery** ✅ — 1 Socket `close`. 2 (involuntary). 3 Backoff reconnect
(1s→10s, ≤50). 4 "Reconnecting…" everywhere status shows + **global banner**. 6 `connected`→
"Reconnected" toast; vault/macros re-fetch. 8 50 fails→`disconnected`. 9 **Reconnect** in the banner
**and** the browser empty state **and** the palette. 12 `useOnlineStatus` distinguishes *device
offline* ("You're offline — check your network") from *server down* ("Disconnected from the agent
server"). 14 heartbeat 30s. 19 `connection_lost`/`connection_restored`/`network_offline`. 20 last
screenshot frame is retained, not blanked.

**J5 · Credential request** 🟡 (frontend ✅; depends on backend `login_detected`) — 1 `login_detected`.
2 "let the agent in." 3 Inline lock card; optional vault-save. 7 empty fields block submit. 9 backend
re-emits on failure. 13 trust copy: "encrypted & stored locally, never sent to a server." 15 per-field
`<label>`, correct `type`/`autoComplete`. 19 `credential_submit`. **Risk:** never echo secrets to
logs/telemetry (enforced — only the event fires, no values).

### 3b. Compact catalog (every other action)
Format: trigger → response · feedback/motion · keyboard · telemetry. (Full state coverage in §4.6.)

- **Pause/Resume/Stop** ✅ — control buttons (state-gated) → optimistic status + color/text · 150ms · palette · `control_*`.
- **Restart browser** ✅ — confirm (danger, trapped) → freeze-frame + "Restarting…" until new frame · `control_restart_browser`.
- **Switch tab** ✅ — click / `←/→` roving tabindex → optimistic active + accent dot · `tab-enter` 200ms +50ms stagger · `browser_switch_tab`.
- **Edit URL / navigate** ✅ — pill→input, `https://` auto-prefix · `browser_navigate`.
- **Manual click / scroll / type / overlay-activate** ✅ — see J2; ripple 400ms; `manual_click`.
- **Copy message** ✅ — clipboard → icon→green✓ + toast; "Couldn't copy" fallback; 28px target.
- **Export log** ✅ — client JSON download · `session_export`.
- **Clear / New chat** ✅ — empty-case silent; else confirm (trapped) → clear + **"Undo" toast (6s)** · `chat_clear`/`chat_clear_undo`.
- **Step group / detail expand** ✅ — collapse >2 steps by default; `aria-expanded`; detail only when present.
- **Cognitive panel / Memory toggle** ✅ — nested progressive disclosure; default panel open, memory closed.
- **Run / Add / Delete macro** ✅ — run = one click → send + close (inherits J3 if busy); delete confirmed; `macro_run`.
- **Add / Edit / Delete credential** ✅ — inline form, disabled-until-valid; delete confirmed (trapped).
- **Sound toggle / Theme switch** ✅ — persisted; theme retints app in 150ms, pre-applied next load.
- **Resize chat / Mobile pane switch** ✅ — drag or `←/→ ±16px` (340–700, persisted); `role="separator"`; mobile bottom nav.
- **Command palette** ✅ — `⌘/Ctrl+K` → searchable actions + macros; arrow-nav, `Enter` run, `Esc` close, focus-trapped · `command_palette_open`/`command_run`.
- **Toasts** ✅ — stacked (max 3), `role="status"`; transient confirmations only; errors never use toast.

## 4. State machines & all-states spec

### 4.1 `agentStatus` (task lifecycle)
`idle · running · paused · takeover · completed · error`. Optimistic client transitions
(`send→running`, `pause→paused`) reconciled by the backend `status` event. Terminal events
(`completed`/`error`/`idle`) clear `currentAction`/`currentPlan`/`confidence`, finalize live steps,
toast + sound, clear the goal. **Guard:** new task while active → `pendingTask` + confirm (J3). New:
a derived **`isStalled`** flag (running + 12s idle) layers onto `running` without being a state.

```
idle ──submit──▶ running ──pause──▶ paused ──resume──▶ running
  ▲                │  ▲ │                                  │
  │ stop/clear     │  │ └─takeover (auto blocker / manual) │
  │                │  └──────────── resume ◀── takeover ───┘ (Esc/Hand Back)
  └─◀ completed / error ◀── status(terminal) ──┘    [running+12s idle ⇒ isStalled]
```

### 4.2 `connectionState` (transport)
`connecting · connected · reconnecting · disconnected`. Backoff `min(1000·2^(n-1),10000)`, ≤50, 30s
heartbeat. `reconnecting→connected` ⇒ "Reconnected". `disconnected` is the only dead end and now has
three recovery surfaces (banner, browser empty state, palette). Orthogonal: **device reachability**
(`useOnlineStatus`) selects the banner copy.

### 4.3 Modal/overlay state
`closed → opening(200ms slide) → open(focus trapped, confirm focused) → closing → closed(focus
restored to trigger)`. Escape + backdrop cancel. Applies to ConfirmDialog, pending-task dialog,
command palette.

### 4.4 Toast queue
`empty → enqueued(≤3, FIFO drop oldest) → entering(200ms) → dwell(2.5s, or 6s if actionable) →
exiting(200ms) → removed`. Actionable toasts (Undo) carry an `onClick`.

### 4.5 Input history cursor
`idle(-1) → browsing(idx≥0 via ↑) → idle` (on edit, submit, or ↓ past newest).

### 4.6 Component all-states matrix (the contract)
Every interactive component must define these. ✅ = covered in code today.

| Component | default | hover | pressed | focus | loading | disabled | success | warning | error | empty | partial | offline | syncing | stale | updating | completed |
|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|
| Task input | ✅ | ✅ | ✅ | ✅(ring) | — | ✅ | — | — | — | ✅(examples) | — | ✅(disabled+banner) | — | — | — | — |
| Send button | ✅ | ✅ | ✅ | ✅ | — | ✅ | — | — | — | — | — | ✅ | — | — | — | — |
| Control buttons | ✅ | ✅ | ✅ | ✅ | — | (gated) | ✅(success tint) | ✅(warn) | ✅(error) | — | — | ✅(banner) | — | — | — | — |
| Browser frame | ✅ | — | — | — | ✅(skeleton) | — | — | ✅(manual) | ✅(error overlay) | ✅(waiting) | 🔵(partial-results) | ✅(reconnecting) | ✅(exec-pulse) | 🟡(stall) | ✅(restart freeze) | ✅(done) |
| Step item | ✅ | ✅ | — | ✅ | ✅(spin) | ✅(no-detail) | ✅(✓) | — | ✅(✗) | — | — | — | — | ✅(muted past) | ✅ | ✅ |
| Dialog | ✅ | ✅ | ✅ | ✅(trap) | — | — | — | ✅(danger) | ✅(danger) | — | — | — | — | — | — | — |
| Toast | ✅ | ✅(action) | — | ✅(action) | — | — | ✅ | ✅ | (errors→in-stream) | — | — | — | — | — | — | — |
| Tabs | ✅ | ✅ | ✅ | ✅(roving) | — | — | — | — | — | — | — | — | — | — | ✅(active) | — |

🔵 partial-results and several `stale/syncing` cells are backend-dependent (§9–10).

## 5. Motion & timing

### 5.1 Duration tokens
`instant 50ms` (audio tick) · `fast 120ms` (press) · `hover 150ms` (hover/focus/ring) · `base 200ms`
(enter: message/toast/tab/dialog/panel) · `emphasis 300ms` (frame border, restart dim, theme retint)
· `ripple 400ms` · `ambient 1.5–2s` (spin 1.5s, exec-pulse/shimmer 2s).

### 5.2 Easing tokens
`ease-out (0,0,.2,1)` entrances · `ease-in (.4,0,1,1)` exits · `ease-standard (.4,0,.2,1)` moves/loops.
**Banned:** spring/bounce/overshoot (`design.txt §8`).

### 5.3 Animation table (duration · easing · trigger · purpose). If it's not here, it doesn't ship.
| Class | Dur | Easing | Trigger | Purpose |
|---|---|---|---|---|
| `animate-slide-in` | 200ms | out | new message/panel/dialog/strip | orient: where content arrived |
| `animate-tab-enter` | 200ms (50ms stagger) | standard | tab mounts | orient: tab order |
| `toast-enter/exit` | 200/200ms | out/in | toast mount / dwell end | feedback: transient confirm |
| `click-ripple` | 400ms | out | manual click | **feedback: confirm click before frame catches up** |
| `animate-exec-pulse` | 2s loop | in-out | `running` frame / live-step avatar | state: "agent is working" (the one ambient) |
| `animate-spin-slow` | 1.5s loop | linear | step running / restart spinner | loading |
| `animate-pulse`/ping | ~1–2s loop | in-out | running dot / manual ping | state (paired w/ color+text) |
| `skeleton-frame` | 1.8s loop | linear | frame before first screenshot | loading: content coming |
| color/border/ring | 150ms | standard | hover/focus/press | feedback: interactivity |
| frame border+shadow / restart dim | 300ms | standard | enter/exit running; restart | state: emphasize active region |

**Reject list:** bounce/spring; parallax; hover scale-ups; non-state "card lift"; confetti on
completion (success = quiet pill + tone); loops on idle/static content; staggers >50ms/item or on
lists >8; **any motion that is the sole carrier of meaning** (must survive reduced-motion). Reduced
motion is enforced globally and is a **release gate** — the end-state must be fully correct at 0ms.

## 6. Feedback & loading
- **Optimistic-first:** send/pause/resume/stop/takeover/tab-switch commit client-side immediately;
  backend reconciles. The user never waits on a round-trip to see a command register.
- **Located > global:** the click ripple at the cursor makes ~500ms frame latency feel like ~0.
- **Never blank a surface:** retain the last frame during reconnect/restart (dim, don't clear).
- **Skeletons for first paint; spinners only for indeterminate in-flight steps.**
- **Sub-200ms ops get no spinner** (copy/export resolve straight to success).
- **Hide unavoidable latency behind a dismiss animation** (the 300ms stop→start under the dialog).
- **Liveness = granularity:** char-level typing + per-step status make slow work feel honest, not
  frozen — and when it *does* go quiet, the 12s **stall signal** says so explicitly.
- **Latency thresholds:** <100ms instant (no feedback needed) · 100ms–1s show immediate ack
  (optimistic state) · 1–10s show progress (live steps) · >12s show reassurance ("Still working…").

## 7. Error & recovery
- **Decision-needed errors persist** (in-stream `role="alert"`, dialogs). **Transient/self-healing
  errors use a toast.** Never the reverse.
- **Task error:** red card in-stream + failed-step ✗ + frame overlay + toast/tone → read, adjust, re-send.
- **Connection:** reconnecting (auto-backoff) → "Reconnected"; dead → banner/empty-state/palette Reconnect.
- **Offline (device):** distinct banner copy; controls no-op gracefully; the typed instruction is preserved.
- **Stall:** "Still working — this is taking longer than usual…" (not an error; prevents false freeze read).
- **Undo:** Clear chat → 6s "Undo" toast restores the snapshot. (Pattern to extend to other
  destructive ops as they appear.)
- **Out-of-bounds manual click:** silently ignored (prevention).
- **Form errors:** disabled-until-valid submit (prevention) over post-hoc validation.
- **Simplify, don't polish:** per-character manual typing is fiddly and screen-reader-opaque. Keep
  the explicit **Type-bar** as the primary, discoverable, accessible text path; treat raw keystroke
  capture as a secondary convenience, and consider batching to word/blur boundaries.

## 8. Accessibility (WCAG 2.2)
- **Focus visible** (2.4.7): global 2px `accent-hover` ring, 2px offset; never removed without replacement.
- **Focus order + trap** (2.4.3): dialogs/palette trap Tab and **restore focus to the trigger** on close.
- **Skip link** (2.4.1): "Skip to content" → `#main-content`.
- **Status messages** (4.1.3): `role="log" aria-live="polite"` for the conversation; `sr-only` live
  region announces status + current action (covers step transitions and the stall signal); errors
  `role="alert"`; toasts `role="status"`.
- **Name/role/value** (4.1.2): every control has an accessible name; tabs `role="tablist"` roving
  tabindex; resize `role="separator"` with `aria-valuenow`; manual view `role="application"`.
- **Target size** (2.5.8): controls ≥ ~28–32px.
- **Reduced motion** (2.3.3) and **reduced transparency**: honored; meaning never relies on motion or
  translucency alone (state always also carried by color + icon + text).
- **Color is never the only signal** (1.4.1): status = color **and** text **and** icon.
- **Forms** (1.3.1, 3.3.x): labels, correct `type`/`autoComplete`, disabled-until-valid.
- **Open items:** audit contrast of tinted-on-screenshot text in light theme; add discrete
  step-level `aria-live` if testing shows the log region under-announces.

## 9. AI trust & observability
The product already realizes the core loop (**Intent → Plan → live Steps → Confidence/Risk → Memory
→ explicit completion/handoff**) with safe interruption (Pause/Stop), user-controllable automation
(Take Control/Hand Back), and a no-silent-kill guard. v2 adds the **stall signal** (silence ≠ freeze)
and a **telemetry layer** so these moments are measurable. Design targets for the next backend
iteration:

- **Streaming partial results** ✅ — each `extract_data` emits a `partial_result`; the client appends
  to a Results panel with a live "Gathering…" footer that flips to "Complete" on finish. (Chunk-level
  — per extraction — not token-level.)
- **Tool/stage indicators** ✅ — a coarse stage rail (Navigating · Reading · Acting · Verifying) maps
  the loop's phases; emitted as `stage`, rendered above the conversation while running.
- **Self-correction visibility** ✅ — on a failed action or a stuck page the agent emits
  `self_correction` ("X didn't work — trying a different approach"); shown as an amber notice.
- **"What changed" summary** ✅ — on completion the agent emits `summary` (actions taken, pages
  visited, key facts) from its action log; rendered as a collapsible "What changed" card.
- **Per-action confidence gate** ✅ — before irreversible clicks (delete/purchase/pay/checkout) the
  agent emits `confirm_action` and blocks on a decision; the UI offers Approve / I'll do it / Skip
  (`action_decision`), carrying the step's risk + confidence.
- **Run history + replay** ✅ — every run is persisted (`runs.json`) and sent as `run_history`; the
  History panel lists past runs with outcome + one-click re-run. **Limitation:** deterministic
  retry-from-arbitrary-step mid-run isn't feasible with live browser state, so replay = re-run the
  instruction (honest by design, not faked).

**Telemetry-worthy moments (instrumented now via `lib/telemetry.ts`):** `task_submit`,
`task_replace_confirm`, `task_complete`, `task_error`, `task_stall`, `control_{pause,resume,stop,
takeover,handback,restart_browser}`, `manual_click`, `browser_{navigate,switch_tab}`, `macro_run`,
`chat_clear`/`chat_clear_undo`, `session_export`, `connection_{lost,restored}`,
`connection_reconnect_manual`, `network_{offline,online}`, `command_palette_open`/`command_run`,
`credential_submit` (event only — **never** values). Register a real sink with `setTelemetrySink()`.

## 10. Implementation-ready spec / prompt (design + engineering)

**Done in v2 (frontend, shipped & verified `tsc`+`lint`+`next build`):**
focus-trap (`hooks/useFocusTrap.ts`) wired into all dialogs; global offline/disconnected banner +
`hooks/useOnlineStatus.ts`; restart freeze-frame (`isRestarting`); `skeleton-frame`; `↑/↓` history;
`⌘/Ctrl+K` `components/CommandPalette.tsx`; soft-undo (`undoClearChat`); toast queue; stall detector
(`isStalled`); skip link; `prefers-reduced-transparency` fallbacks; `lib/telemetry.ts`.

**Shipped in v2.1 (backend + client, verified):** all six former backlog items —
stage rail (`stage`), streamed partial results (`partial_result`), self-correction (`self_correction`),
run summary (`summary`), per-action confidence gate (`confirm_action` / `action_decision`), and run
history + re-run (`run_history`, persisted to `runs.json`). Backend in `agent.js`/`server.js`/
`config.js`; client state in `AgentContext`; UI (`StageRail`, `AgentInsights`, `ActionConfirmDialog`,
History panel) in `page.tsx`.

**Remaining / explicitly out of scope (honest limits, not faked):**
- **Token-level streaming** of agent prose/results — current streaming is chunk/step-level.
- **Retry-from-arbitrary-step & true background execution** — need deterministic browser-state replay
  and server-side run resumption, which a live Playwright session can't reliably provide. Replay =
  re-run the instruction.

**Engineering rules (enforced):** motion only from §5 tokens/table with a named purpose; color encodes
state only (§3 / tokens in `globals.css`); every control ships all §4.6 states + keyboard + accessible
name; destructive/irreversible → trapped ConfirmDialog; in-flight task never silently replaced;
reduced-motion/transparency are release gates; secrets never enter logs/telemetry.

**Design-handoff prompt (reusable):** *"Specify <surface> across all 20 dimensions (§ operating
standard). Provide its state machine and the §4.6 all-states matrix, motion from the §5 table only
(name each animation's purpose or drop it), feedback/loading per §6, error/recovery + undo per §7,
WCAG-2.2 behavior per §8, and — if agentic — observability per §9 with the telemetry events it emits.
Flag any dead end, silent load, missing recovery, or motion-only meaning. Output implementation-ready;
production quality, not demo."*

## 11. Changelog
- **v2.1.1 (2026-06-14):** Added a **DeepSeek** provider (OpenAI-compatible, text-only) and a
  page-state **`txt`** field (readable article prose) so text-only models can read content pages —
  found via a live heavy task that flailed without it. Live-verified end-to-end on DeepSeek (a
  6-step Wikipedia task that recovered two real failures via self-correction).
- **v2.1 (2026-06-14):** Built the §9 agentic backlog end-to-end — stage rail, streamed partial
  results, self-correction, run summary, per-action confidence gate, run history + re-run. New
  backend events in `agent.js`/`server.js` (+ `runs.json` via `config.js`); client state in
  `AgentContext` + UI in `page.tsx` (`StageRail`, `AgentInsights`, `ActionConfirmDialog`, History
  panel). Verified `tsc`, `next lint`, `next build`, and backend import/syntax checks.
- **v2 (2026-06-14):** Adopted the expanded 20-dimension framework + audit-plan-first workflow.
  Shipped the entire v1 §13 P1–P3 backlog on the frontend (see §10). Restructured into the 10-part
  output. Added telemetry, offline, stall, undo, command palette, history recall. Verified with
  `tsc --noEmit`, `next lint`, `next build`.
- **v1 (2026-06-14):** Initial spec — principles→systems, motion tokens, color=state, both state
  machines, 7 surfaces, ~40-action 10-dimension catalog, animation table, gaps backlog.
