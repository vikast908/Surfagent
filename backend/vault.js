import crypto from "crypto";
import fs from "fs";
import { VAULT_FILE } from "./config.js";
import { quarantine, writeFileAtomic } from "./store.js";

const ALGORITHM = "aes-256-gcm";
// Published in earlier releases, so these only ever unlock a vault for migration.
const PUBLIC_SECRETS = ["surfagent-default-key-change-me", "your-vault-secret"];
const CREDENTIAL_FIELDS = ["username", "password"];

const getKey = (secret) => crypto.scryptSync(secret, "surfagent-vault-salt", 32);

function encrypt(text, secret) {
  const iv = crypto.randomBytes(16);
  const cipher = crypto.createCipheriv(ALGORITHM, getKey(secret), iv);
  const encrypted = cipher.update(text, "utf8", "hex") + cipher.final("hex");
  return `${iv.toString("hex")}:${cipher.getAuthTag().toString("hex")}:${encrypted}`;
}

function decrypt(data, secret) {
  const [iv, tag, encrypted] = data.trim().split(":");
  const decipher = crypto.createDecipheriv(ALGORITHM, getKey(secret), Buffer.from(iv, "hex"));
  decipher.setAuthTag(Buffer.from(tag, "hex"));
  return decipher.update(encrypted, "hex", "utf8") + decipher.final("utf8");
}

const isLoopback = (host) => host === "localhost" || host === "127.0.0.1" || host === "[::1]";

// Returns an exact origin, treating www.example.com and example.com as one site.
// Plain HTTP is only accepted for loopback hosts.
export function normalizeOrigin(value) {
  try {
    const text = String(value).trim();
    const url = new URL(/^[a-z][a-z0-9+.-]*:\/\//i.test(text) ? text : `https://${text}`);
    if (url.protocol !== "https:" && !(url.protocol === "http:" && isLoopback(url.hostname))) return null;
    if (!isLoopback(url.hostname) && !url.hostname.includes(".")) return null;
    const host = url.hostname.replace(/^www\./, "");
    return `${url.protocol}//${host}${url.port ? `:${url.port}` : ""}`;
  } catch {
    return null;
  }
}

// Older entries stored a loose domain. One that isn't a full site address is kept
// as written: it matches no site until the user corrects it.
function migrateEntry(entry) {
  const saved = entry.origin || entry.domain;
  const origin = normalizeOrigin(saved) || saved;
  const fields = {};
  for (const [key, value] of Object.entries(entry.fields || {})) {
    if (key.startsWith("_") || key === "type" || typeof value !== "string") continue;
    fields[key.toLowerCase().includes("pass") ? "password" : "username"] = value;
  }
  return { id: entry.id, origin, label: entry.label || origin, fields, createdAt: entry.createdAt, version: entry.version || 1 };
}

export class CredentialVault {
  constructor(secret, { file = VAULT_FILE, installSecret } = {}) {
    this.file = file;
    this.secret = secret && !PUBLIC_SECRETS.includes(secret) ? secret : installSecret;
    if (!this.secret) throw new Error("The credential vault needs VAULT_SECRET or an install secret.");
    this.fallbackSecrets = [installSecret, ...PUBLIC_SECRETS].filter((s) => s && s !== this.secret);
    this.credentials = [];
    this.locked = false;
    this._load();
  }

  _load() {
    if (!fs.existsSync(this.file)) return;
    let raw;
    try {
      raw = fs.readFileSync(this.file, "utf-8");
    } catch {
      this.locked = true;
      return;
    }
    for (const secret of [this.secret, ...this.fallbackSecrets]) {
      let entries;
      try {
        entries = JSON.parse(decrypt(raw, secret));
      } catch {
        continue;
      }
      const migrated = entries.map(migrateEntry);
      if (secret !== this.secret || JSON.stringify(migrated) !== JSON.stringify(entries)) this._commit(migrated);
      else this.credentials = entries;
      return;
    }
    this.locked = true;
    console.warn("[Vault] The saved vault could not be unlocked. It was left unchanged.");
  }

  _commit(next) {
    if (this.locked) throw new Error("Saved logins are locked because the vault could not be read.");
    writeFileAtomic(this.file, encrypt(JSON.stringify(next), this.secret));
    this.credentials = next;
  }

  upsert({ id, origin, label, fields }) {
    const normalized = normalizeOrigin(origin);
    if (!normalized) throw new Error("Enter a valid HTTPS site address.");
    const clean = Object.fromEntries(CREDENTIAL_FIELDS.filter((k) => fields[k]).map((k) => [k, fields[k]]));
    if (!clean.username && !clean.password) throw new Error("Enter a username or password.");
    const existing = id
      ? this.credentials.find((c) => c.id === id)
      : this.credentials.find((c) => c.origin === normalized && c.fields.username === clean.username);
    if (id && !existing) throw new Error("That saved login no longer exists.");
    const entry = {
      id: existing?.id || crypto.randomUUID(),
      origin: normalized,
      label: label || normalized,
      fields: { ...(existing?.origin === normalized ? existing.fields : {}), ...clean },
      createdAt: existing?.createdAt || new Date().toISOString(),
      version: (existing?.version || 0) + 1,
    };
    this._commit(existing ? this.credentials.map((c) => (c === existing ? entry : c)) : [...this.credentials, entry]);
    return entry.id;
  }

  getForOrigin(url) {
    const origin = normalizeOrigin(url);
    return origin ? this.credentials.filter((c) => c.origin === origin) : [];
  }

  getById(id) {
    return this.credentials.find((c) => c.id === id) || null;
  }

  list() {
    return this.credentials.map((c) => ({
      id: c.id,
      origin: c.origin,
      label: c.label,
      username: c.fields.username || "",
      fields: Object.keys(c.fields),
      createdAt: c.createdAt,
    }));
  }

  delete(id) {
    this._commit(this.credentials.filter((c) => c.id !== id));
  }

  reset() {
    if (!this.locked) return;
    quarantine(this.file);
    this.locked = false;
    this.credentials = [];
  }
}
