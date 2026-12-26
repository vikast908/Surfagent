# SurfAgent — Production UX Specification (v3)

> **Status:** Canonical. Source of truth for every microinteraction, state, and animation.
> All UI/UX work — human or AI — must conform. Supersedes v2.
> **Workflow:** Any redesign/audit/critique starts with a short **UX Audit Plan**, then waits for
> approval, before producing deliverables. (Established 2026-06-14.)
> **Audience:** product + interaction designers and frontend engineers.
> **Scope:** the web client (`frontend/`), grounded in the real components
> (`app/page.tsx`, `components/*.tsx`,
> `context/AgentContext.tsx`, `hooks/{useWebSocket,useDialog,useOnlineStatus}.ts`,
> `lib/*.ts`, `app/globals.css`, `tailwind.config.ts`).
> **Lineage:** `design.txt` ("Calm Intelligence v2") → this operational spec.

**Current version: v3.0.3.** See §11 for what changed in each version.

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
unusually mature: steps with the plan, risk and confidence beside them, controls that change only
when the server confirms, an in-stream error model, reduced-motion support, `aria-live` status, a vault, and
macros. The dominant risk in this product class is **not aesthetics — it's loss of trust and loss of
control during the seconds the agent is acting on the user's behalf.**

The v1 audit found the bones excellent and the gaps concentrated in three places: (a) **dead-end and
silence moments** (a 50-retry disconnect with no global recovery; mid-run silence reading as a
freeze; a blanked frame on restart), (b) **missing recovery/undo** (clear-chat was irreversible),
and (c) **power-user + a11y ceilings** (no command palette, no history recall, no focus trap, no skip
link). v2 closes all of these on the frontend; what remains (§10) needs backend event support.

**v3 update:** v2 fixed the behavior but still looked like a developer tool: a dark chat with a small
browser beside it, 12px text, 32px controls and the same status shown in three places. v3 is for anyone
who has a web errand. It keeps every behavior and rebuilds how it looks and where things are.

**The v2 verdict was:** evolve, don't rebuild. No surface should be removed. One feature is over-scoped vs.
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

### Layout and color
**One strap says who has control.** It sits under the live page and holds the state, the goal, the
current step and every run control. Nothing else repeats the state. Its whole field changes color:

| Field | Meaning | Labels |
|---|---|---|
| green (`--field-agent`) | the agent is working | Working |
| blue (`--field-you`) | the user has control | You have control |
| yellow (`--field-needs`) | an answer is needed | Needs you |
| pale green (`--field-done`) | finished | Done |
| red (`--field-failed`) | failed or unreachable | Failed, Disconnected |
| surface | nothing is moving | Ready, Paused, Stopping, Stopped, Not finished, Connecting, Reconnecting |

- **Wide screens (1024px and up):** the task column on the left (400px, resizable), and on the right the
  live page at full width, the strap, then the steps and the reason for them. The page gives up height
  first, so the strap is always visible.
- **Smaller screens:** Chat or Browser fills the screen. The strap stays above the Chat/Browser switch,
  so Pause, Take control and Stop work from both.
- **History, Macros and Settings** take the place of the conversation. The task box stays. The same
  button, or Back to chat, closes them.
- **While the user has control on a small screen**, the page takes the steps' place and fills the height,
  so its controls are big enough to tap.
- **Outside the strap**, green marks the primary action and links. Yellow fields are only used when the
  user has to act. Text selection is yellow too, and so is warning text in the dark theme.
  The finished green also marks the answer. The connect screen uses the solid accent. The empty
  browser is dark, like a screen that is off, because green would say the agent is working.
- **Logo:** stands before the name in the header and on the connect screen, and is the browser tab icon. It is
  decoration, so screen readers get only the name. It isn't a button, never moves and never shows state. Below
  380px the header keeps the name and drops the logo, so the three buttons still fit.
- **Wording:** steps are shown in plain words (`lib/plainSteps.ts`): no code selectors, milliseconds or
  pixel counts. The exact step is in the tooltip. Approvals follow the stricter rule in J6.
- **Theme:** follows the system until Light or Dark is chosen in Settings.

Two formats. **3a** runs the flagship journeys through all 20 dimensions. **3b** is the compact
catalog for every remaining action.

### 3a. Flagship journeys (20-dimension)

**J1 · Submit a task**
1 *Trigger* `Enter` or Send. 2 *Intent* "do this in the browser." 3 *Response* `task` request; the run
starts when the server accepts it. 4 *Feedback* Send shows a spinner, then the task appears as a heading
and the strap reads Working. 5 *Motion* the strap wipes to green (`strap-wipe`); each new step slides in
and draws its tick. 6 *Loading* the strap shows the current action, or says it is reading the page or checking the
result, with the newest step first below it. 7 *Success* "Task completed." with the step
list and plans folded in, a green Done strap, and a tone. The answer is the strongest block of its run, and
on small screens the strap has See answer, which scrolls to it. 8 *Failure* rejected: the draft stays in the box and a dismissible banner
says why. Run error: red message in the chat. 9 *Recovery* edit and send again. A failed, stopped or unfinished run has Try
again on the strap, and any run can be repeated from History. On small screens the strap also has See details for these runs. 10 *Undo* Stop. 11 *Empty* three examples fill the box without sending. 12 *Offline* typing
still works, sending is disabled, the draft is kept. 13 *Permission* sign-in (J5) and approval (J6).
14 *Latency* 12s without an agent event shows "Still working"; screenshots don't count as progress.
15 *Accessibility* labelled textarea, errors linked with `aria-describedby`, conversation is `role="log"`.
16 *Keyboard* `Enter` sends, `Shift+Enter` adds a line, `↑/↓` recalls tasks when the box is empty.
17 *Pointer* hover, focus and disabled states on every control. 18 *Mobile* switches to Browser when the
task is accepted. 19 *Telemetry* `task_submit`, `task_complete`, `task_ended`, `task_stall`.
20 *Return later* the run continues without the page open. Reconnecting replays missed events and any
open request.

**J2 · Take control and hand back**
1 *Trigger* Take control, the palette, I'll do it on an approval, Sign in myself, or a blocker. 2 *Intent* "let me do this part." 3 *Response* the
server waits for the current agent action to finish, then gives control. 4 *Feedback* a blue strap
and frame, a crosshair, and the reason on the strap. Each click leaves a mark where it landed. A blocker is only mentioned when there is one.
5 *Motion* `strap-wipe`, `click-mark`. 6 *Loading* the button shows a spinner until control is granted. 7 *Success* the user
drives the page. 8 *Failure* a refused action appears in the banner. 9 *Recovery* Hand back or `Esc` on
the page. 10 *Undo* hand back. With no task running, the button reads Done. 11 *Empty* n/a. 12 *Offline* page input is disabled. 13 *Permission* the
server refuses page input while the agent has control. 14 *Latency* frames about every 500ms.
15 *Accessibility* each visible page control is a labelled button over the frame; the text bar has Type,
Enter and Tab. 16 *Keyboard* taking control moves focus to the page, unless the user is typing in a field. Keys go to the page only while the page itself has focus, and
activating a page control moves focus to the page so typing follows. `Tab` moves on
through SurfAgent, `Esc` hands back, and Ctrl/Cmd/Alt shortcuts are left alone. 17 *Pointer* clicks use
the displayed frame's own scale, and the wheel scrolls the part of the page under the pointer. 18 *Mobile* always switches to
Browser. Dragging up or down scrolls the part of the page under the finger, dragging sideways moves the view, pinching zooms, and a drag is never a
click. The text bar covers typing.
19 *Telemetry* `control_takeover`, `control_handback`. 20 *Return later* control is kept. After handing
back, the agent reads the page again before acting.

**J3 · Replace a running task** — Sending while a run is active asks first. Cancel has focus. Confirming
stops the current run, waits until it has released the browser, then starts the new one. If the server
refuses, the draft stays.

**J4 · Connection loss** — Backoff 1s to 10s, 12 tries, with a 10s pong deadline so half-open sockets
are noticed. The strap reads Reconnecting and the last frame is dimmed, not blanked. Unconfirmed
commands fail with a message. After the last try, the strap turns red and holds Reconnect, which is also in the
palette. Being offline has its own text. A browser that isn't paired sees the connect screen.
Opening a link that no longer works shows the reason there, and a new link pasted into the same tab
connects without a reload. While the app is reconnecting or disconnected, the reason appears in the
banner and clears once connected. A server failure is never described as a bad code. Pairing gives up
after 10s, and an address the server doesn't accept is named with how to allow it. If an earlier session
connects while a pasted link is failing, the banner says the link didn't work and the browser is still
connected.

**J5 · Sign in** — The card names the site and shows its real fields by type. One matching saved login is
used automatically; several are offered as choices. Matching is by exact origin. Saving is off by
default. Missing fields get their own message and focus. If filling fails, or the site asks again, the
card stays open and says so. "Sign in myself" gives control. The first field or saved login takes focus and
the task box is locked, so a password can't be typed where it would be readable. An open panel closes and
small screens switch to Chat, so the card can't be missed.
Values never reach the model, logs, saved chat or telemetry.

**J6 · Approve a step** — Before a purchase, deletion, submission or other step that is hard to undo,
a yellow sheet rises over the strap. The live page stays visible above it on every screen size, because
that is what the user is deciding about. The sheet names the real control and the site, and gives the
agent's reason, the risk and its confidence. When the agent used a code selector, the control's name is
shown and the exact step is printed below. Any other description is shown exactly as the server sent it. Stop task is on the sheet, because the sheet covers the strap.
On small screens everything except the live page is dimmed, the text scrolls when it is long, and the
answers stay on screen. If the server can't be reached, the sheet offers Reconnect. Stopping closes it. Focus starts on Skip it; `Esc` skips. I'll do it
gives the user control instead, and the agent checks the page again after Hand back. The approval covers one action on one target. If the page changes first, nothing happens and the agent
plans again. It survives a page reload.

### 3b. Compact catalog (every other action)
Sending a task, the run controls and forms show as pending until the server confirms them. Failures appear in the
banner, or in the form that sent the command.

- **Pause / Resume / Stop** — shown only when they apply. Stop reads "Stopping" until the browser is free, and stays in one place when the other buttons change.
- **Restart browser** — a labelled button after the address, because an arrow icon reads as reloading the page; confirm; keeps site sign-ins; the frame dims until the new browser is ready; a failure offers Restart again.
- **Clear cookies and sign-ins** (Settings) — confirm; restarts signed out; saved logins are kept.
- **Switch tab / open address** — roving tab focus with `←/→/Home/End`; available with control or when no task runs. If one of several tabs crashes, only that tab closes and the banner says so.
- **Copy message** — icon and accessible name change to Copied, or say the copy failed.
- **Export chat** — JSON download of the visible chat.
- **Clear chat** — confirm, then an 8s Undo that pauses on hover and focus. The run, open requests and History are untouched, and Undo keeps messages that arrived since.
- **Steps** — folded into the final message with done, failed and skipped counts.
- **Steps and reasons** — always open under the strap: steps (newest first) beside the plan, risk, corrections and confidence while running, and the pages visited afterwards. Before the first task it explains how the user stays in charge.
- **Extracted data** — a titled result card in the chat, with Copy.
- **Empty browser** — the blank page is covered by a sentence saying what will appear there.
- **Theme** (Settings) — Auto, Light or Dark. Auto follows the system while the app is open.
- **Sounds** (Settings) — on by default. A tone when a run ends, whatever the outcome, and a short tick when SurfAgent needs the user or the user gets control.
- **Macros / Saved logins / History** — separate loading, empty, damaged and ready states. A damaged file is never overwritten; the user can set it aside. Forms keep their contents until the save is confirmed.
- **Edit login** — closing the form returns focus to the row's Edit button; keeps the password when left blank; changing the site asks for it again.
- **Resize chat** — pointer drag or `←/→/Home/End`, 340 to 700px. Works when storage is blocked.
- **Command palette** — `⌘/Ctrl+K`; closed while another dialog is open; the active option is announced and scrolled into view.

## 4. State machines & all-states spec

### 4.1 Run status
`running · paused · waiting · takeover · stopping`, then one of `completed · incomplete · stopped ·
failed`. The server owns the status and the client never guesses it. Events and answers carry the run
ID, so a finished run can't affect the next one. `waiting` means a sign-in or approval is open.
`incomplete` covers the step limit, repeated empty plans, unresolved blockers, and tasks the agent says it
couldn't finish.

### 4.2 `connectionState`
`connecting · connected · reconnecting · disconnected · unpaired`. `connected` begins with a snapshot of
the run, its open request and recent events.

### 4.3 Dialogs
One at a time, approval first. Focus is set once on open, `Tab` stays inside, `Esc` cancels, and focus
returns to the opener. The safe choice has initial focus for anything destructive or hard to undo.
Approval is a sheet over the strap, not a centered box. Wide screens dim only the task column, and small
screens dim everything below the live page.

### 4.4 Notices
Command failures use the dismissible banner (`role="alert"`). The only toast is Undo.

### 4.5 Browser state
`ready · restarting · failed`, with a generation number so frames from an old browser are ignored.

### 4.6 Component all-states matrix (the contract)
Every interactive component must define these. ✅ = covered in code today. Step items also have a
skipped state, and stored lists have a damaged state.

| Component | default | hover | pressed | focus | loading | disabled | success | warning | error | empty | partial | offline | syncing | stale | updating | completed |
|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|
| Task input | ✅ | — | — | ✅(ring) | — | ✅(sign-in open) | — | — | ✅(message) | ✅(examples) | — | ✅(draft kept, Send disabled) | — | — | — | — |
| Send button | ✅ | ✅ | ✅ | ✅ | ✅(spinner) | ✅ | — | — | — | — | — | ✅ | — | — | — | — |
| Strap | ✅(Ready) | — | — | — | ✅(spinner) | — | ✅(Done) | ✅(Needs you) | ✅(Failed) | ✅(Ready) | ✅(Not finished) | ✅(Reconnect) | ✅(Reconnecting) | ✅(stall) | ✅(Stopping) | ✅ |
| Control buttons | ✅ | ✅ | ✅ | ✅ | ✅(spinner) | (gated) | — | — | ✅(banner) | — | — | ✅(disabled) | — | — | — | — |
| Browser frame | ✅ | — | ✅(click mark) | ✅(manual) | ✅(spinner) | — | — | ✅(manual) | ✅(failed + Restart) | ✅(blank page) | — | ✅(dimmed) | — | — | ✅(restarting) | ✅ |
| Step item | ✅ | ✅(tooltip) | — | — | ✅(spin) | — | ✅(✓) | — | ✅(✗) | — | — | — | — | ✅(muted past) | ✅ | ✅ |
| Dialog | ✅ | ✅ | ✅ | ✅(trap) | — | ✅(approval, no connection) | — | ✅(danger) | ✅(danger) | — | — | ✅(approval offers Reconnect) | — | — | — | — |
| Undo toast | ✅ | ✅(pauses) | — | ✅(pauses) | — | — | ✅ | — | (banner) | — | — | — | — | — | — | — |
| Tabs | ✅ | ✅ | — | ✅(roving) | — | ✅(agent has control) | — | — | — | — | — | ✅(disabled) | — | — | ✅(active) | — |


## 5. Motion & timing

### 5.1 Duration tokens
`150ms` hover, focus and press · `200ms` entrances and click mark · `220ms` tick · `260ms` sheet ·
`320ms` strap · `1.5s` spinner loop.

### 5.2 Easing tokens
`ease-out` tick and click mark · `cubic-bezier(0.2, 0.8, 0.2, 1)` (settle) entrances, strap and sheet · linear loops. **Banned:** spring, bounce, overshoot (`design.txt §8`).

### 5.3 Animation table (duration · easing · trigger · purpose). If it's not here, it doesn't ship.
| Class | Dur | Easing | Trigger | Purpose |
|---|---|---|---|---|
| `animate-slide-in` | 200ms | settle | panel, dialog, command palette, sign-in card, Undo toast, banner, new step, result card | orient: where content arrived |
| `animate-spin-slow` | 1.5s loop | linear | pending command, running step, working or connecting strap, loading view or list | loading |
| `strap-wipe` | 320ms | settle | the strap's field changes | explain change: control moved to someone else |
| `animate-sheet-up` | 260ms | settle | an approval opens | orient: the question comes from the strap |
| `animate-tick` | 220ms | out | a step finishes | confirm |
| `click-mark` | 200ms | out | a click on the page in manual control | reduce latency: the next frame can take 500ms |
| `transition` or `transition-colors`; `active:translate-y-px` on buttons | 150ms | standard | hover, focus, press | feedback: interactivity |

Only `transform`, `opacity`, `clip-path`, the tick's stroke and colors animate. Scripted scrolling checks `prefers-reduced-motion`.

**Reject list:** bounce/spring; parallax; hover scale-ups; non-state "card lift"; confetti on
completion (success = pale green strap and answer + tone); loops on idle/static content; staggers >50ms/item or on
lists >8; **any motion that is the sole carrier of meaning** (must survive reduced-motion). Reduced
motion is enforced globally and is a **release gate** — the end-state must be fully correct at 0ms.

## 6. Feedback & loading
- **Pending, then confirmed:** sending a task, a run control or a form shows a spinner at once. A command changes state
  only when the server accepts it. Never show success for something that may not have happened.
- **Never blank a surface:** keep the last frame, dimmed, during reconnect and restart.
- **No invented progress:** show the current stage as text, not as a position in a sequence.
- **Latency thresholds:** over 100ms show pending; over 12s without an agent event say it is still working.

## 7. Error & recovery
- **Command failed:** banner with the reason. Whatever the user typed is still there.
- **Task failed:** red message in the chat; Try again on the strap, or run it again from History. If the model
  declines the task, it stops at once and the chat says so.
- **Browser failed:** Restart browser in the browser pane.
- **Damaged file:** say which list is affected, leave the file unchanged, offer to set it aside.
- **Undo:** clearing the chat. Deleting a macro or login is confirmed first because it can't be undone.
- **Form errors:** next to the field, with a specific instruction.

## 8. Accessibility (WCAG 2.2)
- **Focus visible** (2.4.7): global 2px `accent-text` ring, 2px offset; never removed without replacement,
  except in the palette's search field, the only place focus can be while the palette is open.
  Over the live page the ring has two tones, because the page can be any color.
- **Focus order + trap** (2.4.3): dialogs/palette trap Tab and **restore focus to the trigger** on close.
  Panels and their forms also return focus to the button that opened them, but don't trap Tab.
- **Skip link** (2.4.1): "Skip to content" → `#main-content`.
- **Status messages** (4.1.3): conversation `role="log"`; run status `role="status"`; failures `role="alert"`.
- **Name/role/value** (4.1.2): every control has an accessible name; tabs `role="tablist"` roving
  tabindex; resize `role="separator"` with `aria-valuenow`; manual view `role="application"`.
- **Target size** (2.5.8): controls are at least 40px, except the 8px resize handle, which also works from the keyboard, and 44px in the mobile switcher and palette. Below
  360px wide, header buttons are narrower but keep the 40px height. Stop is set apart from its neighbors.
- **Text size:** nothing is smaller than 13px. Interface text is 15px and answers are 18px.
- **Reduced motion** (2.3.3) and **reduced transparency**: honored; meaning never relies on motion or
  translucency alone (state always also carried by color + icon + text).
- **Color is never the only signal** (1.4.1): status = color **and** text **and** icon.
- **Forms** (1.3.1, 3.3.x): labels, correct `type`/`autoComplete`, field-level messages.
- **Contrast** (1.4.3): at least 4.5:1 for all text in both themes, checked by
  `backend/e2e/app.mjs` on the green, blue, yellow and pale green strap. The red strap isn't covered yet.

## 9. AI trust & observability
The product already realizes the core loop (**Intent → Plan → live Steps → Confidence/Risk → Memory
→ explicit completion/handoff**) with safe interruption (Pause/Stop), user-controllable automation
(Take Control/Hand Back), and a no-silent-kill guard. v2 adds the **stall signal** (silence ≠ freeze)
and a **telemetry layer** so these moments are measurable. Also shipped:

- **Results** — each extraction is a message in the chat as it arrives.
- **Stage** — the strap says "Reading the page" or "Checking that it worked" in those stages, and otherwise shows the current
  action in plain words.
- **Self-correction** — "Adjusting" note beside the steps after a failed action or a stuck page.
- **Summary** — actions taken and pages visited after the run.
- **Approval** — see J6. The decision is based on the real page control, not the model's wording.
- **Run history** — the last 30 runs with outcome and steps. Running again repeats the task from the start.

**Telemetry-worthy moments (instrumented now via `lib/telemetry.ts`):** `task_submit`,
`task_complete`, `task_ended`, `task_stall`, `control_{pause,resume,stop,
takeover,handback,restart_browser,clear_session}`, `macro_run`, `run_rerun`, `confirm_action_shown`, `confirm_action_decision`,
`chat_clear`/`chat_clear_undo`, `session_export`, `connection_{lost,restored}`, `command_palette_open`/`command_run`,
`credential_submit` (event only — **never** values). Register a real sink with `setTelemetrySink()`.

## 10. Implementation-ready spec / prompt (design + engineering)

Everything from the v1 and v2 backlogs has shipped. §11 lists it by version.

**Remaining / explicitly out of scope (honest limits, not faked):**
- **Mark the control being approved on the live page** — the approval request doesn't include its position.
- **Token-level streaming** of agent prose/results — current streaming is chunk/step-level.
- **Retry from any step, and resuming a run after the server restarts** — need deterministic browser-state replay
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
- **v3.0.3 (2026-12-26):** Added the logo to the header, the connect screen and the browser tab. The message for a
  declined task says "The model" instead of "Claude", because OpenRouter reaches models from many companies.
- **v3.0.2 (2026-12-26):** The agent can use Blood Browser instead of Chromium. A page that crashes shows the existing
  "The browser isn't running" card with **Restart browser** instead of freezing the live view, and the agent's next
  action opens a fresh browser. When other tabs are open,
  only the crashed tab closes and the banner says so. While an address opens in Blood Browser, the live view
  keeps the last page, and Back and Forward skip the blank page it opens in between. If Claude
  declines a task, it stops at once and the chat says so. Corrected this document where it no longer matched the
  interface.
- **v3.0.1 (2026-12-26):** Review fixes. The approval sheet leaves the live page visible on short phones, offers
  Reconnect, and closes when the task is stopping. Scrolling moves the part of the page under the pointer. New
  messages don't move the chat while the user reads older ones. See details opens the run that just ended. A
  stopped task can be tried again, and Edit login returns focus to its row.
- **v3.0 (2026-12-26):** Rebuilt the interface for people who aren't developers. One strap replaces the header
  status, the bar under the browser and the reasoning region, and its color says who has control. The live page
  runs at full width with steps and reasons below it. Approvals rise from the strap and leave the page
  visible. Run controls work from Chat on a phone. Panels replace the conversation instead of squeezing it.
  Light is the default theme and Auto follows the system. Archivo replaces Inter and JetBrains Mono, text is
  13px or larger, controls are 40px. Added five motion rows (§5.3). No feature or server behavior changed.
- **v2.2.3 (2026-12-26):** Pairing has a 10s limit, a refused address has its own message, a failed link is
  reported even if an earlier session connects first, and a link pasted while the connection is closing is used.
- **v2.2.2 (2026-12-26):** Pairing failures are shown in every unconnected state, server failures have their
  own message, and a link pasted before the connection is confirmed is used instead of dropped.
- **v2.2.1 (2026-12-26):** After clicking a page control in manual mode, typing goes to the page. A failed
  pairing link explains itself, and a link pasted into an open tab connects.
- **v2.2 (2026-12-26):** Implemented the full-stack audit. The server owns run status and confirms every
  command; reconnecting restores open requests. Added pairing, exact-origin sign-in, approvals bound to
  one target, `incomplete`/`stopped`/`failed` outcomes, damaged-file recovery and session clearing.
  Removed the stage rail, results panel, ripple, shimmer, pulse and tab stagger. Tokens now cover text
  contrast, control sizes and scroll limits, and fonts are bundled. Checked by `npm test`.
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
