#!/usr/bin/env node

import { randomBytes } from "node:crypto";
import { spawn } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const root = path.dirname(fileURLToPath(import.meta.url));
const backendDir = path.join(root, "backend");
const frontendDir = path.join(root, "frontend");
const nextBin = path.join(frontendDir, "node_modules", "next", "dist", "bin", "next");
const frontendPort = process.env.FRONTEND_PORT || "3000";
const FRONTEND_TIMEOUT_MS = 60000;

const children = new Set();
let stopping = false;

function stop(code) {
  if (stopping) return;
  stopping = true;
  process.exitCode = code;
  for (const child of children) child.kill("SIGTERM");
  setTimeout(() => {
    for (const child of children) child.kill("SIGKILL");
    process.exit(code);
  }, 12000).unref();
}

function fail(message) {
  if (!stopping) console.error(`[SurfAgent] ${message}`);
  stop(1);
}

function start(name, args, options) {
  const child = spawn(process.execPath, args, options);
  children.add(child);
  child.on("error", (err) => fail(`The ${name} couldn't start: ${err.message}`));
  child.on("exit", (code) => {
    children.delete(child);
    if (!stopping) fail(`The ${name} stopped unexpectedly (exit code ${code ?? "none"}). See the message above.`);
  });
  return child;
}

async function waitForPage(url) {
  const deadline = Date.now() + FRONTEND_TIMEOUT_MS;
  while (!stopping && Date.now() < deadline) {
    const ok = await fetch(url, { signal: AbortSignal.timeout(20000) }).then((res) => res.ok, () => false);
    if (ok) return true;
    await new Promise((resolve) => setTimeout(resolve, 250));
  }
  return false;
}

async function main() {
  if (!fs.existsSync(nextBin) || !fs.existsSync(path.join(backendDir, "node_modules"))) {
    return fail("Dependencies are missing. Run \"npm run setup\" first.");
  }
  console.log("[SurfAgent] Starting...");
  const pairingCode = randomBytes(24).toString("base64url");
  const backend = start("agent server", ["server.js"], {
    cwd: backendDir,
    stdio: ["inherit", "inherit", "inherit", "ipc"],
    env: { ...process.env, FRONTEND_PORT: frontendPort, SURFAGENT_PAIRING_CODE: pairingCode },
  });
  const { port } = await new Promise((resolve) => backend.once("message", resolve));

  start("web app", [nextBin, "dev", "-p", frontendPort], {
    cwd: frontendDir,
    stdio: "inherit",
    env: { ...process.env, NEXT_PUBLIC_WS_PORT: String(port) },
  });
  const url = `http://localhost:${frontendPort}`;
  if (!(await waitForPage(url))) return fail("The web app didn't respond within 60 seconds.");

  const link = `${url}/#pair=${pairingCode}`;
  console.log(`[SurfAgent] Ready. Open this link once to connect your browser: ${link}`);
  if (process.env.SURFAGENT_NO_OPEN) return;
  const { default: open } = await import("open");
  await open(link).catch(() => console.log("[SurfAgent] Couldn't open a browser. Use the link above."));
}

process.on("SIGINT", () => stop(0));
process.on("SIGTERM", () => stop(0));
main().catch((err) => fail(err.message));
