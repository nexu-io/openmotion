// @vitest-environment happy-dom
import { hostOk, isStorageKey, storageKey } from "@opendesignai/contracts";
import { createFakeHost } from "@opendesignai/contracts/testing";
import { afterEach, expect, it, vi } from "vitest";
import { multipartStorageKey, uploadCloudProjectFile } from "../hooks/cloudProjectUpload";
import { createLegacyHost } from "../legacy-host/bridge";
import { watchLegacyStorage } from "../legacy-host/storage";
import { usePlayerStore } from "../player/store/playerStore";
import { safeLocalStorage, safeSessionStorage } from "../utils/safeStorage";
import { readStudioUiPreferences, writeStudioUiPreferences } from "../utils/studioUiPreferences";
import {
  motionLocalStorage,
  motionSessionStorage,
  mountMotionStorage,
  prehydrateMotionRoute,
  unmountMotionStorage,
} from "./storage";
import {
  conversationDraftKey,
  HOME_DRAFT_STORAGE_KEY,
  MOTION_STORAGE_MIGRATION_KEYS,
  sessionErrorKey,
  STUDIO_UI_PREFERENCES_KEY,
} from "./storageKeys";

const projectId = "73ecaaa5-dbcf-4494-8eb1-02225a8c5294";
const sessionId = "208da6df-318f-4108-ae2b-362165fc40d9";
const paneKey = "motion-asset-filmstrip-width";
const draftKey = conversationDraftKey(sessionId);
const errorKey = sessionErrorKey(sessionId);
const prefKey = storageKey("motion", STUDIO_UI_PREFERENCES_KEY);

afterEach(async () => {
  await unmountMotionStorage();
  safeLocalStorage()?.clear();
  safeSessionStorage()?.clear();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

it("reads static keys in parallel and keeps values in the snapshot", async () => {
  const pending = Promise.withResolvers<ReturnType<typeof hostOk<{ value: string | null }>>>();
  const get = vi.fn((_params: Record<string, unknown>) => pending.promise);
  const host = createFakeHost({ product: "motion", handlers: { "storage@1": { get } } });
  const ready = mountMotionStorage(host.bridge);
  expect(get).toHaveBeenCalledTimes(
    MOTION_STORAGE_MIGRATION_KEYS.local.static.length +
      MOTION_STORAGE_MIGRATION_KEYS.session.static.length,
  );
  expect(get.mock.calls.every(([{ key }]) => isStorageKey(key))).toBe(true);
  expect(motionLocalStorage.getItem(paneKey)).toBeNull();
  pending.resolve(hostOk({ value: "320" }));
  await ready;
  expect(motionLocalStorage.getItem(paneKey)).toBe("320");
  expect(await motionLocalStorage.load(paneKey)).toBe("320");
  expect(get).toHaveBeenCalledTimes(
    MOTION_STORAGE_MIGRATION_KEYS.local.static.length +
      MOTION_STORAGE_MIGRATION_KEYS.session.static.length,
  );
});

it("restores static and route storage from the shell after remount", async () => {
  const host = createFakeHost({ product: "motion" });
  await mountMotionStorage(host.bridge);
  void motionLocalStorage.setItem(HOME_DRAFT_STORAGE_KEY, "A home draft");
  void motionLocalStorage.setItem(paneKey, "400");
  void motionLocalStorage.setItem(draftKey, "A session draft");
  void motionSessionStorage.setItem(errorKey, "A session error");
  await unmountMotionStorage(host.bridge);
  expect(safeLocalStorage()?.getItem(paneKey)).toBeNull();
  await mountMotionStorage(host.bridge);
  expect(motionLocalStorage.getItem(HOME_DRAFT_STORAGE_KEY)).toBe("A home draft");
  expect(motionLocalStorage.getItem(paneKey)).toBe("400");
  expect(motionLocalStorage.getItem(draftKey)).toBeNull();
  await prehydrateMotionRoute(projectId, sessionId);
  expect(motionLocalStorage.getItem(draftKey)).toBe("A session draft");
  expect(motionSessionStorage.getItem(errorKey)).toBe("A session error");
});

it("drains in-flight and queued writes before hydrating a replacement mount", async () => {
  for (const explicitUnmount of [false, true]) {
    const values = new Map<unknown, string>();
    const started = Promise.withResolvers<void>();
    const release = Promise.withResolvers<void>();
    const get = vi.fn(({ key }) => hostOk({ value: values.get(key) ?? null }));
    const previous = createFakeHost({
      product: "motion",
      handlers: {
        "storage@1": {
          set: async ({ key, value }) => {
            if (value === "first draft") {
              started.resolve();
              await release.promise;
            }
            values.set(key, String(value));
            return hostOk(null);
          },
        },
      },
    });
    const next = createFakeHost({
      product: "motion",
      handlers: {
        "storage@1": {
          get,
          set: async ({ key, value }) => {
            values.set(key, String(value));
            return hostOk(null);
          },
        },
      },
    });
    await mountMotionStorage(previous.bridge);
    const first = motionLocalStorage.setItem(HOME_DRAFT_STORAGE_KEY, "first draft");
    await started.promise;
    const queued = motionLocalStorage.setItem(HOME_DRAFT_STORAGE_KEY, "queued draft");
    const stopped = explicitUnmount ? unmountMotionStorage() : undefined;
    const ready = mountMotionStorage(next.bridge);
    try {
      expect.soft(get).not.toHaveBeenCalled();
      release.resolve();
      await ready;
      expect.soft(motionLocalStorage.getItem(HOME_DRAFT_STORAGE_KEY)).toBe("queued draft");
      await motionLocalStorage.setItem(HOME_DRAFT_STORAGE_KEY, "new draft");
    } finally {
      release.resolve();
      await Promise.all([first, queued, stopped, ready]);
      await unmountMotionStorage();
    }
    expect.soft(values.get(HOME_DRAFT_STORAGE_KEY)).toBe("new draft");
  }
});

it("copies allowlisted legacy values in the fake shell once and retains the source", async () => {
  const host = createFakeHost({
    product: "motion",
    legacyKeys: [
      { key: HOME_DRAFT_STORAGE_KEY, legacy: HOME_DRAFT_STORAGE_KEY },
      { key: "motion.conversation.draft.v1:*", legacy: "motion.conversation.draft.v1:*" },
    ],
  });
  const storage = host.state.storage.local;
  storage.set(HOME_DRAFT_STORAGE_KEY, "Old home draft");
  storage.set(draftKey, "Old session draft");
  storage.set(paneKey, "360");
  const read = vi.spyOn(storage, "get");

  await mountMotionStorage(host.bridge);
  expect(motionLocalStorage.getItem(HOME_DRAFT_STORAGE_KEY)).toBe("Old home draft");
  expect(motionLocalStorage.getItem(paneKey)).toBeNull();
  await Promise.all([motionLocalStorage.load(draftKey), prehydrateMotionRoute(null, sessionId)]);
  expect(motionLocalStorage.getItem(draftKey)).toBe("Old session draft");
  expect(storage.get(storageKey("motion", draftKey))).toBe("Old session draft");
  expect(read.mock.calls.filter(([key]) => key === draftKey)).toHaveLength(1);
  expect(storage.get(draftKey)).toBe("Old session draft");
  expect(storage.get(HOME_DRAFT_STORAGE_KEY)).toBe("Old home draft");
  read.mockClear();
  await unmountMotionStorage(host.bridge);
  await mountMotionStorage(host.bridge);
  await prehydrateMotionRoute(null, sessionId);
  expect(read.mock.calls.filter(([key]) => key === draftKey)).toHaveLength(0);
  expect(motionLocalStorage.getItem(draftKey)).toBe("Old session draft");
});

it("hydrates player preferences and drops legacy theme fields from shell storage writes", async () => {
  const host = createFakeHost({ product: "motion" });
  const prefs = { theme: "paper", embeddedTheme: "dark", audioMuted: true, playbackRate: 1.5 };
  host.state.storage.local.set(prefKey, JSON.stringify(prefs));
  await mountMotionStorage(host.bridge);
  expect(usePlayerStore.getState()).toMatchObject({ audioMuted: true, playbackRate: 1.5 });
  expect(readStudioUiPreferences()).toEqual({ audioMuted: true, playbackRate: 1.5 });
  const patch = { theme: "dark", embeddedTheme: "light", playbackRate: 1.25 };
  writeStudioUiPreferences(patch);
  await unmountMotionStorage(host.bridge);
  expect(JSON.parse(host.state.storage.local.get(prefKey)!)).toEqual({
    audioMuted: true,
    playbackRate: 1.25,
  });
  expect(safeLocalStorage()?.getItem("hf-studio-theme-preferences")).toBeNull();
});

it("resumes only missing upload parts from the hosted store", async () => {
  const host = createFakeHost({ product: "motion" });
  const file = new File(["video"], "镜头 01.mp4", { lastModified: 123456789 });
  const targetPath = `assets/${file.name}`;
  const key = multipartStorageKey(projectId, file);
  expect(isStorageKey(key)).toBe(true);
  await mountMotionStorage(host.bridge);
  await motionLocalStorage.setItem(
    key,
    JSON.stringify({
      uploadId: "saved-upload",
      targetPath,
      partSize: 3,
      totalParts: 2,
      expiresAt: new Date(Date.now() + 600_000).toISOString(),
    }),
  );
  await unmountMotionStorage(host.bridge);
  await mountMotionStorage(host.bridge);
  expect(motionLocalStorage.getItem(key)).toBeNull();
  const partUrl = "https://storage.example.test/part-2";
  const fetcher = vi.fn(async (url: string) => {
    if (url.endsWith("/saved-upload/parts")) {
      return Response.json({
        uploadId: "saved-upload",
        partSize: 3,
        totalParts: 2,
        uploadedParts: [{ partNumber: 1, etag: '"one"', size: 3 }],
        urls: [{ partNumber: 2, uploadUrl: partUrl, sizeBytes: 2 }],
      });
    }
    if (url === partUrl) return new Response(null, { headers: { ETag: '"two"' } });
    if (url.endsWith("/saved-upload/complete-multipart")) return Response.json({ completed: true });
    if (url.endsWith("/saved-upload/confirm")) {
      return Response.json({ state: "committed", result: { projectPath: targetPath } });
    }
    throw new Error(`Unexpected upload request: ${url}`);
  });
  vi.stubGlobal("fetch", fetcher);
  vi.stubGlobal("XMLHttpRequest", undefined);
  await expect(
    uploadCloudProjectFile({ projectId, file, targetPath, multipartThresholdBytes: 1 }),
  ).resolves.toMatchObject({ status: "imported", resumed: true, path: targetPath });
  expect(fetcher.mock.calls.map(([url]) => url)).toEqual([
    expect.stringContaining("/saved-upload/parts"),
    partUrl,
    expect.stringContaining("/saved-upload/complete-multipart"),
    expect.stringContaining("/saved-upload/confirm"),
  ]);
  await unmountMotionStorage(host.bridge);
  expect(host.state.storage.local.has(storageKey("motion", key))).toBe(false);
});

it("maps the standalone bridge to the original local and session keys", async () => {
  const local = safeLocalStorage()!;
  const session = safeSessionStorage()!;
  local.setItem(paneKey, "280");
  local.setItem(STUDIO_UI_PREFERENCES_KEY, JSON.stringify({ theme: "paper", audioMuted: true }));
  session.setItem(errorKey, "Old error");
  const subscribe = vi.spyOn(window, "addEventListener");
  const { context, dispose } = createLegacyHost();
  try {
    await mountMotionStorage(context.bridge, watchLegacyStorage);
    expect(motionLocalStorage.getItem(paneKey)).toBe("280");
    await prehydrateMotionRoute(null, sessionId);
    expect(motionSessionStorage.getItem(errorKey)).toBe("Old error");
    writeStudioUiPreferences({ playbackRate: 1.25 });
    expect(await motionLocalStorage.setItem(paneKey, "320")).toBe(true);
    expect(await motionSessionStorage.removeItem(errorKey)).toBe(true);
    expect(local.getItem(paneKey)).toBe("320");
    expect(local.getItem(storageKey("motion", paneKey))).toBeNull();
    expect(session.getItem(errorKey)).toBeNull();

    local.setItem(paneKey, "360");
    expect(subscribe).toHaveBeenCalledWith("storage", expect.any(Function));
    const event = new StorageEvent("storage", {
      storageArea: local,
      key: paneKey,
      newValue: "360",
    });
    for (const [type, listener] of subscribe.mock.calls) {
      if (type === "storage") (listener as (event: StorageEvent) => void)(event);
    }
    expect(motionLocalStorage.getItem(paneKey)).toBe("360");
  } finally {
    await unmountMotionStorage(context.bridge);
    dispose?.();
  }
  expect(JSON.parse(local.getItem(STUDIO_UI_PREFERENCES_KEY)!)).toEqual({
    audioMuted: true,
    playbackRate: 1.25,
  });
});
