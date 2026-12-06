import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import type { ChromeV1 } from "@opendesignai/contracts";
import type { I18nProviderProps, I18nTools } from "@opendesignai/shell-sdk/react";
import {
  ensureLocaleLoaded,
  isLocale,
  isLocaleLoaded,
  translate,
  type Locale,
  type MessageValues,
} from "./messages";
import { browserLocale, LOCALE_STORAGE_KEY, readLocale } from "./localePreference";
export { LOCALE_STORAGE_KEY, readLocale } from "./localePreference";
import { pageMetadata } from "../../../packages/design-system/metadata.js";
import { syncDesktopLocale } from "../utils/platformHost";
import { useHostedMotion } from "../utils/motionDom";
export {
  languages,
  isLocale,
  isLocaleLoaded,
  ensureLocaleLoaded,
  translate,
  sourceMessage,
} from "./messages";
export type { Locale, MessageValues, Translate } from "./messages";
function languageTools(locale: Locale) {
  return {
    locale,
    t: (message: string, values?: MessageValues, context?: string) =>
      translate(locale, message, values, context),
    formatDate: (date: number | Date, options?: Intl.DateTimeFormatOptions) =>
      new Intl.DateTimeFormat(locale, options).format(date),
    formatNumber: (number: number, options?: Intl.NumberFormatOptions) =>
      new Intl.NumberFormat(locale, options).format(number),
  };
}

type LocaleCommit = (update: () => void) => void;

// Standalone upstream components keep English unless a product host provides a locale.
const I18nContext = createContext({
  ...languageTools("en"),
  setLocale: (_locale: Locale, _commit?: LocaleCommit): boolean | Promise<boolean> | void => {},
});
export const useI18n = () => useContext(I18nContext) satisfies I18nTools<Locale, MessageValues>;

const routeTitleStack: Array<{ title: string }> = [];
const routeTitleListeners = new Set<() => void>();

/** Override document.title for a mounted route view and restore locale metadata on unmount. */
export function useRouteDocumentTitle(
  title: ChromeV1["methods"]["setTitle"]["params"]["title"] | undefined,
): void {
  useEffect(() => {
    if (!title) return;
    const entry = { title };
    routeTitleStack.push(entry);
    for (const listener of routeTitleListeners) listener();
    return () => {
      const index = routeTitleStack.lastIndexOf(entry);
      if (index !== -1) routeTitleStack.splice(index, 1);
      for (const listener of routeTitleListeners) listener();
    };
  }, [title]);
}

export function I18nProvider({
  children,
  initialLocale,
  languageRoot,
}: I18nProviderProps<Locale> & { languageRoot?: HTMLElement }) {
  const hosted = useHostedMotion();
  const [locale, updateLocale] = useState<Locale>(() => initialLocale ?? readLocale());
  const [loadedVersion, setLoadedVersion] = useState(0);
  const requestSeq = useRef(0);

  const applyLocale = useCallback((next: Locale, commit: LocaleCommit = (update) => update()) => {
    const seq = ++requestSeq.current;
    if (isLocaleLoaded(next)) {
      commit(() => updateLocale(next));
      return true;
    }
    // Keep the currently rendered locale painted while the target locale chunk
    // downloads so switching languages never flashes raw English fallback copy.
    return ensureLocaleLoaded(next)
      .then(() => {
        if (requestSeq.current !== seq) return false;
        commit(() => {
          updateLocale(next);
          setLoadedVersion((version) => version + 1);
        });
        return true;
      })
      .catch(() => {
        /* Keep the active locale intact if chunk loading fails. */
        return false;
      });
  }, []);

  const setLocale = useCallback(
    (next: Locale, commit?: LocaleCommit) => {
      if (!isLocale(next)) return;
      const persist = () => {
        try {
          localStorage.setItem(LOCALE_STORAGE_KEY, next);
        } catch {
          /* Switching still works without persistence. */
        }
      };
      if (commit) {
        return applyLocale(next, (update) => {
          persist();
          commit(update);
        });
      }
      persist();
      void applyLocale(next);
    },
    [applyLocale],
  );

  useEffect(
    () => () => {
      requestSeq.current++;
    },
    [],
  );

  useEffect(() => {
    if (isLocaleLoaded(locale)) return;
    let cancelled = false;
    void ensureLocaleLoaded(locale)
      .then(() => {
        if (!cancelled) setLoadedVersion((version) => version + 1);
      })
      .catch(() => {
        /* Fallback to English source keys if the initial chunk fails. */
      });
    return () => {
      cancelled = true;
    };
  }, [locale]);

  useEffect(() => {
    (languageRoot ?? document.documentElement).lang = locale;
    if (hosted) return;
    syncDesktopLocale(locale);
    const metadata = pageMetadata(locale);
    const syncDocumentTitle = () => {
      document.title = routeTitleStack[routeTitleStack.length - 1]?.title ?? metadata.title;
    };
    syncDocumentTitle();
    routeTitleListeners.add(syncDocumentTitle);
    for (const attribute of ["name", "property"] as const) {
      for (const [key, value] of Object.entries(metadata[attribute])) {
        if (languageRoot && key === "color-scheme") continue;
        let element = document.head.querySelector<HTMLMetaElement>(`meta[${attribute}="${key}"]`);
        if (!element) {
          element = document.createElement("meta");
          element.setAttribute(attribute, key);
          document.head.append(element);
        }
        element.content = value;
      }
    }
    const onStorage = (event: StorageEvent) => {
      if (event.storageArea && event.storageArea !== localStorage) return;
      if (event.key === LOCALE_STORAGE_KEY || event.key === null) {
        applyLocale(isLocale(event.newValue) ? event.newValue : (browserLocale() ?? "zh-CN"));
      }
    };
    window.addEventListener("storage", onStorage);
    return () => {
      routeTitleListeners.delete(syncDocumentTitle);
      window.removeEventListener("storage", onStorage);
    };
  }, [locale, applyLocale, languageRoot, hosted]);

  const value = useMemo(
    () => ({ ...languageTools(locale), setLocale }),
    [locale, setLocale, loadedVersion],
  );
  return <I18nContext.Provider value={value}>{children}</I18nContext.Provider>;
}
