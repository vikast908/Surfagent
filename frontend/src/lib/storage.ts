// Browser storage can be blocked or full. Preferences are optional, so failures
// fall back to defaults instead of breaking the page.
export function readStored(key: string): string | null {
  try { return window.localStorage.getItem(key); } catch { return null; }
}

export function writeStored(key: string, value: string) {
  try { window.localStorage.setItem(key, value); } catch { /* keep the in-memory value */ }
}
