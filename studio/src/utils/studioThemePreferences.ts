import { STUDIO_UI_PREFERENCES_KEY } from "../motion/storageKeys";
import { safeLocalStorage } from "./safeStorage";

export type StudioTheme = "light" | "dark";
export type StudioThemePreference = StudioTheme | "system";
type ThemePreferences = { theme?: StudioThemePreference; embeddedTheme?: StudioThemePreference };

export const STUDIO_THEME_PREFERENCES_KEY = "hf-studio-theme-preferences";

function readThemePreferences(key: string, acceptPaper = false): ThemePreferences {
  try {
    const value = JSON.parse(safeLocalStorage()?.getItem(key) ?? "null");
    const preference = (field: unknown) => {
      if (acceptPaper && field === "paper") return "light";
      return field === "light" || field === "dark" || field === "system" ? field : undefined;
    };
    return { theme: preference(value?.theme), embeddedTheme: preference(value?.embeddedTheme) };
  } catch {
    return {};
  }
}

export function readStudioThemePreferences(): ThemePreferences {
  return readSavedThemePreferences(true);
}

function readSavedThemePreferences(acceptPaper: boolean): ThemePreferences {
  const shell = readThemePreferences(STUDIO_THEME_PREFERENCES_KEY, acceptPaper);
  if (shell.theme && shell.embeddedTheme) return shell;
  const legacy = readThemePreferences(STUDIO_UI_PREFERENCES_KEY, acceptPaper);
  return {
    theme: shell.theme ?? legacy.theme,
    embeddedTheme: shell.embeddedTheme ?? legacy.embeddedTheme,
  };
}

export function writeStudioThemePreferences(patch: ThemePreferences, acceptPaper = true): boolean {
  try {
    const storage = safeLocalStorage();
    if (!storage) return false;
    storage.setItem(
      STUDIO_THEME_PREFERENCES_KEY,
      JSON.stringify({ ...readSavedThemePreferences(acceptPaper), ...patch }),
    );
    return true;
  } catch {
    return false;
  }
}

export function migrateStudioThemePreferences(): void {
  const legacy = readThemePreferences(STUDIO_UI_PREFERENCES_KEY);
  if (!legacy.theme && !legacy.embeddedTheme) return;
  const shell = readThemePreferences(STUDIO_THEME_PREFERENCES_KEY);
  if ((!shell.theme && legacy.theme) || (!shell.embeddedTheme && legacy.embeddedTheme)) {
    writeStudioThemePreferences({}, false);
  }
}
