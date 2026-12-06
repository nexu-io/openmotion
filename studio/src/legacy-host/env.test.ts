// @vitest-environment happy-dom
import { createFakeHost } from "@opendesignai/contracts/testing";
import { afterEach, expect, it, vi } from "vitest";
import { setCachedCloudDisklessMode } from "../motion/runtime/cloudRuntime";
import { legacyRuntimeEnv } from "./env";

afterEach(() => {
  vi.restoreAllMocks();
  delete window.__OPENMOTION_HOST__;
  document.head.replaceChildren();
  setCachedCloudDisklessMode(null);
});

it("turns the runtime tag or a confirmed probe into features.diskless", () => {
  setCachedCloudDisklessMode(null);
  expect(legacyRuntimeEnv()).toEqual({ mode: "web", features: { diskless: false } });

  const runtime = document.createElement("meta");
  runtime.name = "openmotion-runtime";
  runtime.content = "cloud-diskless";
  document.head.append(runtime);
  expect(legacyRuntimeEnv().features).toEqual({ diskless: true });

  runtime.remove();
  setCachedCloudDisklessMode(true);
  expect(legacyRuntimeEnv().features).toEqual({ diskless: true });
});

it("reports the desktop app and embedded frames as runtime modes", () => {
  vi.spyOn(window, "top", "get").mockReturnValue({} as Window);
  expect(legacyRuntimeEnv().mode).toBe("embedded");
  window.__OPENMOTION_HOST__ = createFakeHost({ product: "motion" }).context().bridge;
  expect(legacyRuntimeEnv().mode).toBe("desktop");
});
