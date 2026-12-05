// Standalone Studio defaults to Dark; embedded Studio (embed=1) defaults to System,
// i.e. it follows the host app until the user picks Light or Dark. Each context keeps
// its own saved choice. index.html mirrors this before first paint.
import { createContext, useCallback, useContext, useSyncExternalStore } from "react";
import {
  migrateStudioThemePreferences,
  readStudioThemePreferences,
  STUDIO_THEME_PREFERENCES_KEY,
  writeStudioThemePreferences,
  type StudioTheme,
  type StudioThemePreference,
} from "./studioThemePreferences";
import { STUDIO_UI_PREFERENCES_KEY } from "../motion/storageKeys";
import { syncDesktopTheme } from "@/shell/host";

export const StudioThemeRoot = createContext<HTMLElement | null>(null);

export function bindMountedStudioTheme(root: HTMLElement): () => void {
  const hostRoot = root.ownerDocument.documentElement;
  const sync = () => {
    root.dataset.theme = hostRoot.dataset.theme === "light" ? "light" : "dark";
  };
  sync();
  const observer = new MutationObserver(sync);
  observer.observe(hostRoot, { attributeFilter: ["data-theme"] });
  return () => observer.disconnect();
}

export function savedStudioTheme(): StudioTheme {
  const preference = savedStudioThemePreference();
  return preference === 'system' ? systemTheme() : preference;
}

export function savedStudioThemePreference(): StudioThemePreference {
  const preferences = readStudioThemePreferences();
  return studioUsesHostTheme() ? preferences.embeddedTheme ?? 'system' : preferences.theme ?? 'dark';
}
const systemTheme = (): StudioTheme => window.matchMedia?.('(prefers-color-scheme: dark)')?.matches ? 'dark' : 'light';

export function shownStudioTheme(): StudioTheme {
  return readTheme(document.documentElement);
}

function readTheme(root: HTMLElement): StudioTheme {
  const theme = root.dataset.theme;
  return theme === "light" || theme === "paper" ? "light" : "dark";
}

function applyStudioTheme(theme: StudioTheme): void {
  const root = document.documentElement;
  root.dataset.theme = theme;
  const chromeColor = document.head.querySelector<HTMLMetaElement>('meta[name="theme-color"]');
  const value = chromeColor?.dataset[theme];
  if (chromeColor && value) chromeColor.content = value;
  syncDesktopTheme(theme);
}

export function studioUsesHostTheme(): boolean {
  return new URLSearchParams(location.search).get("embed") === "1";
}

/** System mode (the embedded default) tracks the host's color-scheme media preference. */
export function bindEmbeddedStudioTheme(): () => void {
  migrateStudioThemePreferences();
  const root = document.documentElement;
  root.dataset.themePreference = savedStudioThemePreference();
  if (!window.matchMedia) return () => {};
  const preference = window.matchMedia("(prefers-color-scheme: dark)");
  const apply = () => {
    if (root.dataset.themePreference === 'system') applyStudioTheme(preference.matches ? "dark" : "light");
  };
  const storage = (event: StorageEvent) => {
    if (event.key !== STUDIO_THEME_PREFERENCES_KEY && event.key !== STUDIO_UI_PREFERENCES_KEY && event.key !== null) return;
    const choice = savedStudioThemePreference(); root.dataset.themePreference = choice;
    applyStudioTheme(choice === 'system' ? systemTheme() : choice);
  };
  apply();
  preference.addEventListener("change", apply);
  window.addEventListener('storage', storage);
  return () => { preference.removeEventListener("change", apply); window.removeEventListener('storage', storage); };
}

export function setStudioTheme(theme: StudioThemePreference): void {
  writeStudioThemePreferences(studioUsesHostTheme() ? { embeddedTheme: theme } : { theme });
  document.documentElement.dataset.themePreference = theme;
  applyStudioTheme(theme === 'system' ? systemTheme() : theme);
}

function useThemeSnapshot<T>(read: (root: HTMLElement, mounted: boolean) => T): T {
  const mountRoot = useContext(StudioThemeRoot);
  const root = mountRoot ?? document.documentElement;
  const subscribe = useCallback((listener: () => void) => {
    const observer = new MutationObserver(listener);
    observer.observe(root, { attributeFilter: mountRoot ? ["data-theme"] : ["data-theme", "data-theme-preference"] });
    return () => observer.disconnect();
  }, [mountRoot, root]);
  return useSyncExternalStore(subscribe, () => read(root, Boolean(mountRoot)));
}

export function useShownStudioTheme(): StudioTheme {
  return useThemeSnapshot(readTheme);
}

export function useStudioThemePreference(): StudioThemePreference {
  return useThemeSnapshot((root, mounted) => {
    if (mounted) return readTheme(root);
    const value = root.dataset.themePreference;
    return value === "light" || value === "dark" || value === "system" ? value : savedStudioThemePreference();
  });
}
