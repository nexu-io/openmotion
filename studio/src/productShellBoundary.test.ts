import { execFileSync } from "node:child_process";
import { existsSync, readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { collectModuleReferences, resolveStudioModule } from "./shellBoundaryTestHelpers";

const studioDir = path.resolve(import.meta.dirname, "..");
const repository = path.resolve(studioDir, "..");
const shellInventory = "scripts/boundary/shell-files.txt";
const nonProductInventory = "scripts/boundary/non-product-sources.txt";
const baselineFile = "scripts/boundary/shell-import-baseline.tsv";
const sourcePattern = /\.(?:[cm]?[jt]sx?|css)$/;
const testPattern =
  /\.(?:test|spec)\.|\/(?:__tests__|__fixtures__)\/|\/test-setup\.ts$|(?:Test(?:Harness|Mocks|Helpers)|testHelpers)\.tsx?$|\/webmcpTestUtils\.ts$/;
const shellEntries: Record<string, string> = {
  "studio/src/i18n/I18n.tsx": "i18n",
  "studio/src/i18n/localePreference.ts": "i18n",
  "studio/src/i18n/messages.ts": "i18n",
  "studio/src/motion/reporting.ts": "reporting",
  "studio/src/motion/tracking.ts": "tracking",
};
const interfaces = new Set(
  Object.values(shellEntries).map((entry) => `studio/src/motion/shell/${entry}.ts`),
);

function git(...args: string[]) {
  return execFileSync("git", args, {
    cwd: repository,
    encoding: "utf8",
    stdio: ["ignore", "pipe", "pipe"],
  });
}

function lines(text: string) {
  return text.split(/\r?\n/).filter(Boolean);
}

function previousLists(file: string) {
  // The Studio PR job checks out a merge commit whose first parent is the PR base.
  const references = new Set([
    ...lines(git("rev-list", "--first-parent", "-2", "HEAD")),
    ...lines(git("for-each-ref", "--format=%(objectname)", "refs/remotes/origin/pilot/mfe")),
  ]);
  return [...references].flatMap((ref) =>
    git("ls-tree", "--name-only", "-r", ref, "--", file).trim()
      ? [lines(git("show", `${ref}:${file}`))]
      : [],
  );
}

function listedFiles(file: string) {
  return lines(readFileSync(path.join(repository, file), "utf8"));
}

function occurrences(rows: string[]) {
  const counts = new Map<string, number>();
  for (const row of rows) counts.set(row, (counts.get(row) ?? 0) + 1);
  return counts;
}

function consume(counts: Map<string, number>, key: string) {
  const count = counts.get(key);
  if (!count) return false;
  counts.set(key, count - 1);
  return true;
}

function fixImport(target: string) {
  const entry = shellEntries[target];
  return entry
    ? `Import the capability from @/shell/${entry}.`
    : "Add an entry in studio/src/motion/shell/, register its target in shellEntries, and import from @/shell/<entry>.";
}

describe("Studio product shell boundary", () => {
  const files = new Set(
    git("ls-files", "-z", "--cached", "--others", "--exclude-standard", "--", "studio/src/")
      .split("\0")
      .filter((file) => file && existsSync(path.join(repository, file))),
  );
  const shellFiles = new Set(listedFiles(shellInventory));
  const nonProductFiles = new Set(listedFiles(nonProductInventory));
  const baseline = listedFiles(baselineFile);

  it("keeps the shell inventory complete", () => {
    const removed = previousLists(shellInventory)
      .flat()
      .filter((file) => files.has(file) && !shellFiles.has(file));
    const missing = [...shellFiles].filter((file) => !files.has(file));
    expect(
      [...new Set(removed)],
      `Restore these existing shell files in ${shellInventory}. Additions require platform owner approval.`,
    ).toEqual([]);
    expect(
      missing,
      `Remove deleted files from ${shellInventory} or list their new paths with platform owner approval.`,
    ).toEqual([]);
  });

  it("only shrinks the direct-import baseline", () => {
    const added = new Set<string>();
    for (const previous of previousLists(baselineFile)) {
      const remaining = occurrences(previous);
      for (const row of baseline) {
        if (!consume(remaining, row)) added.add(row);
      }
    }
    expect(
      [...added],
      `Remove added entries from ${baselineFile} and migrate the corresponding imports to @/shell/.`,
    ).toEqual([]);
  });

  it("routes new product imports through the shell interface", () => {
    const remaining = occurrences(baseline);
    const violations: string[] = [];
    for (const file of files) {
      if (!sourcePattern.test(file) || testPattern.test(file)) continue;
      if (shellFiles.has(file) || nonProductFiles.has(file) || interfaces.has(file)) continue;
      const source = path.join(repository, file);
      for (const { specifier, line } of collectModuleReferences(source)) {
        const resolved = resolveStudioModule(studioDir, source, specifier);
        if (!resolved) continue;
        const target = path.relative(repository, resolved).split(path.sep).join("/");
        if (shellFiles.has(target) && !consume(remaining, `${file}\t${target}`)) {
          violations.push(`${file}:${line} imports ${target}. ${fixImport(target)}`);
        }
      }
    }
    expect(violations, "Route direct shell imports through the shell interface.").toEqual([]);
    const stale = [...remaining].filter(([, count]) => count > 0);
    expect(stale, `Remove the unused occurrences from ${baselineFile}.`).toEqual([]);
  });

  it("limits size.ignore to the permanent whitelist", () => {
    const config = JSON.parse(readFileSync(path.join(repository, ".harness/config.json"), "utf8"));
    expect(
      Array.isArray(config.size?.ignore) ? [...config.size.ignore].sort() : config.size?.ignore,
      "Set .harness/config.json size.ignore to exactly the permanent whitelist.",
    ).toEqual(["**/vendor/**", "library/**", "template-library/**", "templates/**"]);
  });

  // Add the Motion CSS custom property count ratchet in this suite.
});
