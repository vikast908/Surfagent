import crypto from "node:crypto";
import { spawn } from "node:child_process";
import { chromium } from "playwright";
import { BLOOD_DISTRO, BLOOD_FILE } from "./config.js";

const START_TIMEOUT_MS = 20000;
const INSTALL_HINT = 'Run "npm run install:blood" to install it.';

// Becomes the browser, and ends it once our side of stdin closes. A crash or a
// forced stop of SurfAgent therefore never leaves a browser running. The watcher keeps no
// output open, so a browser that stops by itself is noticed right away.
const RUN = 'exec 3<&0; (cat <&3; kill $$) >/dev/null 2>&1 & exec "$0" "$@" 3<&- </dev/null';

// Blood Browser has no server mode on Windows, so there it runs in its own WSL distribution.
export function bloodCommand(args, { platform = process.platform } = {}) {
  if (platform !== "win32") return ["sh", ["-c", RUN, BLOOD_FILE, ...args]];
  return ["wsl.exe", ["-d", BLOOD_DISTRO, "--cd", "/", "--exec", "sh", "-c", RUN, "blood-browser", ...args]];
}

// Starts Blood Browser on a free local port and connects to it. The process ends
// when the returned browser is closed or disconnects.
export async function launchBlood() {
  const token = crypto.randomBytes(32).toString("hex");
  // The token keeps other programs on this computer out, and turns off file access.
  const flags = ["serve", "--cdp", "--port=0", "--no-first-page"];
  // Without this, no page can reach this computer or the local network.
  if (process.env.BLOOD_PRIVATE_NETWORKS?.toLowerCase() === "on") flags.push("--allow-private-networks");
  const [command, args] = bloodCommand(flags);
  const child = spawn(command, args, {
    env: { ...browserEnv(), BLOOD_BROWSER_TOKEN: token },
    stdio: ["pipe", "pipe", "pipe"],
    // Ctrl+C reaches SurfAgent only, which saves the session before it closes the browser.
    detached: process.platform !== "win32",
    windowsHide: true,
  });
  child.stdin.on("error", () => {});
  const stop = () => child.stdin.end();
  try {
    const port = await listeningPort(child);
    const browser = await chromium.connectOverCDP(`ws://127.0.0.1:${port}/devtools/browser`, {
      headers: { Authorization: `Bearer ${token}` },
      timeout: START_TIMEOUT_MS,
    });
    browser.on("disconnected", stop);
    return browser;
  } catch (err) {
    stop();
    throw new Error(`Blood Browser couldn't start: ${err.message.split("\n")[0].replaceAll(token, "[hidden]")}`);
  }
}

// The browser gets no API keys or other settings of ours.
function browserEnv(env = process.env) {
  const keep = ["PATH", "Path", "HOME", "USERPROFILE", "SystemRoot", "LANG", "TMPDIR", "TEMP", "TMP", "XDG_DATA_HOME", "XDG_CACHE_HOME", "FONTCONFIG_FILE"];
  const kept = Object.fromEntries(keep.filter((name) => env[name] !== undefined).map((name) => [name, env[name]]));
  return process.platform === "win32" ? { ...kept, WSL_UTF8: "1", WSLENV: "BLOOD_BROWSER_TOKEN" } : kept;
}

function listeningPort(child) {
  return new Promise((resolve, reject) => {
    let output = "";
    const timer = setTimeout(() => reject(new Error("it didn't answer within 20 seconds.")), START_TIMEOUT_MS);
    const read = (chunk) => {
      output = (output + chunk).slice(-4000);
      const port = output.match(/listening on ws:\/\/127\.0\.0\.1:(\d+)\//)?.[1];
      if (port) { clearTimeout(timer); resolve(Number(port)); }
    };
    child.stdout.on("data", read);
    child.stderr.on("data", read);
    child.once("error", (err) => {
      clearTimeout(timer);
      reject(new Error(err.code === "ENOENT" ? `${child.spawnfile} was not found. ${INSTALL_HINT}` : err.message));
    });
    child.once("close", () => {
      clearTimeout(timer);
      const missing = /not found|no distribution|DISTRO_NOT_FOUND/i.test(output);
      reject(new Error(missing ? `it isn't installed. ${INSTALL_HINT}` : output.trim().split("\n").at(-1) || "it stopped right away."));
    });
  });
}
