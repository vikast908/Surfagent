import crypto from "crypto";
import fs from "fs";
import path from "path";

export function writeFileAtomic(file, contents) {
  fs.mkdirSync(path.dirname(file), { recursive: true, mode: 0o700 });
  const temp = `${file}.${crypto.randomUUID()}.tmp`;
  try {
    fs.writeFileSync(temp, contents, { mode: 0o600, flush: true });
    fs.renameSync(temp, file);
  } catch (err) {
    fs.rmSync(temp, { force: true });
    throw err;
  }
}

// Moves an unreadable file aside so its contents stay recoverable.
export function quarantine(file) {
  const target = `${file}.unreadable-${Date.now()}`;
  fs.renameSync(file, target);
  return target;
}

export class ListStore {
  constructor(file, isValid, limit = Infinity) {
    Object.assign(this, { file, isValid, limit });
  }

  read() {
    let raw;
    try {
      raw = fs.readFileSync(this.file, "utf-8");
    } catch (err) {
      if (err.code === "ENOENT") return { status: "ready", items: [] };
      return { status: "failed", items: [], error: err.message };
    }
    try {
      const items = JSON.parse(raw);
      if (!Array.isArray(items) || !items.every(this.isValid)) throw new Error("unexpected format");
      return { status: "ready", items };
    } catch (err) {
      return { status: "failed", items: [], error: `${path.basename(this.file)} could not be read: ${err.message}` };
    }
  }

  update(change) {
    const current = this.read();
    if (current.status !== "ready") throw new Error(current.error);
    const items = change(current.items).slice(-this.limit);
    writeFileAtomic(this.file, JSON.stringify(items, null, 2));
    return items;
  }

  reset() {
    if (this.read().status === "failed") quarantine(this.file);
  }
}
