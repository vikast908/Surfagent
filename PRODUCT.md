# Product

## Platform

web

## Users
Anyone who wants a web errand done for them: finding, comparing, booking, filling in, checking. No technical knowledge is assumed in the interface, although installing SurfAgent currently needs a terminal. They hand over a task and may watch it, or leave and come back when it needs them.

## Product Purpose
SurfAgent carries out a task described in plain words in a real browser. Success means the user gets the result they asked for, and always knows what is happening, what it needs from them, and how to stop it or take over.

## Positioning
The agent works in a real browser that the user can see and take over at any moment, then hand back. It asks before steps that are hard to undo.

## Operating Context
Runs on the user's own computer: a local agent server, a browser without a window (Chromium, or optionally Blood Browser), and this web client, which shows the live page and carries the conversation. One paired browser at a time. Used on desktop and on phone-sized screens.

## Capabilities and Constraints
- Start, pause, resume, stop and replace a task. Take control and hand back.
- Approve, skip or personally do a step that is hard to undo. Sign in without the password reaching the AI model.
- History of the last 30 runs, macros (saved tasks), saved logins, chat export, command palette, dark and light themes.
- The server owns the run status. The client never shows a success the server has not confirmed.
- Progress is a live list of steps. The number of remaining steps is never known and must not be implied.
- Terms in use: task, step, run, macro, saved login, take control, hand back.

## Brand Commitments
The name SurfAgent, and the logo: a mouse pointer riding a wave, in white on the accent green. The file is
`frontend/src/app/icon.svg`. No other brand assets exist.

## Evidence on Hand
No testimonials, usage figures or customers exist. Do not invent any.

## Product Principles
1. The user is the supervisor: every state shows what is happening and how to step in.
2. The result matters more than the log.
3. Interrupt only when a person is really needed, and make that moment unmistakable.
4. Never claim something that has not been confirmed.
5. Plain words first, technical detail on request.

## Accessibility & Inclusion
WCAG 2.2 AA. Text contrast of at least 4.5:1 in both themes, full keyboard use, reduced motion and reduced transparency are release gates (docs/UX_SPEC.md).
