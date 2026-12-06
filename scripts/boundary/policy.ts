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
  "studio/src/motion/AccountOfferBadge.tsx": "billingBadge",
  "studio/src/motion/AccountSettings.tsx": "session",
  "studio/src/motion/ApplicationChrome.tsx": "applicationChrome",
  "studio/src/motion/DesktopUpdatePrompt.tsx": "frameNotices",
  "studio/src/motion/DiagnosticExport.tsx": "diagnosticExport",
  "studio/src/motion/EntitlementModalHost.tsx": "billing",
  "studio/src/motion/EntitlementTouchpointCards.tsx": "billingCards",
  "studio/src/motion/GitHubLink.tsx": "githubLink",
  "studio/src/motion/ModelEditor.tsx": "modelEditor",
  "studio/src/motion/ModelSettings.tsx": "modelSettings",
  "studio/src/motion/ProviderSetupNotice.tsx": "modelSetup",
  "studio/src/motion/authRecovery.tsx": "frameNotices",
  "studio/src/motion/googleOneTap.tsx": "frameNotices",
  "studio/src/motion/settingsPrimitives.tsx": "settings",
  "studio/src/motion/tracking.ts": "tracking",
  "studio/src/motion/useProviderDirectory.ts": "modelDirectory",
  "studio/src/styles/shellPrimitives.css": "theme.css",
  "studio/src/utils/platformHost.ts": "host",
};
export const interfaces = new Set([
  "studio/src/motion/i18n/importLocaleChunk.ts",
  "studio/src/motion/i18n/messages.ts",
  "studio/src/motion/runtime/authRecoveryStore.ts",
  ...Object.values(shellEntries).map(
    (entry) => `studio/src/motion/shell/${entry.endsWith(".css") ? entry : `${entry}.ts`}`,
  ),
]);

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
