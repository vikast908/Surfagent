import path from "path";
import { LOGS_DIR } from "./config.js";
import { writeFileAtomic } from "./store.js";

const withoutQuery = (url) => String(url || "").split(/[?#]/)[0];

export class Logger {
  constructor({ dir = LOGS_DIR, redact = (text) => text } = {}) {
    this.dir = dir;
    this.redact = redact;
    this.sessionId = null;
    this.sessionFile = null;
    this.entries = [];
    this.taskInstruction = "";
    this.startTime = null;
  }

  // Start a new session log for each task
  startSession(taskInstruction) {
    const now = new Date();
    this.sessionId = `${now.toISOString().replace(/[:.]/g, "-").slice(0, 19)}_${Math.random().toString(36).slice(2, 6)}`;
    this.sessionFile = path.join(this.dir, `${this.sessionId}.json`);
    this.entries = [];
    this.taskInstruction = taskInstruction;
    this.startTime = now;

    this._log("session_start", { task: taskInstruction });
    this._save();
  }

  // Log an action (before execution)
  logAction(action, detail) {
    this._log("action", { action, detail });
  }

  // Log action result
  logActionResult(action, status, result) {
    this._log("action_result", { action, status, result });
    this._save();
  }

  // Log action failure with full error
  logActionError(action, error, pageUrl) {
    this._log("action_error", { action, error, pageUrl: withoutQuery(pageUrl) });
    this._save();
  }

  // Log what the LLM returned
  // Planned text is left out: it can contain values the user asked to have typed.
  logLLMResponse({ plan, confidence, actions }) {
    this._log("llm_response", { plan, confidence, actions: actions.map((action) => action?.type) });
  }

  // Log LLM error
  logLLMError(error) {
    this._log("llm_error", { error: error?.message || String(error) });
    this._save();
  }

  // Log page state snapshot
  logPageState(url, title, pageType, elementCount) {
    this._log("page_state", { url: withoutQuery(url), title, pageType, elementCount });
  }

  // Log login detection
  logLoginDetected(fields, url) {
    this._log("login_detected", { fields, url: withoutQuery(url) });
    this._save();
  }

  // Log credential fill attempt
  logCredentialFill(success, error) {
    this._log("credential_fill", { success, error: error || null });
    this._save();
  }

  // Log manual takeover
  logTakeover(reason) {
    this._log("takeover", { reason });
    this._save();
  }

  // Log handback
  logHandback() {
    this._log("handback", {});
    this._save();
  }

  // Manual input is recorded by kind only, because it can be a password.
  logBrowserAction(action) {
    this._log("browser_manual_action", { action });
  }

  // Log meta-reasoning events
  logMeta(event, detail) {
    this._log("meta", { event, detail });
  }

  // End session with summary
  endSession(status, summary) {
    const duration = this.startTime ? (Date.now() - this.startTime.getTime()) / 1000 : 0;
    const actionCount = this.entries.filter((e) => e.type === "action").length;
    const errorCount = this.entries.filter((e) => e.type === "action_error" || e.type === "llm_error").length;

    this._log("session_end", {
      status,
      summary,
      duration: `${duration.toFixed(1)}s`,
      totalActions: actionCount,
      totalErrors: errorCount,
    });
    clearTimeout(this._saveTimer);
    this._write();
    this._writeSummary(status, summary, duration, actionCount, errorCount);
  }

  // ── Internal ──────────────────────────────────────────────────────

  _log(type, data) {
    this.entries.push(this._clean({ timestamp: new Date().toISOString(), type, ...data }));
  }

  _clean(value) {
    if (typeof value === "string") return this.redact(value);
    if (Array.isArray(value)) return value.map((item) => this._clean(item));
    if (value && typeof value === "object") {
      return Object.fromEntries(Object.entries(value).map(([key, item]) => [key, this._clean(item)]));
    }
    return value;
  }

  _save() {
    clearTimeout(this._saveTimer);
    this._saveTimer = setTimeout(() => this._write(), 500);
  }

  _write() {
    if (!this.sessionFile) return;
    try {
      writeFileAtomic(this.sessionFile, JSON.stringify({
        sessionId: this.sessionId,
        task: this.taskInstruction,
        startTime: this.startTime?.toISOString(),
        entries: this.entries,
      }, null, 2));
    } catch (err) {
      console.error("[Logger] Failed to write log:", err.message);
    }
  }

  _writeSummary(status, summary, duration, actionCount, errorCount) {
    if (!this.sessionFile) return;
    const summaryFile = this.sessionFile.replace(".json", ".summary.txt");
    const errors = this.entries.filter((e) => e.type === "action_error");
    const failedActions = errors.map((e) => `  - ${e.action}: ${e.error} (${e.pageUrl || "unknown URL"})`).join("\n");

    const text = `=== SurfAgent Session Summary ===
Session: ${this.sessionId}
Task: ${this.taskInstruction}
Status: ${status}
Duration: ${duration.toFixed(1)}s
Actions: ${actionCount}
Errors: ${errorCount}

Summary: ${summary || "N/A"}

${errors.length > 0 ? `Failed Actions:\n${failedActions}` : "No errors."}

Steps:
${this.entries
  .filter((e) => e.type === "action" || e.type === "action_result" || e.type === "action_error")
  .map((e) => {
    if (e.type === "action") return `  → ${e.detail || e.action}`;
    if (e.type === "action_result") return `    ✓ ${e.result}`;
    if (e.type === "action_error") return `    ✗ ${e.error}`;
    return "";
  })
  .join("\n")}
`;
    try {
      writeFileAtomic(summaryFile, this.redact(text));
    } catch (err) {
      console.error("[Logger] Failed to write summary:", err.message);
    }
  }

}
