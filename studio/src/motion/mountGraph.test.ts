import path from "node:path";
import { fileURLToPath } from "node:url";
import { resolveConfig } from "vite";
import { expect, it } from "vitest";
import { resolvedModuleSites, studioModuleResolver } from "../../../scripts/boundary/references";
import viteConfig from "../../vite.config";

const legacyOnly = [
  "components/StudioConnectionToast.tsx",
  "i18n/I18n.tsx",
  "i18n/localePreference.ts",
  "legacy-host/LegacyStudioSlots.tsx",
  "legacy-host/WorkspaceGoogleOneTap.tsx",
  "legacy-host/accountChanges.ts",
  "legacy-host/mountLegacyStudio.tsx",
  "motion/AccountSettings.tsx",
  "motion/AgentSettings.tsx",
  "motion/AppearanceSettings.tsx",
  "motion/ApplicationChrome.tsx",
  "motion/BalanceEntry.module.css",
  "motion/BalanceEntry.tsx",
  "motion/DesktopUpdatePrompt.tsx",
  "motion/DiagnosticExport.tsx",
  "motion/EntitlementModalHost.tsx",
  "motion/EntitlementPromoMedia.tsx",
  "motion/EntitlementPromoModal.css",
  "motion/EntitlementPromoModal.tsx",
  "motion/GitHubLink.tsx",
  "motion/ModelSettings.tsx",
  "motion/NotFoundPage.tsx",
  "motion/PricingEntry.module.css",
  "motion/PricingEntry.tsx",
  "motion/PrivacySettings.tsx",
  "motion/ProviderSetupNotice.tsx",
  "motion/SettingsCenter.tsx",
  "motion/authRecovery.tsx",
  "motion/googleOneTap.tsx",
  "motion/odSilentSignIn.ts",
  "motion/settingsPrimitives.tsx",
  "motion/tracertClient.ts",
  "motion/tracking.ts",
  "motion/trackingDeviceId.ts",
  "motion/trackingIdentity.ts",
  "utils/localConnectBridge.ts",
  "utils/platformHost.ts",
];

it("keeps standalone SPA shell modules out of the Motion mount graph", async () => {
  const root = fileURLToPath(new URL("../../../", import.meta.url));
  const studio = path.join(root, "studio/src");
  const entry = path.join(studio, "motion/App.tsx");
  const resolve = studioModuleResolver(
    await resolveConfig({ ...viteConfig, configFile: false }, "build"),
  );
  const chains = new Map([[entry, "motion/App.tsx"]]);
  for (const [file, chain] of chains) {
    const references = await resolvedModuleSites(file, resolve);
    for (const { usage, targets } of references) {
      if (usage === "type") continue;
      for (const target of targets) {
        if (
          target.startsWith(root) &&
          !target.includes(`${path.sep}node_modules${path.sep}`) &&
          /\.(?:[cm]?[jt]sx?|css)$/.test(target) &&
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
}, 30_000);
