import type { ReactNode } from "react";
import { ShellProvider } from "@opendesignai/shell-sdk/react";
import { LOCALE_STORAGE_KEY } from "../legacy-shell/i18n/localePreference";
import { I18nProvider, type Locale } from "../motion/shell/i18n";
import { LegacySettingsBinding } from "../motion/shell/legacySettings";
import { safeLocalStorage } from "../utils/safeStorage";
import { LegacyStudioSlots } from "./LegacyStudioSlots";
import { createLegacyHost } from "./bridge";

export { connectLegacyTracking } from "./tracking";

export function standaloneLanguage(locale?: Locale) {
  if (locale) safeLocalStorage()!.setItem(LOCALE_STORAGE_KEY, locale);
  const host = createLegacyHost();
  return {
    ...host,
    dispose() {
      host.dispose();
      if (locale) safeLocalStorage()!.removeItem(LOCALE_STORAGE_KEY);
    },
    wrap: (node: ReactNode) => (
      <ShellProvider context={host.context}>
        <LegacySettingsBinding.Provider value={host.bindSettings}>
          <I18nProvider>
            <LegacyStudioSlots>{node}</LegacyStudioSlots>
          </I18nProvider>
        </LegacySettingsBinding.Provider>
      </ShellProvider>
    ),
  };
}
