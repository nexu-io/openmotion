import {
  createHostBridge,
  hostErr,
  hostOk,
  provideCapability,
  SPEC_VERSION,
  type MountContext,
} from "@opendesignai/contracts";
import { useLayoutEffect } from "react";
import { isLocale, languages, readLocale, useI18n, type Locale } from "../i18n/I18n";
import { getCachedCloudDisklessMode } from "../utils/cloudRuntime";
import { isDesktopApp } from "../utils/platformHost";

declare const __STUDIO_VERSION__: string;

export function createLegacyHost() {
  let currentLocale = readLocale();
  let changeLocale: ((locale: Locale) => void) | undefined;
  const host = createHostBridge({
    info: {
      hostKind: "openmotion-standalone",
      shellVersion: typeof __STUDIO_VERSION__ === "undefined" ? "dev" : __STUDIO_VERSION__,
      specVersion: SPEC_VERSION,
      product: "motion",
    },
    providers: [
      provideCapability("i18n@1", {
        getLocale: () => hostOk({ locale: currentLocale }),
        listLocales: () =>
          hostOk({ locales: languages.map(({ locale, label }) => ({ code: locale, label })) }),
        setLocale: ({ locale }) => {
          if (!isLocale(locale)) return hostErr("INVALID_PARAMS", "Unsupported locale");
          if (!changeLocale) return hostErr("BUSY", "Studio is starting");
          changeLocale(locale);
          return hostOk({ locale });
        },
      }),
    ],
  });
  const context: MountContext = {
    basePath: "/",
    bridge: host.bridge,
    locale: currentLocale,
    env: {
      mode: isDesktopApp() ? "desktop" : window.self !== window.top ? "embedded" : "web",
      features: { diskless: getCachedCloudDisklessMode() },
    },
  };

  function LocaleBinding() {
    const { locale, setLocale } = useI18n();
    useLayoutEffect(() => {
      changeLocale = setLocale;
      if (currentLocale !== locale) {
        currentLocale = locale;
        host.emit("i18n@1", "localeChanged", { locale });
      }
      return () => {
        changeLocale = undefined;
      };
    }, [locale, setLocale]);
    return null;
  }

  return { context, LocaleBinding, dispose: host.dispose };
}
