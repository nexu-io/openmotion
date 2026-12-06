import type { RuntimeEnv } from "@opendesignai/contracts";
import { getCachedCloudDisklessMode } from "../motion/runtime/cloudRuntime";
import { isDesktopApp } from "../legacy-shell/runtime/platformHost";

export function legacyRuntimeEnv(): RuntimeEnv {
  return {
    mode: isDesktopApp() ? "desktop" : window.self !== window.top ? "embedded" : "web",
    features: { diskless: getCachedCloudDisklessMode() },
  };
}
