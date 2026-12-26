import path from "path";
import os from "os";

export const DATA_DIR = process.env.SURFAGENT_DATA_DIR || path.join(os.homedir(), ".surfagent");

export const LOGS_DIR = path.join(DATA_DIR, "logs");
export const VAULT_FILE = path.join(DATA_DIR, "vault.enc");
export const SESSION_FILE = path.join(DATA_DIR, "browser_session.json");
export const MACROS_FILE = path.join(DATA_DIR, "macros.json");
export const RUNS_FILE = path.join(DATA_DIR, "runs.json");
export const INSTALL_FILE = path.join(DATA_DIR, "install.json");

const PROVIDERS = {
  anthropic: { keyName: "ANTHROPIC_API_KEY", model: undefined, vision: true },
  openai: { keyName: "OPENAI_API_KEY", model: "gpt-4o", vision: true },
  deepseek: {
    keyName: "DEEPSEEK_API_KEY",
    baseURL: "https://api.deepseek.com",
    model: "deepseek-chat",
    vision: false,
  },
};

export function resolveProvider(env = process.env) {
  const provider = (env.LLM_PROVIDER || "anthropic").toLowerCase();
  const preset = PROVIDERS[provider];
  if (!preset) {
    throw new Error(`Unknown LLM_PROVIDER "${provider}". Use one of: ${Object.keys(PROVIDERS).join(", ")}.`);
  }
  const apiKey = env[preset.keyName];
  if (!apiKey || apiKey.startsWith("your-")) {
    throw new Error(`LLM_PROVIDER is "${provider}", so ${preset.keyName} must be set in backend/.env.`);
  }
  let baseURL = preset.baseURL;
  if (provider !== "anthropic" && env.LLM_BASE_URL) {
    const host = new URL(env.LLM_BASE_URL).hostname;
    const owner = Object.keys(PROVIDERS).find((name) => host === `api.${name}.com`);
    if (owner && owner !== provider) {
      throw new Error(`LLM_BASE_URL points at ${owner}, but LLM_PROVIDER is "${provider}".`);
    }
    baseURL = env.LLM_BASE_URL;
  }
  const vision = env.LLM_VISION ? env.LLM_VISION.toLowerCase() !== "off" : preset.vision;
  return { provider, apiKey, baseURL, model: env.LLM_MODEL || preset.model, vision };
}

export function resolvePort(env = process.env) {
  const port = Number(env.PORT || 8080);
  if (!Number.isInteger(port) || port < 0 || port > 65535) throw new Error(`Invalid PORT "${env.PORT}".`);
  return port;
}
