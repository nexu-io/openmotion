import { safeLocalStorage, safeSessionStorage } from "../utils/safeStorage";
import {
  artifactBrowserKey,
  conversationDraftKey,
  hiddenRendersKey,
  MOTION_STORAGE_MIGRATION_KEYS,
  MVP_DOCK_PREFERENCES_KEY,
  projectPreferencesKey,
  sessionErrorKey,
  STUDIO_UI_PREFERENCES_KEY,
} from "./storageKeys";

type StoredValue = string | null | undefined;
type StorageSnapshot = {
  values: Map<string, StoredValue>;
  pending: Set<() => void>;
};

function createStorageArea(browserStorage: () => Storage | null) {
  let snapshot: StorageSnapshot | undefined;

  function readBrowser(key: string): StoredValue {
    try {
      return browserStorage()?.getItem(key);
    } catch {
      return undefined;
    }
  }

  async function load(key: string): Promise<string | null> {
    const cache = snapshot?.values;
    await Promise.resolve();
    if (cache?.has(key)) return cache.get(key) ?? null;
    const value = readBrowser(key);
    cache?.set(key, value);
    return value ?? null;
  }

  function write(key: string, value: string | null): Promise<boolean> {
    const persist = () => {
      try {
        const storage = browserStorage();
        if (!storage) return false;
        if (value === null) storage.removeItem(key);
        else storage.setItem(key, value);
        return true;
      } catch {
        return false;
      }
    };
    // The embedded editor can run without Studio's mount entry point.
    const current = snapshot;
    if (!current) return Promise.resolve(persist());
    current.values.set(key, value);
    return new Promise((resolve) => {
      const flush = () => {
        current.pending.delete(flush);
        resolve(persist());
      };
      current.pending.add(flush);
      queueMicrotask(() => {
        if (snapshot === current) flush();
      });
    });
  }

  return {
    getItem(key: string, unavailable: string | null = null): string | null {
      const value = snapshot ? snapshot.values.get(key) : readBrowser(key);
      return value === undefined ? unavailable : value;
    },
    setItem: (key: string, value: string) => write(key, value),
    removeItem: (key: string) => write(key, null),
    load,
    mount(keys: readonly string[]) {
      snapshot = { values: new Map(), pending: new Set() };
      return Promise.all(keys.map(load));
    },
    unmount() {
      for (const flush of snapshot?.pending ?? []) flush();
      snapshot = undefined;
    },
    sync(event: StorageEvent) {
      const cache = snapshot?.values;
      if (!cache || event.storageArea !== browserStorage()) return;
      if (event.key === null) {
        for (const key of cache.keys()) cache.set(key, readBrowser(key));
      } else if (cache.has(event.key)) {
        cache.set(event.key, readBrowser(event.key));
      }
    },
  };
}

const local = createStorageArea(safeLocalStorage);
const session = createStorageArea(safeSessionStorage);
type StorageArea = Pick<
  ReturnType<typeof createStorageArea>,
  "getItem" | "setItem" | "removeItem" | "load"
>;
export const motionLocalStorage: StorageArea = local;
export const motionSessionStorage: StorageArea = session;

let mounting: Promise<void> | undefined;
function syncStorage(event: StorageEvent) {
  local.sync(event);
  session.sync(event);
}

export function mountMotionStorage(): Promise<void> {
  if (!mounting) {
    window.addEventListener("storage", syncStorage);
    mounting = Promise.all([
      local.mount(MOTION_STORAGE_MIGRATION_KEYS.local.static),
      session.mount(MOTION_STORAGE_MIGRATION_KEYS.session.static),
    ]).then(() => {});
  }
  return mounting;
}

export function unmountMotionStorage(): void {
  window.removeEventListener("storage", syncStorage);
  local.unmount();
  session.unmount();
  mounting = undefined;
}

export async function prehydrateMotionRoute(projectId?: string | null, sessionId?: string | null) {
  const reads: Promise<string | null>[] = [];
  if (projectId) {
    reads.push(
      local.load(hiddenRendersKey(projectId)),
      local.load(projectPreferencesKey(projectId, STUDIO_UI_PREFERENCES_KEY)),
      local.load(projectPreferencesKey(projectId, MVP_DOCK_PREFERENCES_KEY)),
    );
  }
  if (sessionId) {
    reads.push(
      local.load(artifactBrowserKey(sessionId)),
      local.load(conversationDraftKey(sessionId)),
      session.load(sessionErrorKey(sessionId)),
    );
  }
  await Promise.all(reads);
}
