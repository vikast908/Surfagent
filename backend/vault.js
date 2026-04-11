import crypto from "crypto";
import fs from "fs";
import path from "path";
import { fileURLToPath } from "url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const VAULT_FILE = path.join(__dirname, "vault.enc");
const ALGORITHM = "aes-256-gcm";

// Derive encryption key from secret
function getKey(secret) {
  return crypto.scryptSync(secret, "surfagent-vault-salt", 32);
}

function encrypt(text, secret) {
  const key = getKey(secret);
  const iv = crypto.randomBytes(16);
  const cipher = crypto.createCipheriv(ALGORITHM, key, iv);
  let encrypted = cipher.update(text, "utf8", "hex");
  encrypted += cipher.final("hex");
  const tag = cipher.getAuthTag().toString("hex");
  return `${iv.toString("hex")}:${tag}:${encrypted}`;
}

function decrypt(data, secret) {
  const key = getKey(secret);
  const [ivHex, tagHex, encrypted] = data.split(":");
  const iv = Buffer.from(ivHex, "hex");
  const tag = Buffer.from(tagHex, "hex");
  const decipher = crypto.createDecipheriv(ALGORITHM, key, iv);
  decipher.setAuthTag(tag);
  let decrypted = decipher.update(encrypted, "hex", "utf8");
  decrypted += decipher.final("utf8");
  return decrypted;
}

export class CredentialVault {
  constructor(secret) {
    this.secret = secret || "surfagent-default-key-change-me";
    this.credentials = [];
    this._load();
  }

  _load() {
    try {
      if (fs.existsSync(VAULT_FILE)) {
        const raw = fs.readFileSync(VAULT_FILE, "utf-8");
        const decrypted = decrypt(raw, this.secret);
        this.credentials = JSON.parse(decrypted);
      }
    } catch {
      console.warn("[Vault] Could not load vault — starting fresh");
      this.credentials = [];
    }
  }

  _save() {
    try {
      const json = JSON.stringify(this.credentials);
      const encrypted = encrypt(json, this.secret);
      fs.writeFileSync(VAULT_FILE, encrypted);
    } catch (err) {
      console.error("[Vault] Failed to save:", err.message);
    }
  }

  // Save credentials for a domain
  save(domain, label, fields) {
    // Remove existing entry for this domain+label
    this.credentials = this.credentials.filter(
      (c) => !(c.domain === domain && c.label === label)
    );
    this.credentials.push({
      id: crypto.randomUUID(),
      domain,
      label,
      fields, // { username: "...", password: "..." }
      createdAt: new Date().toISOString(),
    });
    this._save();
  }

  // Get credentials for a domain
  getForDomain(url) {
    try {
      const hostname = new URL(url).hostname.replace("www.", "");
      return this.credentials.filter((c) =>
        hostname.includes(c.domain) || c.domain.includes(hostname)
      );
    } catch {
      return [];
    }
  }

  // List all saved credentials (without passwords)
  list() {
    return this.credentials.map((c) => ({
      id: c.id,
      domain: c.domain,
      label: c.label,
      fields: Object.keys(c.fields),
      createdAt: c.createdAt,
    }));
  }

  // Get full credential by ID (with passwords — for auto-fill)
  getById(id) {
    return this.credentials.find((c) => c.id === id) || null;
  }

  // Delete a credential
  delete(id) {
    this.credentials = this.credentials.filter((c) => c.id !== id);
    this._save();
  }
}
