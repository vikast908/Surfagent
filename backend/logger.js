import fs from "fs";
import path from "path";
import { fileURLToPath } from "url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const LOGS_DIR = path.join(__dirname, "logs");

// Ensure logs dir exists
if (!fs.existsSync(LOGS_DIR)) fs.mkdirSync(LOGS_DIR, { recursive: true });

export class Logger {
  constructor() {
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
    this.sessionFile = path.join(LOGS_DIR, `${this.sessionId}.json`);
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
    this._log("action_error", {
      action,
      error: error?.message || String(error),
      stack: error?.stack?.split("\n").slice(0, 5).join("\n"),
      pageUrl,
    });
    this._save();
  }

  // Log what the LLM returned
  logLLMResponse(actions) {
    this._log("llm_response", { actions });
  }

  // Log LLM error
  logLLMError(error) {
    this._log("llm_error", { error: error?.message || String(error) });
    this._save();
  }

  // Log page state snapshot
  logPageState(url, title, pageType, elementCount) {
    this._log("page_state", { url, title, pageType, elementCount });
  }

  // Log blocker detection
  logBlocker(blocker) {
    this._log("blocker_detected", blocker);
    this._save();
  }

  // Log login detection
  logLoginDetected(fields, url) {
    this._log("login_detected", { fields, url });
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

  // Log browser action from manual mode
  logBrowserAction(action, params) {
    this._log("browser_manual_action", { action, ...params });
  }

  // Log status change
  logStatus(status) {
    this._log("status_change", { status });
    this._save();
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
    // Force sync write on session end — must not be lost
    if (this._saveTimer) clearTimeout(this._saveTimer);
    this._saveSync();
    this._writeSummary(status, summary, duration, actionCount, errorCount);
  }

  // ── Internal ──────────────────────────────────────────────────────

  _log(type, data) {
    const entry = {
      timestamp: new Date().toISOString(),
      type,
      ...data,
    };
    this.entries.push(entry);
  }

  _save() {
    if (!this.sessionFile) return;
    // Debounced async write — don't block event loop
    if (this._saveTimer) clearTimeout(this._saveTimer);
    this._saveTimer = setTimeout(() => {
      this._writeAsync();
    }, 500);
  }

  async _writeAsync() {
    if (!this.sessionFile) return;
    try {
      const output = {
        sessionId: this.sessionId,
        task: this.taskInstruction,
        startTime: this.startTime?.toISOString(),
        entries: this.entries,
      };
      await fs.promises.writeFile(this.sessionFile, JSON.stringify(output, null, 2));
    } catch (err) {
      console.error("[Logger] Failed to write log:", err.message);
    }
  }

  // Force immediate write (for session end)
  _saveSync() {
    if (!this.sessionFile) return;
    try {
      const output = {
        sessionId: this.sessionId,
        task: this.taskInstruction,
        startTime: this.startTime?.toISOString(),
        entries: this.entries,
      };
      fs.writeFileSync(this.sessionFile, JSON.stringify(output, null, 2));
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
      fs.writeFileSync(summaryFile, text);
    } catch { /* ignore */ }
  }

  // Get recent session logs for debugging
  static getRecentSessions(count = 10) {
    try {
      const files = fs.readdirSync(LOGS_DIR)
        .filter((f) => f.endsWith(".json") && !f.includes(".summary"))
        .sort()
        .reverse()
        .slice(0, count);

      return files.map((f) => {
        const data = JSON.parse(fs.readFileSync(path.join(LOGS_DIR, f), "utf-8"));
        const endEntry = data.entries?.find((e) => e.type === "session_end");
        return {
          file: f,
          task: data.task,
          status: endEntry?.status || "in_progress",
          errors: data.entries?.filter((e) => e.type === "action_error").length || 0,
          duration: endEntry?.duration || "unknown",
        };
      });
    } catch {
      return [];
    }
  }

  // Get full session log by ID
  static getSession(sessionId) {
    try {
      const file = path.join(LOGS_DIR, `${sessionId}.json`);
      return JSON.parse(fs.readFileSync(file, "utf-8"));
    } catch {
      return null;
    }
  }
}
