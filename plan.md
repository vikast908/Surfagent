# 🛠️ Build Plan – AI Browser Agent (Manus-style)

## 🎯 Goal
Build an MVP of an AI-powered browser agent with:
- Natural language input
- Live browser streaming
- Action execution (click, type, navigate)
- User controls (pause/resume/takeover)

---

## 🧱 Tech Stack

### Frontend
- Next.js
- Tailwind CSS
- WebSocket client

### Backend
- Node.js (or Python)
- LLM API (OpenAI / Claude)
- WebSocket server

### Automation
- Playwright

---

## 🗓️ Phase-wise Plan

---

## 🚀 Phase 1: UI Skeleton (Day 1–2)

### Tasks
- Setup Next.js app
- Create layout:
  - Left: Chat panel
  - Right: Browser stream
  - Bottom: Logs / actions
- Add input box + message history
- Add control buttons:
  - Run
  - Pause
  - Resume

### Output
- Static UI (no backend yet)

---

## ⚙️ Phase 2: Browser Setup (Day 2–3)

### Tasks
- Setup Playwright
- Launch browser (headed mode)
- Basic commands:
  - goto(url)
  - click(selector)
  - type(selector, text)

### Output
- Script that controls browser manually

---

## 📡 Phase 3: Streaming (Day 3–4)

### Tasks
- Capture screenshots every 500ms
- Setup WebSocket server
- Send screenshots to frontend
- Render stream in UI

### Output
- Live browser visible in UI

---

## 🧠 Phase 4: Agent Loop (Day 4–5)

### Tasks
- Integrate LLM
- Convert user input → structured JSON actions
- Build loop:
  1. Plan
  2. Execute
  3. Observe
  4. Repeat

### Output
- Basic autonomous execution

---

## 🎮 Phase 5: Controls (Day 5)

### Tasks
- Pause execution
- Resume execution
- Step-by-step mode (optional)
- Manual override flag

### Output
- User can control agent

---

## 🧪 Phase 6: Stability (Day 6–7)

### Tasks
- Error handling:
  - Retry failed actions
- Timeout handling
- Basic logging

### Output
- Stable MVP

---

## 📦 Deliverables

- Working UI (Next.js)
- Backend agent server
- Playwright automation
- Live browser stream
- Basic agent loop

---

## ⚠️ Risks

- Selectors breaking
- LLM incorrect actions
- Streaming latency
- Login / CAPTCHA issues

---

## 🔁 Future Improvements

- Memory (task context)
- Multi-tab support
- Smarter planning
- Voice input
- Cloud browser infra

---

## ✅ Definition of Done (MVP)

- User enters instruction
- Agent performs actions in browser
- User sees live execution
- User can pause/resume
- Task completes successfully