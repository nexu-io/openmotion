import { readFileSync } from "node:fs";
import path from "node:path";

export const shellInventory = "scripts/boundary/shell-files.txt";
export const nonProductInventory = "scripts/boundary/non-product-sources.txt";
export const baselineFile = "scripts/boundary/shell-import-baseline.tsv";
export const testPattern =
  /\.(?:test|spec)\.|\/(?:__tests__|__fixtures__)\/|\/test-setup\.ts$|(?:Test(?:Harness|Mocks|Helpers)|testHelpers)\.tsx?$|\/webmcpTestUtils\.ts$/;
export const shellEntries: Record<string, string> = {
  "studio/src/i18n/I18n.tsx": "i18n",
  "studio/src/i18n/localePreference.ts": "i18n",
  "studio/src/i18n/messages.ts": "i18n",
  "studio/src/motion/reporting.ts": "reporting",
  "studio/src/motion/tracking.ts": "tracking",
};
export const interfaces = new Set(
  Object.values(shellEntries).map((entry) => `studio/src/motion/shell/${entry}.ts`),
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
