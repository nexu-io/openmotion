import {
  hostErr,
  hostOk,
  provideCapability,
  type CapabilityHandlers,
  type ChromeV1,
  type HostHandlerContext,
} from "@opendesignai/contracts";
import { flushSync } from "react-dom";
import { pageMetadata } from "../../../packages/design-system/metadata.js";
import {
  browserLocale,
  LOCALE_STORAGE_KEY,
  readLocale,
} from "../legacy-shell/i18n/localePreference";
import { ensureLocaleLoaded, isLocale, languages, type Locale } from "../motion/i18n/messages";
import { syncDesktopLocale } from "../legacy-shell/runtime/platformHost";
import { safeLocalStorage } from "../utils/safeStorage";

export function createLegacyI18n() {
  let locale = readLocale();
  let title: string | null = null;
  let request = 0;
  let emit: HostHandlerContext["emit"] | undefined;

  function showTitle() {
    document.title = title ?? pageMetadata(locale).title;
  }

  function showLocale() {
    document.documentElement.lang = locale;
    syncDesktopLocale(locale);
    showTitle();
    const metadata = pageMetadata(locale);
    for (const attribute of ["name", "property"] as const) {
      for (const [key, value] of Object.entries(metadata[attribute])) {
        let element = document.head.querySelector<HTMLMetaElement>(`meta[${attribute}="${key}"]`);
        if (!element) {
          element = document.createElement("meta");
          element.setAttribute(attribute, key);
          document.head.append(element);
        }
        element.content = value;
      }
    }
  }

  async function switchTo(next: Locale, persist: boolean) {
    const current = ++request;
    try {
      await ensureLocaleLoaded(next);
    } catch {
      // fail-open: the current language stays on screen and a later switch loads it again
      return false;
    }
    const announce = emit;
    if (current !== request || !announce) return false;
    if (persist) {
      try {
        safeLocalStorage()?.setItem(LOCALE_STORAGE_KEY, next);
      } catch {
        // fail-open: switching still works without persistence
      }
    }
    if (next !== locale) {
      locale = next;
      showLocale();
      flushSync(() => announce("i18n@1", "localeChanged", { locale: next }));
    }
    return true;
  }

  function onStorage(event: StorageEvent) {
    if (event.storageArea && event.storageArea !== safeLocalStorage()) return;
    if (event.key !== LOCALE_STORAGE_KEY && event.key !== null) return;
    void switchTo(isLocale(event.newValue) ? event.newValue : (browserLocale() ?? "zh-CN"), false);
  }

  const setTitle: CapabilityHandlers<ChromeV1>["setTitle"] = ({ title: next }) => {
    if (next !== null && typeof next !== "string") {
      return hostErr("INVALID_PARAMS", "title must be a string or null");
    }
    title = next;
    showTitle();
    return hostOk(null);
  };

  return {
    get locale() {
      return locale;
    },
    provider: provideCapability("i18n@1", {
      getLocale: () => hostOk({ locale }),
      listLocales: () =>
        hostOk({ locales: languages.map(({ locale: code, label }) => ({ code, label })) }),
      setLocale: async ({ locale: next }) => {
        if (!isLocale(next)) return hostErr("INVALID_PARAMS", "Unsupported locale");
        return (await switchTo(next, true))
          ? hostOk({ locale: next })
          : hostErr("EXEC_FAILED", "Could not switch Studio language");
      },
    }),
    chrome: { setTitle },
    bind(hostEmit: HostHandlerContext["emit"]) {
      emit = hostEmit;
      showLocale();
      window.addEventListener("storage", onStorage);
      return () => {
        request++;
        emit = undefined;
        window.removeEventListener("storage", onStorage);
      };
    },
  };
}
