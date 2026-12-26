import crypto from "crypto";
import fs from "fs";
import { INSTALL_FILE } from "./config.js";
import { writeFileAtomic } from "./store.js";

const COOKIE = "surfagent_session";
const SESSION_MS = 12 * 60 * 60 * 1000;
const MAX_PAIR_FAILURES = 10;

export function loadInstall(file = INSTALL_FILE) {
  if (fs.existsSync(file)) return JSON.parse(fs.readFileSync(file, "utf-8"));
  const install = {
    vaultSecret: crypto.randomBytes(32).toString("hex"),
    sessionKey: crypto.randomBytes(32).toString("hex"),
    sessionId: null,
  };
  writeFileAtomic(file, JSON.stringify(install));
  return install;
}

function same(a, b) {
  const digest = (value) => crypto.createHash("sha256").update(String(value)).digest();
  return crypto.timingSafeEqual(digest(a), digest(b));
}

export function allowedOrigins(env = process.env) {
  const port = env.FRONTEND_PORT || "3000";
  const extra = (env.ALLOWED_ORIGINS || "").split(",").map((o) => o.trim()).filter(Boolean);
  return new Set([`http://localhost:${port}`, `http://127.0.0.1:${port}`, ...extra]);
}

// One paired UI session at a time. Pairing needs the single-use code printed in
// the terminal, and a new pairing revokes the previous session.
export class SessionAuth {
  constructor({ install, origins, pairingCode, file = INSTALL_FILE, onPairingCode = () => {} }) {
    Object.assign(this, { install, origins, file, onPairingCode });
    this.failures = 0;
    this.code = pairingCode || this._newCode();
  }

  _newCode() {
    return crypto.randomBytes(24).toString("base64url");
  }

  _sign(value) {
    return crypto.createHmac("sha256", this.install.sessionKey).update(value).digest("base64url");
  }

  originAllowed(origin) {
    return this.origins.has(origin);
  }

  pair(code) {
    if (typeof code !== "string" || !same(code, this.code)) {
      if (++this.failures >= MAX_PAIR_FAILURES) this._rotate();
      return null;
    }
    const sessionId = crypto.randomUUID();
    const install = { ...this.install, sessionId };
    writeFileAtomic(this.file, JSON.stringify(install));
    this.install = install;
    this._rotate();
    const value = `${sessionId}.${Date.now() + SESSION_MS}`;
    return {
      sessionId,
      cookie: `${COOKIE}=${value}.${this._sign(value)}; HttpOnly; SameSite=Strict; Path=/; Max-Age=${SESSION_MS / 1000}`,
    };
  }

  _rotate() {
    this.failures = 0;
    this.code = this._newCode();
    this.onPairingCode(this.code);
  }

  sessionFor(req) {
    const entry = (req.headers.cookie || "").split(/;\s*/).find((c) => c.startsWith(`${COOKIE}=`));
    if (!entry) return null;
    const [id, expires, signature] = entry.slice(COOKIE.length + 1).split(".");
    if (!signature || !same(signature, this._sign(`${id}.${expires}`))) return null;
    if (Number(expires) <= Date.now() || id !== this.install.sessionId) return null;
    return { id, expires: Number(expires) };
  }

  isCurrent(session) {
    return session.id === this.install.sessionId && session.expires > Date.now();
  }
}
