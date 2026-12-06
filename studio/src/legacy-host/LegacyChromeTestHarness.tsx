import { useEffect, useState, type ReactNode } from "react";
import { ShellProvider } from "@opendesignai/shell-sdk/react";
import { LegacySettingsBinding } from "../motion/shell/legacySettings";
import type { Locale } from "../legacy-shell/i18n/I18n";
import { LegacyStudioSlots } from "./LegacyStudioSlots";
import { standaloneLanguage } from "./standaloneTestHelpers";

export function LegacyChromeTestHarness({
  children,
  initialLocale,
}: {
  children: ReactNode;
  initialLocale?: Locale;
}) {
  const [host] = useState(() => standaloneLanguage(initialLocale));
  useEffect(() => host.dispose, [host]);
  if (initialLocale) return host.wrap(children);
  return (
    <ShellProvider context={host.context}>
      <LegacySettingsBinding.Provider value={host.bindSettings}>
        <LegacyStudioSlots>{children}</LegacyStudioSlots>
      </LegacySettingsBinding.Provider>
    </ShellProvider>
  );
}
