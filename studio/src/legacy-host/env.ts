import type { RuntimeEnv } from "@opendesignai/contracts";
import { getCachedCloudDisklessMode } from "../utils/cloudRuntime";
import { isDesktopApp } from "../utils/platformHost";

export function legacyRuntimeEnv(): RuntimeEnv {
  return {
    mode: isDesktopApp() ? "desktop" : window.self !== window.top ? "embedded" : "web",
    features: { diskless: getCachedCloudDisklessMode() },
  };
}
