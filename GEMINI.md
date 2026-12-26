# 🛡️ Project Standards: SurfAgent

This document codifies the "Strict Standards" for the SurfAgent codebase. All future changes must adhere to these mandates.

---

## 1. 🏗️ Engineering Standards

### 1.1 Type Safety (Frontend)
- **Zero `any` Policy:** Use of `any` is strictly prohibited. Always define explicit interfaces or use `unknown` with type guards.
- **Strict Linting:** The build must pass `npm run build --prefix frontend` with zero warnings or errors.
- **Hook Integrity:** WebSocket and State hooks must maintain stable references (`useCallback`, `useRef`) to prevent unnecessary re-renders.
- **Accessibility & Motion:** Dialogs trap focus and restore it on close; honor `prefers-reduced-motion` and `prefers-reduced-transparency`; meaning never relies on color or motion alone.

### 1.2 Reliability (Backend)
- **Robust Parsing:** The model answers through a tool call. Read it with `JSON.parse` and check every action with `agentActionError` in `backend/protocol.js`. Never pull actions out of free text with a regex.
- **Action Validation:** Every action must be validated before execution. Dropping malformed actions is preferred over crashing.
- **State Awareness:** The agent must always observe the page state before and after actions. Never assume success.
- **Execution Mode:** The agent's browser has no window: the live view streams into the UI, which is the control surface for manual intervention. For a visible Chromium window when debugging, set `HEADLESS=false`.

---

## 🎨 2. UX Philosophy: "Calm Intelligence"

- **Transparency:** The user must see *what* the agent is doing and *why*. The current step, the list of steps and the reason for them are always shown.
- **Visual Feedback:** State changes (running, error, paused) must be unmistakable: the strap's color, icon and text say who has control.
- **Control:** The user is the supervisor. Manual override (Take Control) starts as soon as the current action ends, and never loses the agent's context.
- **Spec:** The canonical, enforceable UX spec — microinteractions, motion tokens, state machines, WCAG 2.2 — is `docs/UX_SPEC.md`. All UI work conforms to it (see `CLAUDE.md`).

---

## 🔐 3. Security & Integrity

- **Credential Protection:** Secrets and PII must never be logged or transmitted to the LLM.
- **Vault Logic:** Local credential storage must be isolated and only filled by `BrowserManager.fillLogin`, on the exact site it was saved for.
- **Browser isolation:** The agent's browser is not a hardened sandbox (Chromium runs with `--no-sandbox`), so never describe it as one.

---

## 🧱 4. Workflow

1. **Research:** Confirm DOM structure and patterns before adding new automation capabilities.
2. **Strategy:** Plan for edge cases (modals, lazy loading, network latency).
3. **Execution:** Surgical edits only. Do not refactor unrelated code.
4. **Validation:** Run `npm test` from the root, then check the change in the live view.
