import { useMemo, useSyncExternalStore } from "react";
import {
  createTranslator,
  DEFAULT_UI_LANGUAGE,
  normalizeUiLanguage,
  type UiLanguage,
  type UiT,
} from "./i18n";

let currentLanguage: UiLanguage = DEFAULT_UI_LANGUAGE;
const listeners = new Set<() => void>();

function emit(): void {
  for (const listener of [...listeners]) {
    try { listener(); } catch { /* a listener must never break locale switching */ }
  }
}

export function getUiLanguage(): UiLanguage {
  return currentLanguage;
}

export function setUiLanguage(tag: string | null | undefined): UiLanguage {
  const next = normalizeUiLanguage(tag) || DEFAULT_UI_LANGUAGE;
  if (next !== currentLanguage) {
    currentLanguage = next;
    emit();
  }
  return currentLanguage;
}

/** Non-React translation for slot labels and other callbacks evaluated by DSH. */
export function tNow(key: string, vars?: Record<string, string | number>): string {
  return createTranslator(currentLanguage)(key, vars);
}

export function subscribeUiLanguage(listener: () => void): () => void {
  listeners.add(listener);
  return () => { listeners.delete(listener); };
}

export function getUiLanguageSnapshot(): UiLanguage {
  return currentLanguage;
}

export function useUiLanguage(): UiLanguage {
  return useSyncExternalStore(subscribeUiLanguage, getUiLanguageSnapshot, getUiLanguageSnapshot);
}

export function useUiT(): UiT {
  const language = useUiLanguage();
  return useMemo(() => createTranslator(language), [language]);
}

type LocaleServiceLike = {
  getSnapshot?: () => { active?: unknown } | undefined;
  getLocale?: () => { active?: unknown } | undefined;
  subscribe?: (listener: () => void) => unknown;
};

function readActive(service: LocaleServiceLike | null | undefined): string | undefined {
  if (!service) return undefined;
  try {
    const snapshot = typeof service.getSnapshot === "function"
      ? service.getSnapshot()
      : typeof service.getLocale === "function"
        ? service.getLocale()
        : undefined;
    if (snapshot && typeof snapshot.active === "string") return snapshot.active;
  } catch { /* older or anonymous locale surfaces */ }
  return undefined;
}

/**
 * Follow the host locale service. DSH exposes the active language through
 * getSnapshot().active and notifies through subscribe(); older hosts that only
 * expose bind() still get a stable English baseline. Returns a disposer for
 * ctx.effect. Unknown languages (e.g. hi/id today) fall back to English.
 */
export function attachHostLocale(service: LocaleServiceLike | null | undefined): () => void {
  let disposed = false;
  const sync = (): void => {
    if (disposed) return;
    const active = readActive(service);
    if (active !== undefined) setUiLanguage(active);
  };
  sync();
  let unsubscribe: unknown;
  try {
    if (service && typeof service.subscribe === "function") unsubscribe = service.subscribe(sync);
  } catch { /* locale notifications are optional */ }
  return () => {
    disposed = true;
    try {
      if (typeof unsubscribe === "function") unsubscribe();
      else if (unsubscribe && typeof (unsubscribe as { dispose?: () => void }).dispose === "function") {
        (unsubscribe as { dispose: () => void }).dispose();
      }
    } catch { /* already gone */ }
  };
}

/** Test helper: reset module state between mounts. */
export function resetUiLocale(language: UiLanguage = DEFAULT_UI_LANGUAGE): void {
  if (currentLanguage !== language) {
    currentLanguage = language;
    emit();
  }
}
