import type { StorageArea, UniversalHostBridge } from "@opendesignai/contracts";
import { createShellSdk, type ShellSdk } from "@opendesignai/shell-sdk";
import { safeLocalStorage, safeSessionStorage } from "../utils/safeStorage";
import {
  artifactBrowserKey,
  conversationDraftKey,
  hiddenRendersKey,
  GAME_INSTRUCTIONS_KEY,
  GAME_SIDEBAR_KEY,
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
  reads: Map<string, Promise<string | null>>;
  writes: Map<string, Promise<boolean>>;
  client?: ShellSdk["storage"];
};

function createStorageArea(area: StorageArea, browserStorage: () => Storage | null) {
  let snapshot: StorageSnapshot | undefined;

  function readBrowser(key: string): StoredValue {
    try {
      return browserStorage()?.getItem(key);
    } catch {
      return undefined;
    }
  }

  function load(key: string): Promise<string | null> {
    const current = snapshot;
    if (!current) return Promise.resolve(readBrowser(key) ?? null);
    if (current.values.has(key)) return Promise.resolve(current.values.get(key) ?? null);
    const pending = current.reads.get(key);
    if (pending) return pending;
    const client = current.client;
    const result = client
      ? client.get({ key, area }).then((reply) => (reply.ok ? reply.data?.value : undefined))
      : Promise.resolve().then(() => readBrowser(key));
    const read = result.then((value) => {
      current.reads.delete(key);
      if (!current.values.has(key) && value !== undefined) current.values.set(key, value);
      return current.values.get(key) ?? null;
    });
    current.reads.set(key, read);
    return read;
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
    if (!current) return Promise.resolve(!draining && persist());
    current.values.set(key, value);
    const client = current.client;
    if (client) {
      const previous = current.writes.get(key) ?? Promise.resolve();
      const pending = previous.then(async () => {
        const result =
          value === null
            ? await client.remove({ key, area })
            : await client.set({ key, area, value });
        return result.ok;
      });
      current.writes.set(key, pending);
      void pending.then(() => {
        if (current.writes.get(key) === pending) current.writes.delete(key);
      });
      return pending;
    }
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
    mount(client?: ShellSdk["storage"]) {
      snapshot = {
        values: new Map(),
        pending: new Set(),
        reads: new Map(),
        writes: new Map(),
        client,
      };
    },
    unmount() {
      for (const flush of snapshot?.pending ?? []) flush();
      const writes = snapshot?.writes.values();
      snapshot = undefined;
      return writes;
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
    syncLegacyValue(key: string | null, value: string | null) {
      const current = snapshot;
      if (!current) return;
      const keys = key === null ? [...current.values.keys(), ...current.reads.keys()] : [key];
      for (const changedKey of keys) {
        if (
          !current.writes.has(changedKey) &&
          (current.values.has(changedKey) || current.reads.has(changedKey))
        ) {
          current.values.set(changedKey, value);
        }
      }
    },
  };
}

const local = createStorageArea("local", safeLocalStorage);
const session = createStorageArea("session", safeSessionStorage);
type StorageAccess = Pick<
  ReturnType<typeof createStorageArea>,
  "getItem" | "setItem" | "removeItem" | "load"
>;
export const motionLocalStorage: StorageAccess = local;
export const motionSessionStorage: StorageAccess = session;

const routeStorageKeys = {
  editor: [
    "hf-studio-browser-export",
    "hf-studio-render-settings",
    "hf-thumbnails-index",
    MVP_DOCK_PREFERENCES_KEY,
    "openmotion.export-upsell.dismissed",
  ],
  game: [GAME_SIDEBAR_KEY, GAME_INSTRUCTIONS_KEY],
} as const satisfies Record<
  string,
  readonly (typeof MOTION_STORAGE_MIGRATION_KEYS.local.static)[number][]
>;
type StorageRoute = keyof typeof routeStorageKeys;
const routeKeys = new Set<string>(Object.values(routeStorageKeys).flat());

type MountingStorage = {
  bridge: UniversalHostBridge | undefined;
  ready: Promise<void>;
  routeReady?: Record<StorageRoute, Promise<void>>;
  isCurrent: () => boolean;
  unmount: () => Promise<void>;
  stopWatching?: () => void;
};
type WatchStorage = (
  onChange: (area: StorageArea, key: string | null, value: string | null) => void,
) => () => void;
let mounted: MountingStorage | undefined;
let draining: Promise<void> | undefined;
const hydrationListeners = new Set<() => void>();

export function onMotionStorageHydrated(listener: () => void): void {
  hydrationListeners.add(listener);
}

export function usesShellStorage(): boolean {
  return mounted?.bridge !== undefined;
}

function syncStorage(event: StorageEvent) {
  local.sync(event);
  session.sync(event);
}

export function mountMotionStorage(
  bridge?: UniversalHostBridge,
  watch?: WatchStorage,
): Promise<void> {
  if (!bridge && mounted) return mounted.ready;
  return startMotionStorage(bridge, watch).ready;
}

export function startMotionStorage(
  bridge?: UniversalHostBridge,
  watch?: WatchStorage,
  deferRouteStorage = false,
) {
  void mounted?.unmount();
  let unmounting: Promise<void> | undefined;
  const current: MountingStorage = {
    bridge,
    ready: Promise.resolve(),
    isCurrent: () => mounted === current,
    unmount() {
      if (unmounting) return unmounting;
      mounted = undefined;
      current.stopWatching?.();
      const writes = [...(local.unmount() ?? []), ...(session.unmount() ?? [])];
      if (writes.length) {
        const pending = Promise.allSettled(writes).then(() => {
          if (draining === pending) draining = undefined;
        });
        draining = pending;
      }
      return (unmounting = draining ?? Promise.resolve());
    },
  };
  mounted = current;
  current.ready = draining ? draining.then(hydrate) : hydrate();
  return current;

  async function hydrate() {
    if (!current.isCurrent()) return;
    const client = bridge && createShellSdk(bridge, []).storage;
    local.mount(client);
    session.mount(client);
    if (watch) {
      current.stopWatching = watch((area, key, value) => {
        (area === "local" ? local : session).syncLegacyValue(key, value);
      });
    } else if (!bridge) {
      window.addEventListener("storage", syncStorage);
      current.stopWatching = () => window.removeEventListener("storage", syncStorage);
    }
    const primary = Promise.all([
      ...MOTION_STORAGE_MIGRATION_KEYS.local.static
        .filter((key) => !deferRouteStorage || !routeKeys.has(key))
        .map(local.load),
      ...MOTION_STORAGE_MIGRATION_KEYS.session.static.map(session.load),
    ]);
    if (deferRouteStorage) {
      const loadRouteStorage = async (route: StorageRoute) => {
        await Promise.all(routeStorageKeys[route].map((key) => local.load(key)));
      };
      const editor = loadRouteStorage("editor");
      const game = loadRouteStorage("game");
      current.routeReady = { editor, game };
      // fail-open: Each rejection is retained on the route promise for its own error handling.
      void Promise.all([editor, game]).catch(() => {});
    }
    await primary;
    if (current.isCurrent() && bridge) {
      for (const listener of hydrationListeners) listener();
    }
  }
}

export function unmountMotionStorage(bridge?: UniversalHostBridge): Promise<void> {
  if (mounted && (!bridge || mounted.bridge === bridge)) return mounted.unmount();
  return draining ?? Promise.resolve();
}

export function motionRouteStorageReady(route: StorageRoute) {
  return mounted?.routeReady?.[route];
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
  await Promise.all([
    ...reads,
    projectId || sessionId ? motionRouteStorageReady("editor") : undefined,
  ]);
}
