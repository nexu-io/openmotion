export type MainViewRequest =
  | { kind: "studio"; projectId: string }
  | { kind: "templates" };

export type OpenProjectResult = "sidebar" | "inline" | "window" | "unavailable";

let pending: MainViewRequest | null = null;
const listeners = new Set<() => void>();

/**
 * Ask the mounted Dashboard to show Studio (or the template library) inline
 * in the main panel. Used when the host has no right-hand sidebar or DSH Go
 * is active. A pending request survives until Dashboard mounts, so switching
 * layout.selectPanel("openmotion") before React renders still works.
 */
export function requestMainView(request: MainViewRequest): void {
  pending = request;
  for (const listener of [...listeners]) {
    try { listener(); } catch { /* a bad listener must not break navigation */ }
  }
}

export function consumeMainView(): MainViewRequest | null {
  const next = pending;
  pending = null;
  return next;
}

export function subscribeMainView(listener: () => void): () => void {
  listeners.add(listener);
  return () => { listeners.delete(listener); };
}

export function hasMainViewListener(): boolean {
  return listeners.size > 0;
}

/** Test helper: drop pending navigation and listeners between mounts. */
export function resetMainView(): void {
  pending = null;
  listeners.clear();
}
