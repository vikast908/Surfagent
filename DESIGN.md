---
name: SurfAgent
description: Hand over a web errand and always see who has control.
colors:
  shell: "#EBF2EE"
  surface: "#FFFFFF"
  elevated: "#E0EAE5"
  ink: "#0E201A"
  ink-secondary: "#32473F"
  ink-muted: "#485C54"
  line: "#CDDBD4"
  line-strong: "#768A81"
  pitch: "#0B5440"
  pitch-deep: "#063E2F"
  yours: "#1C4ABA"
  marigold: "#FFC42E"
  on-marigold: "#261C00"
  settled: "#C4E9D6"
  on-settled: "#063A2B"
  failed: "#A01A1A"
  danger: "#AA1C1C"
typography:
  display:
    fontFamily: "Archivo Variable, system-ui, sans-serif"
    fontSize: "1.75rem"
    fontWeight: 700
    lineHeight: "2.125rem"
    letterSpacing: "-0.01em"
    fontVariation: "wdth 116"
  title:
    fontFamily: "Archivo Variable, system-ui, sans-serif"
    fontSize: "1.375rem"
    fontWeight: 700
    lineHeight: "1.75rem"
  strap:
    fontFamily: "Archivo Variable, system-ui, sans-serif"
    fontSize: "1.125rem"
    fontWeight: 700
    lineHeight: "1.5rem"
    fontVariation: "wdth 116"
  body:
    fontFamily: "Archivo Variable, system-ui, sans-serif"
    fontSize: "1rem"
    fontWeight: 400
    lineHeight: "1.5rem"
  interface:
    fontFamily: "Archivo Variable, system-ui, sans-serif"
    fontSize: "0.9375rem"
    fontWeight: 400
    lineHeight: "1.4375rem"
  note:
    fontFamily: "Archivo Variable, system-ui, sans-serif"
    fontSize: "0.8125rem"
    fontWeight: 400
    lineHeight: "1.1875rem"
rounded:
  btn: "10px"
  card: "14px"
spacing:
  control: "2.5rem"
  touch: "2.75rem"
  strap: "4.5rem"
components:
  button-primary:
    backgroundColor: "{colors.pitch}"
    textColor: "{colors.surface}"
    typography: "{typography.interface}"
    rounded: "{rounded.btn}"
    padding: "0 14px"
    height: "{spacing.control}"
  button-primary-hover:
    backgroundColor: "{colors.pitch-deep}"
  button-neutral:
    backgroundColor: "{colors.surface}"
    textColor: "{colors.ink}"
    rounded: "{rounded.btn}"
    height: "{spacing.control}"
  strap-agent:
    backgroundColor: "{colors.pitch}"
    textColor: "{colors.surface}"
  strap-you:
    backgroundColor: "{colors.yours}"
    textColor: "{colors.surface}"
  strap-needs:
    backgroundColor: "{colors.marigold}"
    textColor: "{colors.on-marigold}"
  strap-done:
    backgroundColor: "{colors.settled}"
    textColor: "{colors.on-settled}"
  strap-failed:
    backgroundColor: "{colors.failed}"
    textColor: "{colors.surface}"
---

# Design System: SurfAgent

## Overview

**Creative North Star: "Live match graphics"**

The live page is the picture. One strap under it says who has control, what is happening and what you can do about it, the way a broadcast graphic does during a match. Everything else stays quiet so that strap can be read from across a room.

The app is for anyone with a web errand, so there is no terminal styling, no small print and no jargon in the interface. Behavior, motion and states are specified in `docs/UX_SPEC.md`. This file covers the look.

**Key Characteristics:**
- Solid fields of color that mean something
- One typeface in two widths
- A full-width live page
- Large controls with plain verbs

## Colors

Values above are the light theme. The dark theme changes the same tokens in `frontend/src/app/globals.css`.

### Primary
- **Pitch** (#0B5440): the primary action, links, focus rings, and the strap while the agent works. Also the ground of the connect screen.

### Secondary
- **Yours** (#1C4ABA): the strap, page frame and click marks while the user has control.
- **Marigold** (#FFC42E): the strap, approval sheet and sign-in card when the user has to act. Also text selection.

- **Settled** (#C4E9D6): the strap when a task is done, and its answer in the chat.

### Neutral
- **Shell, Surface, Elevated** (#EBF2EE, #FFFFFF, #E0EAE5): green-tinted layers for the page, panels and hover.
- **Screen** (#0E201A, dark theme #040C09): the live page's place while nothing is open.
- **Ink** (#0E201A, #32473F, #485C54): primary, secondary and muted text. All pass 4.5:1 on every layer.

### Named Rules
**The Whole Field Rule.** State fills the entire strap. It is never a dot, a stripe or a badge.

**The Marigold Rule.** If a field is yellow, the user has to do something. The only other yellow is selected text and, in the dark theme, warning text.

## Typography

**All text:** Archivo Variable, bundled with the app.

### Hierarchy
- **Display** (700, 28px, wide): the opening line and the connect screen. The empty browser uses 36px on wide screens.
- **Title** (700, 22px): panel titles, dialog titles and the step being approved.
- **Strap** (700, 18px, wide): the state. Tasks in the chat use the same size at 600 in the normal width.
- **Answer** (500, 18px): what the agent found.
- **Body** (400, 16px): extracted data and explanations.
- **Interface** (400 to 600, 15px): controls, steps and lists.
- **Note** (400, 13px): hints and timestamps. Nothing is smaller.

### Named Rules
**The Wide Cut Rule.** The wide width is only for the large opening lines, the product name, the state on the strap and the approval sheet's heading. Panel and dialog titles use the normal width.

## Layout

From 1024px: a task column (400px, resizable from 340 to 700px), an 8px divider, then the live page, the strap and the steps stacked on the right. The page keeps its own proportions and gives up height first. Below 1024px, Chat or Browser fills the screen, with the strap and then the switch at the bottom.

Panels replace the conversation, and the task box stays under them. On small screens it is hidden in the Browser view and while a sign-in is open.

## Elevation & Depth

Layers are separated by tone and hairlines. Only things that float have a shadow: confirmations, the command palette and the Undo toast (`0 18px 44px`, 28% light, 50% dark). A surface has a border or a shadow, not both.

## Shapes

Controls have 10px corners and cards 14px. The strap, the approval sheet and the live page are square-edged and run the full width.

## Components

### Logo
A mouse pointer riding a wave, white on a pitch tile with rounded corners. `icon.svg` is the browser tab icon and the README logo, `apple-icon.png` is the home-screen icon, and `Logo` in `ui.tsx` draws the same shapes with the tokens. Change all three together. It stands before the name, never replaces it, and never changes with the state.

### The strap
State in the wide cut, then the goal, then the current step on a second line. Controls sit on the right in the strap's own colors. The filled one is the likely next step. Stop is set apart from the others and never moves.

### Approval sheet
The strap grown taller. It names the control and the site, then the reason and the risk, then Skip it, I'll do it and Approve, with Stop task set apart. Skip it has focus. The live page stays visible above it.

### Buttons
40px high. Primary is pitch, neutral is outlined, quiet has no outline, danger is red. Hover changes the fill and pressing moves it down 1px. A busy button shows a spinner and is disabled.

### Result card
Extracted data on the shell color with a pitch title and Copy. Numerals are tabular.

### Lists
Rows separated by hairlines, not cards.

## Do's and Don'ts

### Do:
- **Do** use the tokens. Never write a color or radius in a component.
- **Do** say each fact once. The state belongs on the strap.
- **Do** keep the live page visible while asking about it.

### Don't:
- **Don't** use a monospace face, even for data or addresses.
- **Don't** put a card inside a card.
- **Don't** add an animation without a row in `docs/UX_SPEC.md` §5.3.
