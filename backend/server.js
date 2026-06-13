import { WebSocketServer } from "ws";
import { BrowserManager } from "./browser.js";
import { Agent } from "./agent.js";
import { Logger } from "./logger.js";
import { CredentialVault } from "./vault.js";
import { MACROS_FILE } from "./config.js";
import fs from "fs";
import dotenv from "dotenv";

// Helper to load/save macros
function loadMacros() {
  try {
    if (fs.existsSync(MACROS_FILE)) {
      return JSON.parse(fs.readFileSync(MACROS_FILE, "utf-8"));
    }
  } catch { /* ignore */ }
  return [{ id: "1", title: "Test Macro", prompt: "Navigate to google.com and search for kittens" }];
}
function saveMacros(macros) {
  try {
    fs.writeFileSync(MACROS_FILE, JSON.stringify(macros, null, 2));
  } catch { /* ignore */ }
}

dotenv.config();

const PORT = parseInt(process.env.PORT || "8080", 10);
const LLM_PROVIDER = (process.env.LLM_PROVIDER || "anthropic").toLowerCase();

const API_KEY =
  LLM_PROVIDER === "openai"
    ? process.env.OPENAI_API_KEY
    : process.env.ANTHROPIC_API_KEY;

if (!API_KEY || API_KEY.startsWith("your-")) {
  console.error(
    `ERROR: Set ${LLM_PROVIDER === "openai" ? "OPENAI_API_KEY" : "ANTHROPIC_API_KEY"} in backend/.env`
  );
  process.exit(1);
}

// Visual grounding on by default; set LLM_VISION=off to run text-only (cheaper, but blind).
const LLM_VISION = (process.env.LLM_VISION || "on").toLowerCase() !== "off";

const agentOpts = { provider: LLM_PROVIDER, apiKey: API_KEY, vision: LLM_VISION };

const WS_AUTH_TOKEN = process.env.WS_AUTH_TOKEN || "surfagent_dev_token_2026";

const wss = new WebSocketServer({ 
  port: PORT,
  verifyClient: (info, callback) => {
    const url = new URL(info.req.url, `http://${info.req.headers.host}`);
    const token = url.searchParams.get("token");
    
    if (token === WS_AUTH_TOKEN) {
      callback(true);
    } else {
      console.warn(`[Server] Rejected unauthorized connection attempt from ${info.req.socket.remoteAddress}`);
      callback(false, 401, "Unauthorized: Invalid or missing token");
    }
  }
});

const browser = new BrowserManager();
let agent = new Agent(agentOpts);
let currentTaskRunning = false;
const logger = new Logger();
const vault = new CredentialVault(process.env.VAULT_SECRET);

async function init() {
  await browser.launch();
  console.log(`[Server] Browser launched`);
  console.log(`[Server] LLM provider: ${LLM_PROVIDER}`);
  console.log(`[Server] Visual grounding: ${LLM_VISION ? "on" : "off"}`);
  console.log(`[Server] WebSocket server running on ws://localhost:${PORT}`);
}

// Catch unhandled rejections so the server doesn't crash
process.on("unhandledRejection", (err) => {
  console.error("[Server] Unhandled rejection:", err);
  currentTaskRunning = false;
});

wss.on("connection", (ws) => {
  console.log("[Server] Client connected");

  const send = (type, data = {}) => {
    if (ws.readyState === ws.OPEN) {
      ws.send(JSON.stringify({ type, ...data }));
    }
  };

  // Helper to ensure screenshot streaming is always active
  const ensureStreaming = () => {
    browser.startStreaming((frame) => {
      send("screenshot", frame);
    }, 500);
  };

  ensureStreaming();

  send("status", { status: currentTaskRunning ? "running" : "idle" });

  ws.on("message", async (raw) => {
    let msg;
    try {
      msg = JSON.parse(raw.toString());
    } catch {
      console.warn("[Server] Malformed WS message, ignoring");
      return;
    }

    switch (msg.type) {
      case "ping": {
        send("pong", {});
        break;
      }

      // ── Macros ────────────────────────────────────────────────
      case "macros_list": {
        send("macros_list", { macros: loadMacros() });
        break;
      }
      case "macro_save": {
        const macros = loadMacros();
        macros.push({ id: Math.random().toString(36).slice(2, 10), title: msg.title, prompt: msg.prompt });
        saveMacros(macros);
        send("macros_list", { macros: loadMacros() });
        break;
      }
      case "macro_delete": {
        let macros = loadMacros();
        macros = macros.filter(m => m.id !== msg.id);
        saveMacros(macros);
        send("macros_list", { macros: loadMacros() });
        break;
      }

      // ── Credential Vault ──────────────────────────────────────
      case "vault_list": {
        send("vault_list", { credentials: vault.list() });
        break;
      }
      case "vault_save": {
        vault.save(msg.domain, msg.label, msg.fields);
        send("vault_list", { credentials: vault.list() });
        send("agent_message", { content: `Credentials saved for ${msg.domain}.` });
        break;
      }
      case "vault_delete": {
        vault.delete(msg.id);
        send("vault_list", { credentials: vault.list() });
        break;
      }

      case "task": {
        if (currentTaskRunning) {
          send("error", { message: "A task is already running. Stop it first." });
          return;
        }

        const instruction = msg.instruction;
        if (!instruction || typeof instruction !== "string") {
          send("error", { message: "No instruction provided." });
          return;
        }

        // Input validation — cap instruction length
        if (instruction.length > 2000) {
          send("error", { message: "Instruction too long (max 2000 characters)." });
          return;
        }

        currentTaskRunning = true;
        ensureStreaming();
        logger.startSession(instruction);

        try {
          await agent.run(instruction, browser, {
            onAction: (action, status, detail) => {
              send("action", { action, status, detail });
              if (status === "running") logger.logAction(action, detail);
              else logger.logActionResult(action, status, detail);
            },
            onThinking: (content) => {
              send("thinking", { content });
            },
            onMessage: (content) => {
              send("agent_message", { content });
            },
            onStatus: (status) => {
              send("status", { status });
              logger.logStatus(status);
              if (status === "completed") logger.endSession("completed", "Task finished successfully");
              else if (status === "error") logger.endSession("error", "Task failed");
            },
            onError: (message) => {
              send("error", { message });
            },
            onConfidence: (data) => {
              send("confidence", data);
            },
            onMemory: (data) => {
              send("memory", data);
            },
            onCaptcha: async () => {
              agent.pause();
              logger.logTakeover("Blocker detected — manual control");
              send("action", { action: "blocker", status: "running", detail: "Blocker detected — click 'Take Control' to resolve it in the browser view" });
              send("takeover_ready", {});
            },
            onLoginDetected: async (fields) => {
              logger.logLoginDetected(fields, browser.getUrl());
              // Check vault for saved credentials
              const saved = vault.getForDomain(browser.getUrl());
              if (saved.length > 0) {
                const cred = saved[0];
                send("agent_message", { content: `Using saved credentials for ${cred.domain}...` });
                try {
                  await browser.fillCredentials(cred.fields);
                  ensureStreaming();
                  send("agent_message", { content: "Credentials filled. Logging in..." });
                  await new Promise((r) => setTimeout(r, 3000));
                  // Check if still on login page — might need more time
                  const stillLogin = await browser.detectLoginForm();
                  if (stillLogin) {
                    // Still on login — might be a CAPTCHA or error after submit
                    send("agent_message", { content: "Login page still showing — may need manual intervention." });
                    await new Promise((r) => setTimeout(r, 2000));
                  }
                  agent.resume();
                } catch (err) {
                  send("error", { message: `Auto-fill failed: ${err.message}` });
                  send("login_detected", { fields });
                }
              } else {
                send("login_detected", { fields });
              }
            },
            logger,
          });
        } catch (err) {
          console.error("[Server] Agent error:", err);
          send("error", { message: err.message });
          send("status", { status: "error" });
          logger.endSession("error", err.message);
        } finally {
          currentTaskRunning = false;
        }

        break;
      }

      case "credentials": {
        try {
          await browser.fillCredentials(msg);
          ensureStreaming();
          logger.logCredentialFill(true);
          send("agent_message", { content: "Credentials filled. Submitting..." });
          // Save to vault if user opted in
          if (msg._save && msg._domain) {
            vault.save(msg._domain, msg._label || msg._domain, msg);
            send("agent_message", { content: `Credentials saved for ${msg._domain}.` });
          }
          await new Promise((r) => setTimeout(r, 2000));
          agent.resume();
        } catch (err) {
          logger.logCredentialFill(false, err.message);
          send("error", { message: `Failed to fill credentials: ${err.message}` });
          agent.resume();
        }
        break;
      }

      case "browser_action": {
        try {
          logger.logBrowserAction(msg.action, { x: msg.x, y: msg.y, text: msg.text, key: msg.key, deltaY: msg.deltaY });
          if (msg.action === "navigate") {
            let url = msg.url || "";
            if (!url.startsWith("http://") && !url.startsWith("https://")) url = "https://" + url;
            await browser.page?.goto(url, { waitUntil: "domcontentloaded", timeout: 15000 });
          } else if (msg.action === "click") {
            await browser.page?.mouse.click(msg.x, msg.y);
          } else if (msg.action === "scroll") {
            await browser.page?.mouse.wheel(0, msg.deltaY || 300);
          } else if (msg.action === "type") {
            await browser.page?.keyboard.type(msg.text);
          } else if (msg.action === "press") {
            await browser.page?.keyboard.press(msg.key);
          } else if (msg.action === "switch_tab") {
            const pages = browser.context?.pages() || [];
            if (msg.index >= 0 && msg.index < pages.length) {
              browser.page = pages[msg.index];
              await browser.page.bringToFront();
            }
          }
        } catch (err) {
          send("error", { message: `Browser action failed: ${err.message}` });
        }
        break;
      }

      case "control": {
        switch (msg.action) {
          case "pause":
            agent.pause();
            send("status", { status: "paused" });
            break;
          case "resume":
            agent.resume();
            send("status", { status: "running" });
            break;
          case "stop":
            agent.stop();
            currentTaskRunning = false;
            logger.endSession("stopped", "Stopped by user");
            send("status", { status: "idle" });
            agent = new Agent(agentOpts);
            break;
          case "takeover":
            agent.pause();
            logger.logTakeover("User clicked Take Control");
            send("takeover_ready", {});
            break;
          case "handback":
            agent.resume();
            logger.logHandback();
            ensureStreaming();
            send("status", { status: currentTaskRunning ? "running" : "idle" });
            send("agent_message", { content: "Control returned to agent. Resuming..." });
            break;
          case "restart_browser":
            send("agent_message", { content: "Restarting browser..." });
            try {
              agent.stop();
              currentTaskRunning = false;
              agent = new Agent(agentOpts);
              await browser.close();
              await browser.launch();
              ensureStreaming();
              send("status", { status: "idle" });
              send("agent_message", { content: "Browser restarted successfully." });
            } catch (err) {
              send("error", { message: `Browser restart failed: ${err.message}` });
            }
            break;
        }
        break;
      }
    }
  });

  ws.on("close", () => {
    console.log("[Server] Client disconnected");
    browser.stopStreaming();
  });
});

// Graceful shutdown
process.on("SIGINT", async () => {
  console.log("\n[Server] Shutting down...");
  agent.stop();
  currentTaskRunning = false;
  browser.stopStreaming();
  await browser.close();
  wss.close();
  process.exit(0);
});

init().catch((err) => {
  console.error("[Server] Init failed:", err);
  process.exit(1);
});
