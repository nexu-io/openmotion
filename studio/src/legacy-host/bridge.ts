import { createHostBridge, provideCapability, type MountContext } from "@opendesignai/contracts";
import { createLegacyBilling } from "./billing";
import { createLegacyChrome } from "./chrome";
import { legacyRuntimeEnv } from "./env";
import { bindLegacyAccountCatalog, legacyEvents } from "./events";
import { createLegacyI18n } from "./i18n";
import { legacyModels } from "./models";
import { createLegacySession } from "./session";
import { legacyStorageProvider } from "./storage";
import { legacyTracking, standaloneHostInfo } from "./tracking";

export function createLegacyHost(openModelsSettings?: () => void) {
  const i18n = createLegacyI18n();
  const chrome = createLegacyChrome(
    (request) => host.emit("chrome@1", "leaveRequested", request),
    (project) => host.emit("projects@1", "activeChanged", project),
  );
  const session = createLegacySession(openModelsSettings, chrome.navigate);
  const billing = createLegacyBilling(session.refreshAccount, () => i18n.locale);
  const host: ReturnType<typeof createHostBridge> = createHostBridge({
    info: standaloneHostInfo,
    providers: [
      legacyModels,
      legacyEvents,
      i18n.provider,
      legacyTracking,
      legacyStorageProvider(),
      session.provider,
      billing.provider,
      provideCapability("chrome@1", {
        ...i18n.chrome,
        ...session.chrome,
        ...chrome.methods,
        openSettings: (request) =>
          request.section === "models" && openModelsSettings
            ? session.chrome.openSettings(request)
            : chrome.methods.openSettings(request),
      }),
      chrome.projects,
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
  const unbindBilling = billing.bind(host.emit);
  return {
    context,
    bindSettings: chrome.bindSettings,
    dispose() {
      unbindAccountCatalog();
      chrome.dispose();
      unbind();
      unbindSession();
      unbindBilling();
      billing.dispose();
      host.dispose?.();
    },
  };
}
