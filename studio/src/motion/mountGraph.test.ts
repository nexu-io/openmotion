import { realpathSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { resolveConfig } from "vite";
import { expect, it } from "vitest";
import { listedFiles, shellInventory } from "../../../scripts/boundary/policy";
import { resolvedModuleSites, studioModuleResolver } from "../../../scripts/boundary/references";
import viteConfig from "../../vite.config";

const legacyOnly = [
  "legacy-shell/components/StudioConnectionToast.tsx",
  "legacy-shell/i18n/I18n.tsx",
  "legacy-shell/i18n/localePreference.ts",
  "legacy-host/LegacyStudioSlots.tsx",
  "legacy-host/WorkspaceGoogleOneTap.tsx",
  "legacy-host/accountChanges.ts",
  "legacy-host/mountLegacyStudio.tsx",
  "legacy-shell/settings/AccountSettings.tsx",
  "legacy-shell/settings/AgentSettings.tsx",
  "legacy-shell/settings/AppearanceSettings.tsx",
  "legacy-shell/chrome/ApplicationChrome.tsx",
  "legacy-shell/billing/BalanceEntry.module.css",
  "legacy-shell/billing/BalanceEntry.tsx",
  "legacy-shell/chrome/DesktopUpdatePrompt.tsx",
  "legacy-shell/settings/DiagnosticExport.tsx",
  "legacy-shell/billing/EntitlementModalHost.tsx",
  "legacy-shell/billing/EntitlementPromoMedia.tsx",
  "legacy-shell/billing/EntitlementPromoModal.css",
  "legacy-shell/billing/EntitlementPromoModal.tsx",
  "legacy-shell/chrome/GitHubLink.tsx",
  "legacy-shell/settings/ModelSettings.tsx",
  "legacy-shell/chrome/NotFoundPage.tsx",
  "legacy-shell/billing/PricingEntry.module.css",
  "legacy-shell/billing/PricingEntry.tsx",
  "legacy-shell/settings/PrivacySettings.tsx",
  "legacy-shell/settings/ProviderSetupNotice.tsx",
  "legacy-shell/settings/SettingsCenter.tsx",
  "legacy-shell/session/authRecovery.tsx",
  "legacy-shell/session/googleOneTap.tsx",
  "legacy-shell/session/odSilentSignIn.ts",
  "legacy-shell/settings/settingsPrimitives.tsx",
  "legacy-shell/tracking/tracertClient.ts",
  "legacy-shell/tracking/tracking.ts",
  "legacy-shell/tracking/trackingDeviceId.ts",
  "legacy-shell/tracking/trackingIdentity.ts",
  "legacy-shell/runtime/localConnectBridge.ts",
  "legacy-shell/runtime/platformHost.ts",
];

it("keeps standalone SPA shell modules out of the Motion mount graph", async () => {
  const root = realpathSync(fileURLToPath(new URL("../../../", import.meta.url)));
  const studio = path.join(root, "studio/src");
  const entry = path.join(studio, "motion/App.tsx");
  const resolve = studioModuleResolver(
    await resolveConfig({ ...viteConfig, configFile: false }, "build"),
  );
  const chains = new Map([[entry, "motion/App.tsx"]]);
  for (const [file, chain] of chains) {
    if (!/\.(?:[cm]?[jt]sx?|css)$/.test(file)) continue;
    const references = await resolvedModuleSites(file, resolve);
    for (const { usage, targets } of references) {
      if (usage === "type") continue;
      for (const target of targets) {
        if (
          target.startsWith(root + path.sep) &&
          !target.includes(`${path.sep}node_modules${path.sep}`) &&
          !chains.has(target)
        ) {
          chains.set(target, `${chain} → ${path.relative(studio, target)}`);
        }
      }
    }
  }

  expect(chains.has(path.join(studio, "motion/navigation/WorkspaceFrame.tsx"))).toBe(true);
  expect(chains.has(path.join(studio, "motion/ExploreStudios.tsx"))).toBe(true);
  expect(chains.has(path.join(studio, "motion/shell/i18n.ts"))).toBe(true);
  expect(legacyOnly.flatMap((file) => chains.get(path.join(studio, file)) ?? [])).toEqual([]);
  expect(
    listedFiles(root, shellInventory).flatMap((file) => chains.get(path.join(root, file)) ?? []),
  ).toEqual([]);
}, 30_000);
