// @vitest-environment happy-dom
import { connectShell } from "@opendesignai/shell-sdk";
import { expect, it, vi } from "vitest";
import { safeLocalStorage, safeSessionStorage } from "../utils/safeStorage";
import { bindEmbeddedStudioTheme } from "../utils/studioTheme";
import { STUDIO_THEME_PREFERENCES_KEY } from "../utils/studioThemePreferences";
import { readStudioUiPreferences, writeStudioUiPreferences } from "../utils/studioUiPreferences";
import { motionLocalStorage, startMotionStorage } from "../motion/storage";
import { STUDIO_UI_PREFERENCES_KEY } from "../motion/storageKeys";
import { createLegacyHost } from "./bridge";
import { watchLegacyStorage } from "./storage";

it("reads, writes and removes the same key independently in local and session storage", async ({
  onTestFinished,
}) => {
  const { context, dispose } = createLegacyHost();
  onTestFinished(dispose);
  const { storage } = await connectShell(context.bridge);
  const key = "motion.test-draft";
  const local = safeLocalStorage()!;
  const session = safeSessionStorage()!;
  const saved = { ok: true, data: null };

  expect(await storage.set({ key, value: "shared" })).toEqual(saved);
  expect(await storage.set({ key, area: "session", value: "this tab" })).toEqual(saved);
  expect(local.getItem(key)).toBe("shared");
  expect(session.getItem(key)).toBe("this tab");
  expect(await storage.get({ key })).toEqual({ ok: true, data: { value: "shared" } });
  expect(await storage.get({ key, area: "session" })).toEqual({
    ok: true,
    data: { value: "this tab" },
  });
  expect(await storage.remove({ key })).toEqual(saved);
  expect(await storage.get({ key })).toEqual({ ok: true, data: { value: null } });
  expect(session.getItem(key)).toBe("this tab");
  expect(await storage.remove({ key, area: "session" })).toEqual(saved);
  expect(session.getItem(key)).toBeNull();
});

it("forwards browser storage changes until the watcher is released", ({ onTestFinished }) => {
  const changed = vi.fn();
  const stop = watchLegacyStorage(changed);
  onTestFinished(stop);
  const key = "motion.test-draft";
  const dispatch = window.dispatchEvent.bind(window);
  const storageChange = (init: StorageEventInit) => dispatch(new StorageEvent("storage", init));
  storageChange({ key, newValue: "other tab" });
  storageChange({ key, newValue: "other tab", storageArea: safeLocalStorage() });
  storageChange({ key, storageArea: safeSessionStorage() });
  storageChange({ storageArea: safeLocalStorage() });
  expect(changed.mock.calls).toEqual([
    ["local", key, "other tab"],
    ["session", key, null],
    ["local", null, null],
  ]);
  stop();
  storageChange({ key, storageArea: safeLocalStorage() });
  expect(changed).toHaveBeenCalledTimes(3);
});

it("preserves legacy theme choices in shell storage when Motion saves UI preferences", async ({
  onTestFinished,
}) => {
  const key = STUDIO_UI_PREFERENCES_KEY;
  const local = safeLocalStorage()!;
  local.setItem(
    key,
    JSON.stringify({ theme: "paper", embeddedTheme: "system", snapEnabled: true }),
  );
  const stopTheme = bindEmbeddedStudioTheme();
  const { context, dispose } = createLegacyHost();
  const mount = startMotionStorage(context.bridge, watchLegacyStorage);
  onTestFinished(async () => {
    await mount.unmount();
    dispose();
    stopTheme();
    local.removeItem(key);
    local.removeItem(STUDIO_THEME_PREFERENCES_KEY);
  });

  await mount.ready;
  expect(readStudioUiPreferences()).toEqual({ snapEnabled: true });
  writeStudioUiPreferences({ audioVolume: 0.5 });
  expect(motionLocalStorage.getItem(key)).toBe(
    JSON.stringify({ snapEnabled: true, audioVolume: 0.5 }),
  );
  await mount.unmount();

  expect(JSON.parse(local.getItem(STUDIO_THEME_PREFERENCES_KEY)!)).toEqual({
    theme: "light",
    embeddedTheme: "system",
  });
  expect(JSON.parse(local.getItem(key)!)).toEqual({ snapEnabled: true, audioVolume: 0.5 });
});
