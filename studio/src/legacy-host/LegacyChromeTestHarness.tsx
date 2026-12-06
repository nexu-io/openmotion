import { useEffect, useState, type ReactNode } from "react";
import { ShellProvider } from "@opendesignai/shell-sdk/react";
import { LegacySettingsBinding } from "../motion/shell/legacySettings";
import { I18nProvider, type Locale } from "../i18n/I18n";
import { createLegacyHost } from "./bridge";

export function LegacyChromeTestHarness({
  children,
  initialLocale,
}: {
  children: ReactNode;
  initialLocale?: Locale;
}) {
  const [host] = useState(createLegacyHost);
  useEffect(() => host.dispose, [host]);
  return (
    <ShellProvider context={host.context}>
      <LegacySettingsBinding.Provider value={host.bindSettings}>
        {initialLocale ? (
          <I18nProvider initialLocale={initialLocale}>{children}</I18nProvider>
        ) : (
          children
        )}
      </LegacySettingsBinding.Provider>
    </ShellProvider>
  );
}
