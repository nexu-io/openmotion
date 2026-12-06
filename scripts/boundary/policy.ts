import { readFileSync } from "node:fs";
import path from "node:path";

export const shellInventory = "scripts/boundary/shell-files.txt";
export const shellMovesFile = "scripts/boundary/shell-moves.txt";
export const nonProductInventory = "scripts/boundary/non-product-sources.txt";
export const baselineFile = "scripts/boundary/shell-import-baseline.tsv";
export const testPattern =
  /\.(?:test|spec)\.|\/(?:__tests__|__fixtures__)\/|\/test-setup\.ts$|(?:Test(?:Harness|Mocks|Helpers)|testHelpers)\.tsx?$|\/webmcpTestUtils\.ts$/;
export const shellEntries: Record<string, string> = {
  "studio/src/components/StudioConnectionToast.tsx": "frameNotices",
  "studio/src/i18n/I18n.tsx": "i18n",
  "studio/src/i18n/localePreference.ts": "i18n",
  "studio/src/i18n/messages.ts": "i18n",
  "studio/src/motion/AccountOfferBadge.tsx": "billingBadge",
  "studio/src/motion/AccountSettings.tsx": "session",
  "studio/src/motion/ApplicationChrome.tsx": "applicationChrome",
  "studio/src/motion/CommunityLink.tsx": "community",
  "studio/src/motion/DesktopUpdatePrompt.tsx": "frameNotices",
  "studio/src/motion/DiagnosticExport.tsx": "diagnosticExport",
  "studio/src/motion/EntitlementModalHost.tsx": "billing",
  "studio/src/motion/EntitlementTouchpointCards.css": "billingCards.css",
  "studio/src/motion/EntitlementTouchpointCards.tsx": "billingCards",
  "studio/src/motion/GitHubLink.module.css": "githubLink.module.css",
  "studio/src/motion/GitHubLink.tsx": "githubLink",
  "studio/src/motion/ModelEditor.tsx": "modelEditor",
  "studio/src/motion/ModelSettings.tsx": "modelSettings",
  "studio/src/motion/MotionAppShell.tsx": "frame",
  "studio/src/motion/ProviderSetupNotice.tsx": "modelSetup",
  "studio/src/motion/WorkspaceChromeContext.ts": "chrome",
  "studio/src/motion/accountOffer.ts": "pricing",
  "studio/src/motion/authRecovery.tsx": "frameNotices",
  "studio/src/motion/authRecoveryStore.ts": "authDrafts",
  "studio/src/motion/diagnosticRequests.ts": "diagnosticRequests",
  "studio/src/motion/diagnostics.ts": "diagnostics",
  "studio/src/motion/entitlementModalBus.ts": "billing",
  "studio/src/motion/githubRepository.ts": "githubRepository",
  "studio/src/motion/googleOneTap.tsx": "frameNotices",
  "studio/src/motion/legacyPricingLinks.ts": "pricing",
  "studio/src/motion/reporting.ts": "reporting",
  "studio/src/motion/settingsMeta.ts": "settings",
  "studio/src/motion/settingsPrimitives.tsx": "settings",
  "studio/src/motion/tracking.ts": "tracking",
  "studio/src/motion/useProviderDirectory.ts": "modelDirectory",
  "studio/src/router/OverlayLayer.tsx": "viewport",
  "studio/src/router/RouteViewport.tsx": "viewport",
  "studio/src/router/createAppRouter.tsx": "router",
  "studio/src/router/lazyPages.ts": "pageLoader",
  "studio/src/router/routeRegistry.ts": "router",
  "studio/src/router/useWorkspaceBlocker.ts": "router",
  "studio/src/styles/shellPrimitives.css": "theme.css",
  "studio/src/utils/chunkLoadRecovery.ts": "loader",
  "studio/src/utils/cloudFeatures.ts": "features",
  "studio/src/utils/cloudRuntime.ts": "runtime",
  "studio/src/utils/platformHost.ts": "host",
  "studio/src/utils/workspaceHistory.ts": "history",
};
export const interfaces = new Set(
  Object.values(shellEntries).map(
    (entry) => `studio/src/motion/shell/${entry.endsWith(".css") ? entry : `${entry}.ts`}`,
  ),
);

export function fixImport(target: string) {
  const entry = shellEntries[target];
  return entry
    ? `Import the capability from @/shell/${entry}.`
    : "Add an entry in studio/src/motion/shell/, register its target in shellEntries, and import from @/shell/<entry>.";
}

export function listedFiles(checkout: string, file: string) {
  return readFileSync(path.join(checkout, file), "utf8").split(/\r?\n/).filter(Boolean);
}

export function occurrences(rows: string[]) {
  const counts = new Map<string, number>();
  for (const row of rows) counts.set(row, (counts.get(row) ?? 0) + 1);
  return counts;
}

export function consume(counts: Map<string, number>, key: string) {
  const count = counts.get(key);
  if (!count) return false;
  counts.set(key, count - 1);
  return true;
}
