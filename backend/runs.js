import { randomUUID } from "node:crypto";

const MAX_EVENTS = 300;
const MAX_STEPS = 60;

export class CommandRejected extends Error {}

// Owns the single active run. Every callback is tied to the run that created it,
// so a stopped run can never change the state of the one that replaced it.
export class RunController {
  constructor({ browser, vault, logger, runs, createAgent, emit }) {
    Object.assign(this, { browser, vault, logger, runs, createAgent, emit });
    this.epoch = randomUUID();
    this.seq = 0;
    this.run = null;
    this.starting = false;
    this.browserState = "ready";
  }

  get active() {
    return Boolean(this.run && !this.run.settled);
  }

  snapshot() {
    const run = this.run;
    return {
      epoch: this.epoch,
      seq: this.seq,
      browser: { state: this.browserState, generation: this.browser.generation },
      run: run && { id: run.id, goal: run.instruction, status: run.status },
      pending: run?.pending ?? null,
      events: run?.events ?? [],
    };
  }

  // ─── Task lifecycle ────────────────────────────────────────────────

  async start({ instruction, replace = false }) {
    if (this.starting) throw new CommandRejected("Another task is already starting.");
    if (this.active && !replace) throw new CommandRejected("A task is already running. Stop it or replace it first.");
    if (this.browserState === "restarting") throw new CommandRejected("The browser is restarting. Try again in a moment.");
    this.starting = true;
    try {
      if (this.active) await this.stop();
      this._begin(instruction);
    } finally {
      this.starting = false;
    }
    return { runId: this.run.id };
  }

  _begin(instruction) {
    const run = {
      id: randomUUID(),
      instruction,
      startedAt: new Date().toISOString(),
      agent: this.createAgent(),
      status: "running",
      settled: false,
      pending: null,
      events: [],
      steps: [],
      filledSteps: new Set(),
      credentialId: null,
    };
    this.run = run;
    this.logger.startSession(instruction);
    this._event(run, "task", { content: instruction });
    this._setStatus(run, "running");
    run.finished = this._execute(run);
  }

  async _execute(run) {
    let outcome = "failed";
    let summary = null;
    try {
      ({ outcome, summary } = await run.agent.run(run.instruction, this.browser, this._ui(run)));
    } catch (err) {
      console.error("[Runs] Task failed:", err);
      this._event(run, "error", { message: `The task stopped because of an error: ${err.message}` });
    }
    run.pending = null;
    run.settled = true;
    this.logger.endSession(outcome, `Task ${outcome}`);
    try {
      const items = this.runs.update((items) => [...items, {
        id: run.id,
        instruction: this.browser.redact(run.instruction),
        startedAt: run.startedAt,
        endedAt: new Date().toISOString(),
        outcome,
        steps: run.steps,
        summary,
      }]);
      this.emit("run_history", { status: "ready", runs: items });
    } catch (err) {
      this._event(run, "error", { message: `This run couldn't be saved to History: ${err.message}` });
    }
    this._setStatus(run, outcome);
  }

  // Resolves once the run has let go of the browser.
  async stop() {
    const run = this.run;
    if (!run || run.settled) return;
    this._setStatus(run, "stopping");
    run.pending = null;
    run.agent.stop();
    await run.finished;
  }

  // ─── User control ──────────────────────────────────────────────────

  _requireActive(runId) {
    const run = this.run;
    if (!run || run.settled || (runId && runId !== run.id)) throw new CommandRejected("That task is no longer running.");
    if (run.status === "stopping") throw new CommandRejected("The task is already stopping.");
    return run;
  }

  _takePending(kind, runId, key, id) {
    const run = this._requireActive(runId);
    if (run.pending?.kind !== kind || run.pending[key] !== id) throw new CommandRejected("That request is no longer waiting for an answer.");
    return run;
  }

  pause(runId) {
    const run = this._requireActive(runId);
    if (run.status !== "running") throw new CommandRejected("The task isn't running.");
    run.agent.pause();
    this._setStatus(run, "paused");
  }

  resume(runId) {
    const run = this._requireActive(runId);
    if (run.pending) throw new CommandRejected("Answer the open request first.");
    this._continue(run);
  }

  _continue(run) {
    run.pending = null;
    this._setStatus(run, "running");
    run.agent.resume();
  }

  // The user gets the browser only after in-flight agent work has finished.
  async takeOver(runId) {
    if (!this.active) return;
    const run = this._requireActive(runId);
    const pending = run.pending;
    run.agent.pause();
    if (pending?.kind === "confirm") run.agent.provideDecision(pending.actionId, "takeover");
    run.pending = null;
    await this.browser.settled();
    if (this.run !== run || run.settled) return;
    run.agent.pause();
    this.logger.logTakeover("User took control");
    this._setStatus(run, "takeover");
  }

  handBack(runId) {
    if (!this.active) return;
    const run = this._requireActive(runId);
    if (run.status !== "takeover") throw new CommandRejected("The agent already has control.");
    this.logger.logHandback();
    this._event(run, "message", { content: "You handed control back. Continuing…" });
    this._continue(run);
  }

  async manual(input) {
    if (this.active && this.run.status !== "takeover") throw new CommandRejected("Take control before using the browser.");
    if (this.browserState === "restarting") throw new CommandRejected("The browser is restarting.");
    this.logger.logBrowserAction(input.action);
    await this.browser.manual(input);
  }

  decide({ runId, actionId, decision }) {
    const run = this._takePending("confirm", runId, "actionId", actionId);
    run.pending = null;
    if (!run.agent.provideDecision(actionId, decision)) throw new CommandRejected("That request is no longer waiting for an answer.");
    this._event(run, "decision", { actionId, decision });
    if (decision !== "takeover") this._setStatus(run, "running");
  }

  async restartBrowser({ clearSession = false } = {}) {
    if (this.browserState === "restarting") throw new CommandRejected("The browser is already restarting.");
    this._setBrowserState("restarting");
    try {
      await this.stop();
      await this.browser.restart({ clearSession });
      this._setBrowserState("ready");
    } catch (err) {
      this._setBrowserState("failed");
      throw new Error(`The browser couldn't restart: ${err.message}`);
    }
  }

  browserChanged(state) {
    if (state === "tab_crashed") {
      this.emit("browser_state", { state: this.browserState, generation: this.browser.generation, tabCrashed: true });
    } else if (this.browserState !== "restarting") this._setBrowserState(state === "crashed" ? "failed" : "ready");
  }

  _setBrowserState(state) {
    this.browserState = state;
    this.emit("browser_state", { state, generation: this.browser.generation });
  }

  // ─── Sign-in ───────────────────────────────────────────────────────

  async submitLogin({ runId, loginId, fields, save }) {
    const run = this._takePending("login", runId, "loginId", loginId);
    const { pending } = run;
    const values = Object.fromEntries(fields.map((field) => [field.id, field.value]));
    const missing = pending.fields.find((field) => field.required && !values[field.id]);
    if (missing) throw new CommandRejected(`"${missing.label}" is required.`);
    const byKind = Object.fromEntries(pending.fields.map((field) => [field.kind, values[field.id]]));
    await this._fill(run, loginId, values);
    if (save && (byKind.username || byKind.password)) {
      try {
        // On a two-step sign-in the password arrives after the username was saved.
        const target = byKind.username ? undefined : this.vault.getById(run.credentialId);
        run.credentialId = this.vault.upsert({
          id: target?.id,
          origin: pending.origin,
          fields: { ...target?.fields, ...(byKind.username && { username: byKind.username }), ...(byKind.password && { password: byKind.password }) },
        });
        this.emit("vault_list", this.vaultList());
        this._event(run, "message", { content: `Saved this login for ${pending.origin}.` });
      } catch (err) {
        this._event(run, "error", { message: `Signed in, but the login wasn't saved: ${err.message}` });
      }
    }
    this._continue(run);
  }

  async chooseCredential({ runId, loginId, credentialId }) {
    const run = this._takePending("login", runId, "loginId", loginId);
    const credential = this.vault.getForOrigin(run.pending.origin).find((c) => c.id === credentialId);
    if (!credential) throw new CommandRejected("That saved login doesn't belong to this site.");
    run.credentialId = credential.id;
    await this._fill(run, loginId, this._valuesFor(run.pending, credential));
    this._continue(run);
  }

  async _fill(run, loginId, values) {
    const { pending } = run;
    if (run.filling) throw new CommandRejected("The sign-in form is already being filled.");
    run.filling = true;
    try {
      await this.browser.fillLogin(loginId, values);
      this.logger.logCredentialFill(true);
      this._event(run, "message", { content: "Sign-in details filled in and submitted." });
    } catch (err) {
      const message = this.browser.redact(err.message).split("\n")[0];
      this.logger.logCredentialFill(false, message);
      if (this.run === run && !run.settled && run.pending === pending) {
        this._setPending(run, { ...pending, error: `The form couldn't be filled in: ${message}` });
      }
      throw new CommandRejected(`The form couldn't be filled in: ${message}`);
    } finally {
      run.filling = false;
    }
    this._requireActive(run.id);
    if (run.pending !== pending) throw new CommandRejected("That sign-in request is no longer open.");
  }

  _valuesFor(form, credential) {
    return Object.fromEntries(form.fields.map((field) => [field.id, credential.fields[field.kind]]).filter(([, value]) => value));
  }

  _onLogin(run, form) {
    this.logger.logLoginDetected(form.fields.map((field) => field.kind), form.url);
    const kinds = form.fields.map((field) => field.kind).join();
    const matches = this.vault.getForOrigin(form.origin)
      .filter((c) => form.fields.every((field) => !field.required || c.fields[field.kind]));
    const chosen = matches.find((c) => c.id === run.credentialId) || (matches.length === 1 ? matches[0] : null);
    const step = `${form.origin} ${kinds}`;
    const retry = run.filledSteps.has(step);
    this._setPending(run, {
      kind: "login",
      loginId: form.id,
      origin: form.origin,
      fields: form.fields,
      choices: matches.map((c) => ({ id: c.id, label: c.label, username: c.fields.username || "" })),
      ...(retry && { error: "The site is still asking you to sign in. Check the details and try again." }),
    });
    if (!chosen || retry) return;
    run.filledSteps.add(step);
    run.credentialId = chosen.id;
    this._event(run, "message", { content: `Using your saved login for ${form.origin}.` });
    this.chooseCredential({ runId: run.id, loginId: form.id, credentialId: chosen.id }).catch(() => {});
  }

  vaultList() {
    return { status: this.vault.locked ? "failed" : "ready", credentials: this.vault.list() };
  }

  // ─── Events ────────────────────────────────────────────────────────

  _ui(run) {
    const event = (type) => (data) => this._event(run, type, data);
    return {
      logger: this.logger,
      message: (content) => this._event(run, "message", { content }),
      error: (message) => this._event(run, "error", { message }),
      plan: (content) => this._event(run, "plan", { content }),
      thinking: (content) => this._event(run, "thinking", { content }),
      stage: (stage) => this._event(run, "stage", { stage }),
      confidence: event("confidence"),
      memory: event("memory"),
      correction: event("correction"),
      partial: event("partial"),
      summary: event("summary"),
      action: (action) => {
        if (this.run !== run || run.settled) return;
        if (action.status === "running") {
          this.logger.logAction(action.action, action.detail);
        } else {
          this.logger.logActionResult(action.action, action.status, action.detail);
          run.steps = [...run.steps, { ...action, detail: String(action.detail).slice(0, 160) }].slice(-MAX_STEPS);
        }
        this._event(run, "action", action);
      },
      confirm: (request) => this._setPending(run, { kind: "confirm", ...request }),
      login: (form) => this._onLogin(run, form),
      takeover: (reason) => {
        if (this.run !== run || run.settled) return;
        run.pending = null;
        this.logger.logTakeover(reason);
        this._event(run, "takeover", { reason });
        this._setStatus(run, "takeover");
      },
    };
  }

  _setPending(run, pending) {
    if (this.run !== run || run.settled || run.status === "stopping") return;
    run.pending = { ...pending, runId: run.id };
    this._setStatus(run, "waiting");
  }

  _setStatus(run, status) {
    if (this.run !== run || (run.status === "stopping" && !run.settled && status !== "stopping")) return;
    run.status = status;
    this.emit("run_status", { runId: run.id, goal: run.instruction, status, pending: run.pending });
  }

  _event(run, kind, data) {
    if (this.run !== run) return;
    const event = { runId: run.id, seq: ++this.seq, kind, at: Date.now(), ...data };
    run.events = [...run.events, event].slice(-MAX_EVENTS);
    this.emit("run_event", event);
  }
}
