// @vitest-environment happy-dom
import { createHash } from "node:crypto";
import { hostOk } from "@opendesignai/contracts";
import { createFakeHost } from "@opendesignai/contracts/testing";
import { afterEach, describe, expect, it, vi } from "vitest";
import { multipartStorageKey, uploadCloudProjectFile } from "../hooks/cloudProjectUpload";
import { guideDraftKey } from "../template-guide/actions";
import { safeLocalStorage, safeSessionStorage } from "../utils/safeStorage";
import { makeStudioDebugLogger } from "../utils/studioDebug";
import {
  migrateStudioThemePreferences,
  readStudioThemePreferences,
  STUDIO_THEME_PREFERENCES_KEY,
  writeStudioThemePreferences,
} from "../utils/studioThemePreferences";
import { readStudioUiPreferences, writeStudioUiPreferences } from "../utils/studioUiPreferences";
import {
  motionLocalStorage,
  motionRouteStorageReady,
  motionSessionStorage,
  mountMotionStorage,
  prehydrateMotionRoute,
  startMotionStorage,
  unmountMotionStorage,
} from "./storage";
import {
  artifactBrowserKey,
  conversationDraftKey,
  editDraftKey,
  GAME_SIDEBAR_KEY,
  hiddenRendersKey,
  HOME_DRAFT_STORAGE_KEY,
  MOTION_STORAGE_MIGRATION_KEYS,
  MVP_DOCK_PREFERENCES_KEY,
  projectPreferencesKey,
  sessionErrorKey,
  STUDIO_DEBUG_KEY,
  STUDIO_UI_PREFERENCES_KEY,
} from "./storageKeys";

const browserLocal = safeLocalStorage()!;
const browserSession = safeSessionStorage()!;

const keyRule = /^[A-Za-z0-9][A-Za-z0-9._:-]{0,127}$/;
const projectId = "73ecaaa5-dbcf-4494-8eb1-02225a8c5294";
const sessionId = "208da6df-318f-4108-ae2b-362165fc40d9";
const multipartFile = new File(["video"], "镜头 01.mp4", { lastModified: 123456789 });
const multipartKey = multipartStorageKey(projectId, multipartFile);
const guideKey = guideDraftKey("spring-promo");
const paneKey = "motion-asset-filmstrip-width";

afterEach(() => {
  unmountMotionStorage();
  browserLocal.clear();
  browserSession.clear();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

describe("Motion migration keys", () => {
  for (const [area, examples] of [
    [
      "local",
      [
        hiddenRendersKey(projectId),
        projectPreferencesKey(projectId, STUDIO_UI_PREFERENCES_KEY),
        projectPreferencesKey(projectId, MVP_DOCK_PREFERENCES_KEY),
        conversationDraftKey(sessionId),
        multipartKey,
        artifactBrowserKey(sessionId),
        guideKey,
        guideKey + ":create",
      ],
    ],
    ["session", [editDraftKey(-0.5, 2), sessionErrorKey(sessionId)]],
  ] as const) {
    const { static: keys, patterns } = MOTION_STORAGE_MIGRATION_KEYS[area];
    it.each([...keys, ...examples])(`${area} key %s meets the storage contract`, (key) => {
      expect(key).toMatch(keyRule);
    });
    it(`matches each ${area} dynamic family exactly once`, () => {
      expect(
        examples.map((key) => patterns.filter((pattern) => new RegExp(pattern).test(key))),
      ).toEqual(patterns.map((pattern) => [pattern]));
      expect(patterns.some((pattern) => new RegExp(pattern).test("unrelated.storage:key"))).toBe(
        false,
      );
    });
  }

  it("hashes the upload identity, including filenames with spaces and Unicode", () => {
    const identity = JSON.stringify([
      projectId,
      multipartFile.name,
      multipartFile.size,
      multipartFile.lastModified,
    ]);
    const hash = createHash("sha256").update(identity).digest("hex");
    expect(multipartKey).toBe(`om:multipart:v1:${hash}`);
    expect(multipartStorageKey("another-project", multipartFile)).not.toBe(multipartKey);
    const oldKey = `om:multipart:v1:${projectId}:${multipartFile.name}:${multipartFile.size}:${multipartFile.lastModified}`;
    expect(
      MOTION_STORAGE_MIGRATION_KEYS.local.patterns.some((pattern) =>
        new RegExp(pattern).test(oldKey),
      ),
    ).toBe(false);
  });
});

describe("Motion storage snapshot", () => {
  it("does not publish delayed route storage into a replacement mount", async () => {
    const previous = Promise.withResolvers<ReturnType<typeof hostOk<{ value: string | null }>>>();
    const first = createFakeHost({
      product: "motion",
      handlers: {
        "storage@1": {
          get: ({ key }) => (key === GAME_SIDEBAR_KEY ? previous.promise : hostOk({ value: null })),
        },
      },
    });
    const second = createFakeHost({
      product: "motion",
      handlers: {
        "storage@1": {
          get: ({ key }) => hostOk({ value: key === GAME_SIDEBAR_KEY ? "open" : null }),
        },
      },
    });
    const mounting = startMotionStorage(first.context().bridge, undefined, true);
    await mounting.ready;
    const oldGame = motionRouteStorageReady("game");
    expect(oldGame).toBeDefined();
    await mounting.unmount();
    await startMotionStorage(second.context().bridge, undefined, true).ready;
    await motionRouteStorageReady("game");
    previous.resolve(hostOk({ value: "collapsed" }));
    await oldGame;
    expect(motionLocalStorage.getItem(GAME_SIDEBAR_KEY)).toBe("open");
  });

  it("restores drafts and pane width after remounting", async () => {
    browserLocal.setItem(paneKey, "320");
    await mountMotionStorage();
    browserLocal.setItem(paneKey, "360");
    expect(motionLocalStorage.getItem(paneKey)).toBe("320");
    await mountMotionStorage();
    expect(motionLocalStorage.getItem(paneKey)).toBe("320");

    const draftWrite = motionLocalStorage.setItem(HOME_DRAFT_STORAGE_KEY, "A draft");
    const paneWrite = motionLocalStorage.setItem(paneKey, "400");
    expect(motionLocalStorage.getItem(HOME_DRAFT_STORAGE_KEY)).toBe("A draft");
    expect(browserLocal.getItem(HOME_DRAFT_STORAGE_KEY)).toBeNull();
    await Promise.all([draftWrite, paneWrite]);

    unmountMotionStorage();
    await mountMotionStorage();
    expect(motionLocalStorage.getItem(HOME_DRAFT_STORAGE_KEY)).toBe("A draft");
    expect(motionLocalStorage.getItem(paneKey)).toBe("400");
  });

  it("flushes pending writes before unmounted reads", async () => {
    const errorKey = sessionErrorKey(sessionId);
    browserSession.setItem(errorKey, "saved error");
    await mountMotionStorage();
    const draftWrite = motionLocalStorage.setItem(HOME_DRAFT_STORAGE_KEY, "pending draft");
    const errorRemoval = motionSessionStorage.removeItem(errorKey);

    unmountMotionStorage();

    expect(browserLocal.getItem(HOME_DRAFT_STORAGE_KEY)).toBe("pending draft");
    expect(motionLocalStorage.getItem(HOME_DRAFT_STORAGE_KEY)).toBe("pending draft");
    expect(browserSession.getItem(errorKey)).toBeNull();
    expect(motionSessionStorage.getItem(errorKey)).toBeNull();
    await expect(Promise.all([draftWrite, errorRemoval])).resolves.toEqual([true, true]);
  });

  it("preserves newer unmounted writes when earlier write callbacks run", async () => {
    await mountMotionStorage();
    const mountedWrite = motionLocalStorage.setItem(HOME_DRAFT_STORAGE_KEY, "mounted draft");
    unmountMotionStorage();
    const unmountedWrite = motionLocalStorage.setItem(HOME_DRAFT_STORAGE_KEY, "newer draft");

    expect(browserLocal.getItem(HOME_DRAFT_STORAGE_KEY)).toBe("newer draft");
    await Promise.resolve();
    expect(browserLocal.getItem(HOME_DRAFT_STORAGE_KEY)).toBe("newer draft");
    await expect(Promise.all([mountedWrite, unmountedWrite])).resolves.toEqual([true, true]);
  });

  it("resumes the remaining part of a hashed upload after remounting", async () => {
    await mountMotionStorage();
    const uploadId = "saved-upload";
    const targetPath = "assets/镜头 01.mp4";
    await motionLocalStorage.setItem(
      multipartKey,
      JSON.stringify({
        uploadId,
        targetPath,
        partSize: 3,
        totalParts: 2,
        expiresAt: new Date(Date.now() + 600_000).toISOString(),
      }),
    );
    unmountMotionStorage();
    await mountMotionStorage();
    expect(motionLocalStorage.getItem(multipartKey)).toBeNull();

    const uploadUrl = "https://storage.example.test/part-2";
    const base = `/assets/uploads/${uploadId}`;
    const fetchMock = vi.fn(async (url: string) => {
      if (url.endsWith(`${base}/parts`)) {
        return Response.json({
          uploadId,
          partSize: 3,
          totalParts: 2,
          uploadedParts: [{ partNumber: 1, etag: '"one"', size: 3 }],
          urls: [{ partNumber: 2, uploadUrl, sizeBytes: 2 }],
        });
      }
      if (url === uploadUrl) return new Response(null, { headers: { ETag: '"two"' } });
      if (url.endsWith(`${base}/complete-multipart`)) return Response.json({ completed: true });
      if (url.endsWith(`${base}/confirm`)) {
        return Response.json({ state: "committed", result: { projectPath: targetPath } });
      }
      throw new Error(`Unexpected upload request: ${url}`);
    });
    vi.stubGlobal("XMLHttpRequest", undefined);
    vi.stubGlobal("fetch", fetchMock);

    const result = await uploadCloudProjectFile({
      projectId,
      file: multipartFile,
      targetPath,
      multipartThresholdBytes: 1,
    });
    expect(result).toMatchObject({ status: "imported", resumed: true, path: targetPath });
    expect(fetchMock.mock.calls.map(([url]) => url)).toEqual([
      expect.stringContaining(`${base}/parts`),
      uploadUrl,
      expect.stringContaining(`${base}/complete-multipart`),
      expect.stringContaining(`${base}/confirm`),
    ]);
    expect(browserLocal.getItem(multipartKey)).toBeNull();
  });

  it("hydrates only the requested project and session and preserves writes during a read", async () => {
    const preferencesKey = projectPreferencesKey(projectId, STUDIO_UI_PREFERENCES_KEY);
    const browserKey = artifactBrowserKey(sessionId);
    const errorKey = sessionErrorKey(sessionId);
    browserLocal.setItem(preferencesKey, JSON.stringify({ audioMuted: true }));
    browserLocal.setItem(browserKey, "saved browser");
    browserLocal.setItem(artifactBrowserKey("other"), "other browser");
    browserSession.setItem(errorKey, "old error");
    await mountMotionStorage();
    expect(motionLocalStorage.getItem(browserKey)).toBeNull();
    const hydration = prehydrateMotionRoute(projectId, sessionId);
    const errorWrite = motionSessionStorage.setItem(errorKey, "new error");
    await Promise.all([hydration, errorWrite]);
    expect(readStudioUiPreferences(undefined, projectId)).toEqual({ audioMuted: true });
    expect(motionLocalStorage.getItem(browserKey)).toBe("saved browser");
    expect(motionLocalStorage.getItem(artifactBrowserKey("other"))).toBeNull();
    expect(motionSessionStorage.getItem(errorKey)).toBe("new error");
    const removal = motionSessionStorage.removeItem(errorKey);
    expect(motionSessionStorage.getItem(errorKey)).toBeNull();
    await removal;
    expect(browserSession.getItem(errorKey)).toBeNull();
  });

  it("refreshes loaded local values when another tab writes to Web Storage", async () => {
    const subscribe = vi.spyOn(window, "addEventListener");
    await mountMotionStorage();
    browserLocal.setItem(HOME_DRAFT_STORAGE_KEY, "Draft in another tab");
    const onStorage = subscribe.mock.calls.find(([type]) => type === "storage")?.[1] as
      | ((event: StorageEvent) => void)
      | undefined;
    onStorage?.(
      new StorageEvent("storage", {
        key: HOME_DRAFT_STORAGE_KEY,
        storageArea: browserLocal,
      }),
    );
    expect(motionLocalStorage.getItem(HOME_DRAFT_STORAGE_KEY)).toBe("Draft in another tab");
  });
});

it("enables only the channels listed in the static debug key", async () => {
  const log = vi.spyOn(console, "log").mockImplementation(() => {});
  browserLocal.setItem(STUDIO_DEBUG_KEY, "drag, resize");
  await mountMotionStorage();
  makeStudioDebugLogger("drag")("drag started");
  makeStudioDebugLogger("resize")("resize started");
  makeStudioDebugLogger("reload")("reload started");
  expect(log.mock.calls).toEqual([
    [expect.stringContaining("[hf-drag]")],
    [expect.stringContaining("[hf-resize]")],
  ]);
});

it("keeps legacy theme choices in shell storage and strips both fields from Motion writes", async () => {
  const scopedKey = projectPreferencesKey(projectId, STUDIO_UI_PREFERENCES_KEY);
  const legacy = { theme: "light", embeddedTheme: "system", audioMuted: true };
  browserLocal.setItem(STUDIO_UI_PREFERENCES_KEY, JSON.stringify(legacy));
  browserLocal.setItem(scopedKey, JSON.stringify(legacy));
  migrateStudioThemePreferences();
  await mountMotionStorage();
  await prehydrateMotionRoute(projectId);
  expect(readStudioUiPreferences()).toEqual({ audioMuted: true });
  expect(readStudioUiPreferences(undefined, projectId)).toEqual({ audioMuted: true });

  const patch = { theme: "dark", embeddedTheme: "light", playbackRate: 1.25 };
  writeStudioUiPreferences(patch);
  writeStudioUiPreferences(patch, undefined, projectId);
  writeStudioThemePreferences({ theme: "dark" });
  await Promise.resolve();
  const motion = { audioMuted: true, playbackRate: 1.25 };
  expect(JSON.parse(browserLocal.getItem(STUDIO_UI_PREFERENCES_KEY)!)).toEqual(motion);
  expect(JSON.parse(browserLocal.getItem(scopedKey)!)).toEqual(motion);
  expect(readStudioThemePreferences()).toEqual({ theme: "dark", embeddedTheme: "system" });
  expect(JSON.parse(browserLocal.getItem(STUDIO_THEME_PREFERENCES_KEY)!)).toEqual({
    theme: "dark",
    embeddedTheme: "system",
  });
});

it("preserves legacy themes when a global preference write happens before Studio startup", () => {
  browserLocal.setItem(
    STUDIO_UI_PREFERENCES_KEY,
    JSON.stringify({ theme: "light", embeddedTheme: "dark", audioMuted: true }),
  );

  writeStudioUiPreferences({ playbackRate: 1.5 });

  expect(JSON.parse(browserLocal.getItem(STUDIO_UI_PREFERENCES_KEY)!)).toEqual({
    audioMuted: true,
    playbackRate: 1.5,
  });
  expect(JSON.parse(browserLocal.getItem(STUDIO_THEME_PREFERENCES_KEY)!)).toEqual({
    theme: "light",
    embeddedTheme: "dark",
  });
});
