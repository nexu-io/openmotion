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

it("passes the startup config result to Motion after one delayed probe", async ({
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
  onTestFinished(() => {
    unmountMotionStorage();
    storage.removeItem(LOCALE_STORAGE_KEY);
    container.remove();
    vi.unstubAllGlobals();
  });

  await import("../main");
  await mountMotionStorage();
  const mountedBeforeConfig = vi.mocked(mount).mock.calls.length > 0;
  config.resolve(Response.json({ mode: "cloud-diskless" }));

  await vi.waitFor(() => expect(getCachedCloudDisklessMode()).toBe(true));
  await vi.waitFor(() => expect(mount).toHaveBeenCalledTimes(1));
  expect(fetcher.mock.calls.filter(([url]) => url.endsWith("/__hyperframes_config"))).toHaveLength(
    1,
  );
  expect(vi.mocked(mount).mock.calls[0][1].env.features.diskless).toBe(true);
  expect(mountedBeforeConfig).toBe(false);
});
