import { createHostBridge, type MountContext } from "@opendesignai/contracts";
import { legacyRuntimeEnv } from "./env";
import { bindLegacyAccountCatalog, legacyEvents } from "./events";
import { createLegacyI18n } from "./i18n";
import { legacyModels } from "./models";
import { createLegacySession } from "./session";
import { legacyStorageProvider } from "./storage";
import { legacyTracking, standaloneHostInfo } from "./tracking";

export function createLegacyHost() {
  const i18n = createLegacyI18n();
  const session = createLegacySession();
  const host = createHostBridge({
    info: standaloneHostInfo,
    providers: [
      legacyModels,
      legacyEvents,
      i18n.provider,
      legacyTracking,
      legacyStorageProvider(),
      session.provider,
      { id: "chrome@1", status: "degraded", methods: { ...i18n.chrome, ...session.chrome } },
    ],
  });
  const context: MountContext = {
    basePath: "/",
    bridge: host.bridge,
    locale: i18n.locale,
    env: legacyRuntimeEnv(),
  };
  const unbind = i18n.bind(host.emit);
  const unbindSession = session.bind(host.emit);
  const unbindAccountCatalog = bindLegacyAccountCatalog(host);
  return {
    context,
    dispose() {
      unbindAccountCatalog();
      unbind();
      unbindSession();
      host.dispose?.();
    },
  };
}
