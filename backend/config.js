import path from "path";
import os from "os";

const DATA_DIR = process.env.SURFAGENT_DATA_DIR || path.join(os.homedir(), ".surfagent");

export const LOGS_DIR = path.join(DATA_DIR, "logs");
export const VAULT_FILE = path.join(DATA_DIR, "vault.enc");
export const CHROMIUM_SESSION_FILE = path.join(DATA_DIR, "browser_session.json");
export const BLOOD_SESSION_FILE = path.join(DATA_DIR, "blood_session.json");
export const MACROS_FILE = path.join(DATA_DIR, "macros.json");
export const RUNS_FILE = path.join(DATA_DIR, "runs.json");
export const INSTALL_FILE = path.join(DATA_DIR, "install.json");
export const BLOOD_DIR = path.join(DATA_DIR, "blood-browser");
export const BLOOD_FILE = path.join(BLOOD_DIR, "blood-browser");
export const BLOOD_DISTRO = "surfagent-browser";

const ENGINES = ["chromium", "blood"];

export function resolveEngine(env = process.env) {
  const engine = (env.BROWSER_ENGINE || "chromium").toLowerCase();
  if (!ENGINES.includes(engine)) throw new Error(`Unknown BROWSER_ENGINE "${engine}". Use one of: ${ENGINES.join(", ")}.`);
  return engine;
}

const PROVIDERS = {
  anthropic: { keyName: "ANTHROPIC_API_KEY", model: undefined, vision: true },
  openai: { keyName: "OPENAI_API_KEY", model: "gpt-4o", vision: true },
  deepseek: {
    keyName: "DEEPSEEK_API_KEY",
    baseURL: "https://api.deepseek.com",
    model: "deepseek-chat",
    vision: false,
  },
  openrouter: {
    keyName: "OPENROUTER_API_KEY",
    baseURL: "https://openrouter.ai/api/v1",
    model: "~anthropic/claude-sonnet-latest", // an alias, so it doesn't stop working when a model is retired
    vision: true,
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
  const model = env.LLM_MODEL || preset.model;
  if (provider === "openrouter" && !model.includes("/")) {
    throw new Error(`LLM_MODEL is "${model}", but OpenRouter names look like "anthropic/claude-sonnet-5.6". Change it, or remove it to use ${preset.model}.`);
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
  return { provider, apiKey, baseURL, model, vision };
}

export function resolvePort(env = process.env) {
  const port = Number(env.PORT || 8080);
  if (!Number.isInteger(port) || port < 0 || port > 65535) throw new Error(`Invalid PORT "${env.PORT}".`);
  return port;
}
