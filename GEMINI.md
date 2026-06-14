# 🛡️ Project Standards: SurfAgent

This document codifies the "Strict Standards" for the SurfAgent codebase. All future changes must adhere to these mandates.

---

## 1. 🏗️ Engineering Standards

### 1.1 Type Safety (Frontend)
- **Zero `any` Policy:** Use of `any` is strictly prohibited. Always define explicit interfaces or use `unknown` with type guards.
- **Strict Linting:** The build must pass `npm run build` with zero warnings or errors.
- **Hook Integrity:** WebSocket and State hooks must maintain stable references (`useCallback`, `useRef`) to prevent unnecessary re-renders.
- **Accessibility & Motion:** Dialogs trap focus and restore it on close; honor `prefers-reduced-motion` and `prefers-reduced-transparency`; meaning never relies on color or motion alone.

### 1.2 Reliability (Backend)
- **Robust Parsing:** Never use loose regex for LLM output parsing. Always use index-based boundary detection and strict schema validation.
- **Action Validation:** Every action must be validated before execution. Dropping malformed actions is preferred over crashing.
- **State Awareness:** The agent must always observe the page state before and after actions. Never assume success.
- **Execution Mode:** Headless by default — the live browser streams into the UI, which is the control surface for manual intervention, so no separate window opens. Set `HEADLESS=false` for a visible Chromium window when debugging via DevTools.

---

## 🎨 2. UX Philosophy: "Calm Intelligence"

- **Transparency:** The user must see *what* the agent is doing and *why*. Steps and Goal Checklists are mandatory.
- **Visual Feedback:** State changes (running, error, paused) must have distinct, subtle visual indicators (pulses, overlays).
- **Control:** The user is the supervisor. Manual override (Take Control) must be atomic, instant, and non-destructive to the agent's context.
- **Spec:** The canonical, enforceable UX spec — microinteractions, motion tokens, state machines, WCAG 2.2 — is `docs/UX_SPEC.md`. All UI work conforms to it (see `CLAUDE.md`).

---

## 🔐 3. Security & Integrity

- **Credential Protection:** Secrets and PII must never be logged or transmitted to the LLM.
- **Vault Logic:** Local credential storage must be isolated and only injected via the `fillCredentials` browser-side helper.
- **Sandbox:** Browser automation should default to restricted sandboxes where possible.

---

## 🧱 4. Workflow

1. **Research:** Confirm DOM structure and patterns before adding new automation capabilities.
2. **Strategy:** Plan for edge cases (modals, lazy loading, network latency).
3. **Execution:** Surgical edits only. Do not refactor unrelated code.
4. **Validation:** End-to-end verification via the browser stream is the only path to finality.
