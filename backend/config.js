import path from "path";
import os from "os";

// Default data directory: ~/.surfagent
export const DATA_DIR = process.env.SURFAGENT_DATA_DIR || path.join(os.homedir(), ".surfagent");

export const LOGS_DIR = path.join(DATA_DIR, "logs");
export const VAULT_FILE = path.join(DATA_DIR, "vault.enc");
export const SESSION_FILE = path.join(DATA_DIR, "browser_session.json");
export const MACROS_FILE = path.join(DATA_DIR, "macros.json");
export const RUNS_FILE = path.join(DATA_DIR, "runs.json");

// Shared secret for vault (should be in env, but provide a fallback for npx)
export const VAULT_SECRET = process.env.VAULT_SECRET || "surfagent-default-key-change-me";
