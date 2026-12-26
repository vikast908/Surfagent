import http from "node:http";
import { randomUUID } from "node:crypto";
import { fileURLToPath } from "node:url";
import dotenv from "dotenv";
import { WebSocket, WebSocketServer } from "ws";
import { Agent } from "./agent.js";
import { SessionAuth, allowedOrigins, loadInstall } from "./auth.js";
import { BrowserManager } from "./browser.js";
import { MACROS_FILE, RUNS_FILE, resolvePort, resolveProvider } from "./config.js";
import { Logger } from "./logger.js";
import { ProtocolError, parseCommand } from "./protocol.js";
import { CommandRejected, RunController } from "./runs.js";
import { ListStore } from "./store.js";
import { CredentialVault } from "./vault.js";

const MAX_BUFFERED_BYTES = 1024 * 1024;
const REVOKED = 4001;

const isMacro = (m) => [m?.id, m?.title, m?.prompt].every((v) => typeof v === "string");
const isRun = (r) => typeof r?.id === "string" && typeof r?.instruction === "string";

export function createServer({ browser, vault, logger, createAgent, auth, macros, runs }) {
  const clients = new Map();

  const send = (ws, type, data = {}) => {
    if (ws.readyState === WebSocket.OPEN) ws.send(JSON.stringify({ type, ...data }));
  };
  const broadcast = (type, data) => {
    for (const ws of clients.keys()) send(ws, type, data);
  };

  const controller = new RunController({ browser, vault, logger, runs, createAgent, emit: broadcast });
  browser.onState = (state) => controller.browserChanged(state);

  const listMessage = (store, key) => {
    const { status, items, error } = store.read();
    return { status, [key]: items, error };
  };
  const macrosChanged = (change) => broadcast("macros_list", { status: "ready", macros: macros.update(change) });
  const vaultChanged = () => broadcast("vault_list", controller.vaultList());

  let lastFrame = null;
  const onFrame = (frame) => {
    lastFrame = frame;
    for (const ws of clients.keys()) {
      // A slow client skips frames instead of falling further behind.
      if (ws.bufferedAmount < MAX_BUFFERED_BYTES) send(ws, "screenshot", frame);
    }
  };

  const controls = {
    pause: (m) => controller.pause(m.runId),
    resume: (m) => controller.resume(m.runId),
    stop: () => controller.stop(),
    takeover: (m) => controller.takeOver(m.runId),
    handback: (m) => controller.handBack(m.runId),
    restart_browser: () => controller.restartBrowser(),
    clear_session: () => controller.restartBrowser({ clearSession: true }),
  };

  const handlers = {
    snapshot: (_, ws) => send(ws, "snapshot", controller.snapshot()),
    task: (m) => controller.start(m),
    control: (m) => controls[m.action](m),
    browser_action: (m) => controller.manual(m),
    action_decision: (m) => controller.decide(m),
    credentials: (m) => controller.submitLogin(m),
    credential_choice: (m) => controller.chooseCredential(m),
    run_history: (_, ws) => send(ws, "run_history", listMessage(runs, "runs")),
    run_history_reset: () => {
      runs.reset();
      broadcast("run_history", listMessage(runs, "runs"));
    },
    macros_list: (_, ws) => send(ws, "macros_list", listMessage(macros, "macros")),
    macros_reset: () => {
      macros.reset();
      broadcast("macros_list", listMessage(macros, "macros"));
    },
    macro_save: (m) => macrosChanged((items) => [...items, { id: randomUUID(), title: m.title.trim(), prompt: m.prompt.trim() }]),
    macro_delete: (m) => macrosChanged((items) => items.filter((item) => item.id !== m.id)),
    vault_list: (_, ws) => send(ws, "vault_list", controller.vaultList()),
    vault_save: (m) => {
      vault.upsert(m);
      vaultChanged();
    },
    vault_delete: (m) => {
      vault.delete(m.id);
      vaultChanged();
    },
    vault_reset: () => {
      vault.reset();
      vaultChanged();
    },
  };

  async function handle(ws, raw) {
    let command;
    try {
      command = parseCommand(raw);
      if (command.type === "ping") return send(ws, "pong");
      const result = await handlers[command.type](command, ws);
      if (command.requestId) send(ws, "ack", { requestId: command.requestId, ...(result?.runId && { runId: result.runId }) });
    } catch (err) {
      if (!(err instanceof ProtocolError) && !(err instanceof CommandRejected)) console.error(`[Server] ${command?.type} failed:`, err.message);
      send(ws, "rejected", {
        requestId: command?.requestId ?? err.requestId,
        message: browser.redact(err.message).split("\n")[0],
      });
    }
  }

  const server = http.createServer(async (req, res) => {
    const { origin } = req.headers;
    if (req.method === "GET" && req.url === "/health") return res.writeHead(200).end("ok");
    if (req.url !== "/session" || !auth.originAllowed(origin)) return res.writeHead(403).end();
    res.setHeader("Access-Control-Allow-Origin", origin);
    res.setHeader("Access-Control-Allow-Credentials", "true");
    res.setHeader("Vary", "Origin");
    if (req.method === "OPTIONS") {
      return res.writeHead(204, { "Access-Control-Allow-Methods": "GET, POST", "Access-Control-Allow-Headers": "Content-Type" }).end();
    }
    if (req.method === "GET") return res.writeHead(auth.sessionFor(req) ? 204 : 401).end();
    if (req.method !== "POST") return res.writeHead(405).end();
    try {
      let body = "";
      for await (const chunk of req) {
        body += chunk;
        if (body.length > 1000) return res.writeHead(413).end();
      }
      const session = auth.pair(JSON.parse(body).code);
      if (!session) return res.writeHead(401).end();
      for (const [ws, owner] of clients) if (!auth.isCurrent(owner)) ws.close(REVOKED, "Paired elsewhere");
      res.writeHead(204, { "Set-Cookie": session.cookie }).end();
    } catch (err) {
      res.writeHead(err instanceof SyntaxError ? 400 : 500).end();
    }
  });

  const wss = new WebSocketServer({ noServer: true, maxPayload: 64 * 1024 });
  server.on("upgrade", (req, socket, head) => {
    const session = auth.originAllowed(req.headers.origin) && auth.sessionFor(req);
    wss.handleUpgrade(req, socket, head, (ws) => {
      // Accepting first lets the browser read why it was refused.
      if (!session) return ws.close(REVOKED, "Pair this browser first");
      wss.emit("connection", ws, session);
    });
  });

  wss.on("connection", (ws, session) => {
    clients.set(ws, session);
    if (clients.size === 1) browser.startStreaming(onFrame);
    ws.on("message", (raw) => {
      if (!auth.isCurrent(session)) return ws.close(REVOKED, "Session ended");
      handle(ws, raw);
    });
    ws.on("error", () => ws.terminate());
    ws.on("close", () => {
      clients.delete(ws);
      if (clients.size === 0) browser.stopStreaming();
    });
    send(ws, "snapshot", controller.snapshot());
    send(ws, "run_history", listMessage(runs, "runs"));
    if (lastFrame && lastFrame.generation === browser.generation) send(ws, "screenshot", lastFrame);
  });

  const close = async () => {
    await controller.stop();
    browser.stopStreaming();
    await browser.close();
    for (const ws of clients.keys()) ws.terminate();
    await new Promise((resolve) => server.close(resolve));
  };

  return { server, controller, close };
}

async function main() {
  dotenv.config();
  const provider = resolveProvider();
  const port = resolvePort();
  const install = loadInstall();
  const frontend = `http://localhost:${process.env.FRONTEND_PORT || "3000"}`;
  const announce = (code) => console.log(`[Server] Open SurfAgent: ${frontend}/#pair=${code}`);
  const auth = new SessionAuth({
    install,
    origins: allowedOrigins(),
    pairingCode: process.env.SURFAGENT_PAIRING_CODE,
    onPairingCode: announce,
  });
  const browser = new BrowserManager();
  const { server, close } = createServer({
    browser,
    auth,
    vault: new CredentialVault(process.env.VAULT_SECRET, { installSecret: install.vaultSecret }),
    logger: new Logger({ redact: (text) => browser.redact(text) }),
    createAgent: () => new Agent(provider),
    macros: new ListStore(MACROS_FILE, isMacro, 100),
    runs: new ListStore(RUNS_FILE, isRun, 30),
  });

  await browser.launch();
  await new Promise((resolve, reject) => {
    server.once("error", reject);
    server.listen(port, "127.0.0.1", resolve);
  });
  console.log(`[Server] ${provider.provider} · ${provider.model || "default model"} · vision ${provider.vision ? "on" : "off"} · port ${port}`);
  if (process.env.SURFAGENT_PAIRING_CODE) process.send?.({ ready: true, port });
  else announce(auth.code);

  let closing = false;
  const shutdown = async () => {
    if (closing) return;
    closing = true;
    console.log("\n[Server] Shutting down...");
    const deadline = setTimeout(() => process.exit(1), 10000);
    await close().catch((err) => console.error("[Server] Shutdown failed:", err.message));
    clearTimeout(deadline);
    process.exit(0);
  };
  process.on("SIGINT", shutdown);
  process.on("SIGTERM", shutdown);
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  main().catch((err) => {
    console.error(`[Server] ${err.message}`);
    process.exit(1);
  });
}
