import { existsSync, readFileSync, realpathSync } from "node:fs";
import path from "node:path";

export const shellInventory = "scripts/boundary/shell-files.txt";
export const shellMovesFile = "scripts/boundary/shell-moves.txt";
export const nonProductInventory = "scripts/boundary/non-product-sources.txt";
export const baselineFile = "scripts/boundary/shell-import-baseline.tsv";
export const motionPackageGraphBaselineFile = "scripts/boundary/motion-package-graph-baseline.txt";
export const testPattern =
  /\.(?:test|spec)\.|\/(?:__tests__|__fixtures__)\/|\/test-setup\.ts$|(?:Test(?:Harness|Mocks|Helpers)|testHelpers)\.tsx?$|\/webmcpTestUtils\.ts$/;
export const shellEntries: Record<string, string> = {
  "studio/src/legacy-shell/chrome/ApplicationChrome.tsx": "applicationChrome",
  "studio/src/legacy-shell/i18n/I18n.tsx": "i18n",
  "studio/src/legacy-shell/i18n/localePreference.ts": "i18n",
  "studio/src/legacy-shell/settings/ModelEditor.tsx": "modelEditor",
  "studio/src/legacy-shell/settings/useProviderDirectory.ts": "modelDirectory",
  "studio/src/legacy-shell/shellPrimitives.css": "theme.css",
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

export function relativeModulePath(root: string, paths: Map<string, string>, id: string) {
  const file = id.split(/[?#]/, 1)[0];
  if (!path.isAbsolute(file)) return id;
  let result = paths.get(file);
  if (result === undefined) {
    result = path
      .relative(root, existsSync(file) ? realpathSync.native(file) : file)
      .split(path.sep)
      .join("/");
    paths.set(file, result);
  }
  return result;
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
