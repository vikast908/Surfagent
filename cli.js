#!/usr/bin/env node

import { spawn } from "child_process";
import path from "path";
import { fileURLToPath } from "url";
import fs from "fs";
import os from "os";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const backendDir = path.join(__dirname, "backend");
const frontendDir = path.join(__dirname, "frontend");

// 1. Data Directory Setup
const DATA_DIR = process.env.SURFAGENT_DATA_DIR || path.join(os.homedir(), ".surfagent");
if (!fs.existsSync(DATA_DIR)) {
  console.log(`[CLI] Creating data directory: ${DATA_DIR}`);
  fs.mkdirSync(DATA_DIR, { recursive: true });
}

// 2. Check for API Keys
const envPath = path.join(backendDir, ".env");
if (!fs.existsSync(envPath) && !process.env.OPENAI_API_KEY && !process.env.ANTHROPIC_API_KEY) {
  console.warn("⚠️  Warning: No API keys found in environment or backend/.env");
  console.warn("Please set OPENAI_API_KEY or ANTHROPIC_API_KEY to use SurfAgent.");
}

console.log("🚀 Launching SurfAgent...");

// 3. Start Backend
const backend = spawn("node", ["server.js"], {
  cwd: backendDir,
  stdio: "inherit",
  env: { ...process.env }
});

// 4. Start Frontend
// In a real package, we'd use 'npm run start' if built, but for now 'npm run dev'
const frontend = spawn("npm", ["run", "dev"], {
  cwd: frontendDir,
  stdio: "inherit",
  env: { ...process.env, NEXT_PUBLIC_WS_URL: "ws://localhost:8080" }
});

// 5. Cleanup on Exit
process.on("SIGINT", () => {
  console.log("\n[CLI] Shutting down...");
  backend.kill();
  frontend.kill();
  process.exit();
});

// 6. Open Browser
setTimeout(() => {
  const url = "http://localhost:3000";
  console.log(`🌍 SurfAgent UI is ready at ${url}`);
  // We'll use a dynamic import for 'open' since it's ESM
  import("open").then(module => module.default(url)).catch(() => {
    console.log("Please open the URL manually in your browser.");
  });
}, 5000);
