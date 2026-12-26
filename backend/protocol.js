export const MAX_TASK_LENGTH = 2000;
export const MAX_TEXT_LENGTH = 2000;

const text = (max, { min = 1 } = {}) => (v) => typeof v === "string" && v.trim().length >= min && v.length <= max;
const number = (min, max) => (v) => Number.isFinite(v) && v >= min && v <= max;
const oneOf = (...values) => (v) => values.includes(v);
const boolean = (v) => typeof v === "boolean";
const optional = (check) => (v) => v === undefined || check(v);
const id = text(100);
const object = (shape) => (v) =>
  v !== null && typeof v === "object" && !Array.isArray(v) && shapeError(v, shape) === null;
const list = (check, max) => (v) => Array.isArray(v) && v.length <= max && v.every(check);

function shapeError(value, shape) {
  for (const [key, check] of Object.entries(shape)) if (!check(value[key])) return key;
  for (const key of Object.keys(value)) if (!(key in shape)) return key;
  return null;
}

const coordinate = number(0, 10000);
const browserActions = {
  navigate: { url: text(4000) },
  click: { x: coordinate, y: coordinate },
  scroll: { deltaY: number(-5000, 5000), x: optional(coordinate), y: optional(coordinate) },
  type: { text: text(MAX_TEXT_LENGTH, { min: 0 }) },
  press: { key: text(40) },
  switch_tab: { index: number(0, 200) },
};

const commands = {
  ping: {},
  snapshot: {},
  run_history: {},
  run_history_reset: {},
  macros_list: {},
  macros_reset: {},
  macro_save: { title: text(100), prompt: text(MAX_TASK_LENGTH) },
  macro_delete: { id },
  vault_list: {},
  vault_reset: {},
  vault_save: {
    id: optional(id),
    origin: text(300),
    fields: object({ username: optional(text(500)), password: optional(text(1000)) }),
  },
  vault_delete: { id },
  task: { instruction: text(MAX_TASK_LENGTH), replace: optional(boolean) },
  action_decision: { runId: id, actionId: id, decision: oneOf("approve", "skip", "takeover") },
  credentials: {
    runId: id,
    loginId: id,
    fields: list(object({ id, value: text(1000) }), 20),
    save: boolean,
  },
  credential_choice: { runId: id, loginId: id, credentialId: id },
  control: {
    action: oneOf("pause", "resume", "stop", "takeover", "handback", "restart_browser", "clear_session"),
    runId: optional(id),
  },
};

export class ProtocolError extends Error {
  constructor(message, requestId) {
    super(message);
    this.requestId = requestId;
  }
}

export function parseCommand(raw) {
  let message;
  try {
    message = JSON.parse(raw.toString());
  } catch {
    throw new ProtocolError("The message was not valid JSON.");
  }
  if (message === null || typeof message !== "object" || Array.isArray(message)) {
    throw new ProtocolError("The message must be an object.");
  }
  const { type, requestId, ...payload } = message;
  const known = typeof requestId === "string" && requestId.length <= 100 ? requestId : undefined;
  let shape = Object.hasOwn(commands, type) ? commands[type] : null;
  if (type === "browser_action" && Object.hasOwn(browserActions, payload.action)) {
    shape = { action: () => true, ...browserActions[payload.action] };
  }
  if (!shape) throw new ProtocolError("Unknown command.", known);
  const invalid = shapeError(payload, shape);
  if (type === "task" && invalid === "instruction" && typeof payload.instruction === "string" && payload.instruction.trim()) {
    throw new ProtocolError(`Tasks are limited to ${MAX_TASK_LENGTH} characters.`, known);
  }
  if (invalid) throw new ProtocolError(`"${invalid}" is missing or invalid.`, known);
  return { type, requestId: known, ...payload };
}

const paramText = text(5000);
const agentActions = {
  goto: { url: paramText },
  click: { text: optional(paramText), selector: optional(paramText) },
  type: { text: paramText },
  type_slowly: { text: paramText },
  press: { key: text(40) },
  extract_data: { data: (v) => v !== undefined && v !== null },
};

// Returns a reason when a planner action cannot be executed safely.
export function agentActionError(action, knownTypes) {
  if (!action || typeof action !== "object" || typeof action.type !== "string") return "malformed action";
  if (!knownTypes.has(action.type)) return `unknown action "${action.type}"`;
  const params = action.params ?? {};
  if (typeof params !== "object" || Array.isArray(params)) return "parameters must be an object";
  for (const [key, check] of Object.entries(agentActions[action.type] || {})) {
    if (!check(params[key])) return `missing or invalid ${key}`;
  }
  if (action.type === "click" && !params.text && !params.selector) return "missing text or selector";
  return null;
}
