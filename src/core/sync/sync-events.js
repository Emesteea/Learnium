const listeners = new Set();

export function notifyLocalChange() {
  for (const listener of listeners) {
    try {
      listener();
    } catch {
      // Sync listeners must not break local saves.
    }
  }
}

export function subscribeLocalChange(listener) {
  if (typeof listener !== "function") {
    return () => {};
  }
  listeners.add(listener);
  return () => listeners.delete(listener);
}
