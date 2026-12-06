// @vitest-environment happy-dom
import { expect, it, vi } from "vitest";
import { LOCALE_STORAGE_KEY } from "../legacy-shell/i18n/I18n";
import { mount } from "../motion/App";
import { mountMotionStorage, unmountMotionStorage } from "../motion/storage";
import { getCachedCloudDisklessMode } from "../motion/runtime/cloudRuntime";
import { safeLocalStorage } from "../utils/safeStorage";

vi.mock("../motion/App", () => ({
  mount: vi.fn(() => ({ ready: Promise.resolve(), unmount() {} })),
}));

it("mounts with the local fallback when startup config stalls and ignores the late response", async ({
  onTestFinished,
}) => {
  const container = document.createElement("div");
  container.id = "root";
  document.body.append(container);
  const storage = safeLocalStorage()!;
  storage.setItem(LOCALE_STORAGE_KEY, "en");
  const config = Promise.withResolvers<Response>();
  const fetcher = vi.fn((url: string) =>
    url.endsWith("/__hyperframes_config") ? config.promise : Promise.resolve(Response.json({})),
  );
  vi.stubGlobal("fetch", fetcher);
  vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
  onTestFinished(() => {
    vi.useRealTimers();
    unmountMotionStorage();
    storage.removeItem(LOCALE_STORAGE_KEY);
    container.remove();
    vi.unstubAllGlobals();
  });

  await import("../main");
  await mountMotionStorage();
  await vi.advanceTimersByTimeAsync(7999);
  expect(mount).not.toHaveBeenCalled();

  await vi.advanceTimersByTimeAsync(1);
  expect(mount).toHaveBeenCalledTimes(1);
  expect(vi.mocked(mount).mock.calls[0][1].env.features.diskless).toBe(false);
  expect(getCachedCloudDisklessMode()).toBe(false);

  config.resolve(Response.json({ mode: "cloud-diskless" }));
  await vi.advanceTimersByTimeAsync(0);
  expect(getCachedCloudDisklessMode()).toBe(false);
  expect(mount).toHaveBeenCalledTimes(1);
  expect(fetcher.mock.calls.filter(([url]) => url.endsWith("/__hyperframes_config"))).toHaveLength(
    1,
  );
});
