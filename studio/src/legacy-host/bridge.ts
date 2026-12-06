import { createHostBridge, type MountContext } from "@opendesignai/contracts";
import { getCachedCloudDisklessMode } from "../utils/cloudRuntime";
import { isDesktopApp } from "../utils/platformHost";
import { createLegacyI18n } from "./i18n";
import { legacyTracking, standaloneHostInfo } from "./tracking";

export function createLegacyHost() {
  const i18n = createLegacyI18n();
  const host = createHostBridge({
    info: standaloneHostInfo,
    providers: [
      i18n.provider,
      legacyTracking,
      { id: "chrome@1", status: "degraded", methods: i18n.chrome },
    ],
  });
  const context: MountContext = {
    basePath: "/",
    bridge: host.bridge,
    locale: i18n.locale,
    env: {
      mode: isDesktopApp() ? "desktop" : window.self !== window.top ? "embedded" : "web",
      features: { diskless: getCachedCloudDisklessMode() },
    },
  };
  const unbind = i18n.bind(host.emit);
  return {
    context,
    dispose() {
      unbind();
      host.dispose?.();
    },
  };
}
