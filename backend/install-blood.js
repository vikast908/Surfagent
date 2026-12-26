// Installs the pinned Blood Browser release after checking its SHA-256. On Windows it
// goes into a small WSL distribution of its own that can't see the Windows drives.
import crypto from "node:crypto";
import { spawnSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { gunzipSync } from "node:zlib";
import { BLOOD_DIR, BLOOD_DISTRO, BLOOD_FILE } from "./config.js";

const VERSION = "0.1.1";
const RELEASE = `https://github.com/context-dot-dev/blood-browser/releases/download/v${VERSION}`;
const BUILDS = {
  "linux-x64": ["blood-browser-linux-x64.gz", "0456b8a9be60a4f03fc6be2628e568885d238a7a9d7c631fa8f5a024e8e0bf03"],
  "linux-arm64": ["blood-browser-linux-arm64.gz", "68735ad734c40b1f287fbab69e0e225f20948fc62ed1cedff243294e7f8d53a8"],
  "darwin-arm64": ["blood-browser-macos-arm64.gz", "2d508b1d5e221196461ce174948debb32d02461e9aff038a359c37355ff5b34b"],
};
const UBUNTU = {
  url: "https://cdimage.ubuntu.com/ubuntu-base/releases/24.04/release/ubuntu-base-24.04.5-base-amd64.tar.gz",
  sha256: "e77b6f10c2590cef872b33ee9f635a0e3fd1f57fb074c0e52b5c7f56147a0c86",
};
const FONTS = "fonts-liberation fonts-noto-core fonts-noto-color-emoji";

// Runs once, as root, inside the new distribution.
const SETUP = `set -e
export DEBIAN_FRONTEND=noninteractive
apt-get update -qq
apt-get install -y -qq --no-install-recommends ca-certificates ${FONTS} >/dev/null
id browser >/dev/null 2>&1 || useradd --create-home --shell /bin/sh browser
printf '[automount]\\nenabled=false\\nmountFsTab=false\\n[interop]\\nenabled=false\\nappendWindowsPath=false\\n[user]\\ndefault=browser\\n' > /etc/wsl.conf
`;
const PLACE = "cat > /usr/local/bin/blood-browser.new && chmod 755 /usr/local/bin/blood-browser.new && mv /usr/local/bin/blood-browser.new /usr/local/bin/blood-browser";

async function download(url, sha256) {
  console.log(`Downloading ${path.basename(url)}...`);
  const res = await fetch(url);
  if (!res.ok) throw new Error(`${url} answered with ${res.status}.`);
  const data = Buffer.from(await res.arrayBuffer());
  if (crypto.createHash("sha256").update(data).digest("hex") !== sha256) {
    throw new Error(`${path.basename(url)} doesn't match its known SHA-256, so it was not installed.`);
  }
  return data;
}

function run(command, args, { input, quiet = false } = {}) {
  const result = spawnSync(command, args, { input, encoding: "utf8", env: { ...process.env, WSL_UTF8: "1" }, windowsHide: true, maxBuffer: 1 << 26 });
  if (result.error) throw result.error;
  if (result.status !== 0 && !quiet) throw new Error((result.stderr || result.stdout).trim() || `${command} failed.`);
  return result;
}

const wsl = (args, options) => run("wsl.exe", args, options);
const inDistro = (args, options) => wsl(["-d", BLOOD_DISTRO, "-u", "root", "--cd", "/", "--exec", ...args], options);
const isCurrent = (result) => result.status === 0 && result.stdout.includes(`blood-browser ${VERSION}`);

async function installOnWindows() {
  if (isCurrent(inDistro(["blood-browser", "version"], { quiet: true }))) return "already installed";
  const names = wsl(["-l", "-q"], { quiet: true }).stdout.split(/\r?\n/).map((name) => name.trim());
  const [asset, sha256] = BUILDS["linux-x64"];
  const folder = path.join(BLOOD_DIR, "distro");
  if (names.includes(BLOOD_DISTRO) && !fs.existsSync(folder)) {
    throw new Error(`A WSL distribution named "${BLOOD_DISTRO}" already exists and wasn't made by this installer, so it was left alone.`);
  }
  if (!names.includes(BLOOD_DISTRO)) {
    const image = path.join(BLOOD_DIR, "ubuntu-base.tar.gz");
    fs.mkdirSync(BLOOD_DIR, { recursive: true });
    fs.writeFileSync(image, await download(UBUNTU.url, UBUNTU.sha256));
    // Version 1 needs no virtualization and shares the network with Windows.
    try {
      wsl(["--import", BLOOD_DISTRO, folder, image, "--version", "1"]);
    } finally {
      fs.rmSync(image, { force: true });
    }
  }
  console.log("Setting up the WSL environment and its fonts...");
  inDistro(["sh", "-s"], { input: SETUP });
  inDistro(["sh", "-c", PLACE], { input: gunzipSync(await download(`${RELEASE}/${asset}`, sha256)) });
  wsl(["--terminate", BLOOD_DISTRO]);
  if (!isCurrent(inDistro(["blood-browser", "version"], { quiet: true }))) throw new Error("The installed program doesn't start.");
  return `installed in the WSL distribution "${BLOOD_DISTRO}" (remove it with: wsl --unregister ${BLOOD_DISTRO})`;
}

async function installHere() {
  const build = BUILDS[`${process.platform}-${process.arch}`];
  if (!build) throw new Error(`There is no Blood Browser build for ${process.platform} on ${process.arch}. SurfAgent can use Chromium instead.`);
  if (fs.existsSync(BLOOD_FILE) && isCurrent(run(BLOOD_FILE, ["version"], { quiet: true }))) return "already installed";
  const program = gunzipSync(await download(`${RELEASE}/${build[0]}`, build[1]));
  fs.mkdirSync(path.dirname(BLOOD_FILE), { recursive: true });
  fs.writeFileSync(`${BLOOD_FILE}.new`, program, { mode: 0o755 });
  fs.renameSync(`${BLOOD_FILE}.new`, BLOOD_FILE);
  run(BLOOD_FILE, ["version"]);
  return `installed at ${BLOOD_FILE}`;
}

try {
  console.log(`Blood Browser ${VERSION}: ${await (process.platform === "win32" ? installOnWindows() : installHere())}.`);
  console.log("To use it, set BROWSER_ENGINE=blood in backend/.env and start SurfAgent again.");
} catch (err) {
  console.error(`Blood Browser couldn't be installed: ${err.message}`);
  if (process.platform === "win32") console.error('It needs the "Windows Subsystem for Linux" feature. To turn that on, run "wsl --install --no-distribution" as administrator and restart Windows.');
  console.error("SurfAgent works without it: leave BROWSER_ENGINE unset to use Chromium.");
  process.exit(1);
}
