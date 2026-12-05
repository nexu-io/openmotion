import { execFileSync } from "node:child_process";
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  realpathSync,
  renameSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from "node:fs";
import os from "node:os";
import path from "node:path";
import { describe, expect, it, type TestContext, vi } from "vitest";
import { collectModuleReferences, createStudioModuleResolver } from "./shellBoundaryTestHelpers";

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

function runGit(args: string[], cwd = repository) {
  return execFileSync("git", args, {
    cwd,
    encoding: "utf8",
    stdio: ["ignore", "pipe", "pipe"],
  });
}

function git(...args: string[]) {
  return runGit(args);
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
      ? [{ ref, rows: lines(git("show", `${ref}:${file}`)) }]
      : [],
  );
}

function renamedShellPaths(
  checkout: string,
  history: ReturnType<typeof previousLists>,
  files: Set<string>,
  shellFiles: Set<string>,
) {
  const missing = history
    .map(({ ref, rows }) => ({ ref, removed: new Set(rows.filter((file) => !files.has(file))) }))
    .filter(({ removed }) => removed.size > 0);
  if (!missing.length) return [];

  const temporary = mkdtempSync(path.join(os.tmpdir(), "studio-shell-inventory-"));
  vi.stubEnv("GIT_INDEX_FILE", path.join(temporary, "index"));
  try {
    runGit(["read-tree", "HEAD"], checkout);
    // Git's rename detection needs untracked destinations in the index.
    runGit(["add", "--intent-to-add", "--all", "--", "studio/src/"], checkout);
    const moves = new Set<string>();
    for (const { ref, removed } of missing) {
      const records = runGit(
        [
          "diff",
          "--no-ext-diff",
          "--find-renames",
          "--diff-filter=R",
          "--name-status",
          "-z",
          ref,
          "--",
          "studio/src/",
        ],
        checkout,
      ).split("\0");
      for (let index = 0; index + 2 < records.length; index += 3) {
        const [, from, to] = records.slice(index, index + 3);
        if (removed.has(from) && !shellFiles.has(to)) moves.add(`${from} -> ${to}`);
      }
    }
    return [...moves];
  } finally {
    vi.unstubAllEnvs();
    rmSync(temporary, { recursive: true, force: true });
  }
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

let studioResolver: ReturnType<typeof createStudioModuleResolver> | undefined;

function getStudioResolver() {
  return (studioResolver ??= createStudioModuleResolver(studioDir));
}

async function scanProductImports(
  checkout: string,
  files: Set<string>,
  shellFiles: Set<string>,
  nonProductFiles: Set<string>,
  baseline: string[],
) {
  const resolve = await getStudioResolver();
  const realCheckout = realpathSync.native(checkout);
  const canonicalShellPaths = new Map(
    [...shellFiles]
      .filter((file) => files.has(file))
      .map((file) => [realpathSync.native(path.join(checkout, file)), file]),
  );
  const remaining = occurrences(baseline);
  const violations: string[] = [];
  for (const file of files) {
    if (!sourcePattern.test(file) || testPattern.test(file)) continue;
    if (shellFiles.has(file) || nonProductFiles.has(file) || interfaces.has(file)) continue;
    const source = path.join(checkout, file);
    for (const reference of collectModuleReferences(source)) {
      for (const resolved of await resolve(source, reference)) {
        const target = canonicalShellPaths.get(resolved);
        const location = `${file}:${reference.line}`;
        if (target && !consume(remaining, `${file}\t${target}`)) {
          violations.push(`${location} imports ${target}. ${fixImport(target)}`);
        }
        const relative = path.relative(realCheckout, resolved).split(path.sep).join("/");
        if (relative.startsWith("studio/src/") && testPattern.test(relative)) {
          violations.push(
            `${location} imports test-only module ${relative}. Move shared code to a product module.`,
          );
        }
      }
    }
  }
  const stale = [...remaining].filter(([, count]) => count > 0);
  return { violations, stale };
}

describe("Studio product shell boundary", () => {
  const files = new Set(
    git("ls-files", "-z", "--cached", "--others", "--exclude-standard", "--", "studio/src/")
      .split("\0")
      .filter((file) => file && existsSync(path.join(repository, file))),
  );
  const shellRows = listedFiles(shellInventory);
  const shellFiles = new Set(shellRows);
  const nonProductFiles = new Set(listedFiles(nonProductInventory));
  const baseline = listedFiles(baselineFile);

  it("keeps the shell inventory complete", () => {
    const history = previousLists(shellInventory);
    const duplicates = [...occurrences(shellRows)].filter(([, count]) => count > 1);
    expect(duplicates, `Remove duplicate paths from ${shellInventory}.`).toEqual([]);

    const removed = history
      .flatMap(({ rows }) => rows)
      .filter((file) => files.has(file) && !shellFiles.has(file));
    expect(
      renamedShellPaths(repository, history, files, shellFiles),
      `List the new paths in ${shellInventory}. Shell inventory moves require platform owner approval.`,
    ).toEqual([]);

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
    for (const { rows } of previousLists(baselineFile)) {
      const remaining = occurrences(rows);
      for (const row of baseline) {
        if (!consume(remaining, row)) added.add(row);
      }
    }
    expect(
      [...added],
      `Remove added entries from ${baselineFile} and migrate the corresponding imports to @/shell/.`,
    ).toEqual([]);
  });

  it("routes new product imports through the shell interface", async () => {
    const { violations, stale } = await scanProductImports(
      repository,
      files,
      shellFiles,
      nonProductFiles,
      baseline,
    );
    expect(violations, "Route direct shell imports through the shell interface.").toEqual([]);
    expect(stale, `Remove the unused occurrences from ${baselineFile}.`).toEqual([]);
  });

  it("limits size.ignore to the permanent whitelist", () => {
    const config = JSON.parse(readFileSync(path.join(repository, ".harness/config.json"), "utf8"));
    expect(
      Array.isArray(config.size?.ignore) ? [...config.size.ignore].sort() : config.size?.ignore,
      "Set .harness/config.json size.ignore to exactly the permanent whitelist.",
    ).toEqual(["**/vendor/**", "library/**", "template-library/**", "templates/**"]);
  });

  it.todo("keeps the Motion CSS custom property count from increasing");
});

function fixtureCheckout({ onTestFinished }: TestContext) {
  const checkout = mkdtempSync(path.join(os.tmpdir(), "studio-shell-test-"));
  onTestFinished(() => rmSync(checkout, { recursive: true, force: true }));
  mkdirSync(path.join(checkout, "studio/src"), { recursive: true });
  return checkout;
}

describe("Studio product shell boundary regressions", () => {
  it("uses Studio aliases, extensions, and filesystem casing", async () => {
    const resolve = await getStudioResolver();
    const from = path.join(studioDir, "src/motion/MotionStudioHost.tsx");
    const cases = [
      ["../i18n/settings-ui", "src/i18n/settings-ui.json"],
      ["../i18n/messages.js", "src/i18n/messages.ts"],
      ["open-design-ui/../../studio/src/i18n/messages", "src/i18n/messages.ts"],
      ["@/shell/i18n", "src/motion/shell/i18n.ts"],
    ];
    if (existsSync(path.join(studioDir, "src/motion/COMMUNITY-DISCORD.svg"))) {
      cases.push(["./COMMUNITY-DISCORD.svg?raw", "src/motion/community-discord.svg"]);
    }
    for (const [specifier, target] of cases) {
      expect(await resolve(from, { kind: "module", specifier, line: 1 }), specifier).toEqual([
        realpathSync.native(path.join(studioDir, target)),
      ]);
    }
  });

  it("matches a symlink to the asset's inventory path", async (context) => {
    const checkout = fixtureCheckout(context);
    const asset = realpathSync.native(path.join(studioDir, "src/motion/community-discord.svg"));
    try {
      symlinkSync(asset, path.join(checkout, "studio/src/link.svg"));
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code === "EPERM") {
        context.skip("The filesystem does not permit creating symlinks");
      }
      throw error;
    }
    const resolve = await getStudioResolver();
    const from = path.join(checkout, "studio/src/main.ts");
    expect(await resolve(from, { kind: "module", specifier: "./link.svg?raw", line: 1 })).toEqual([
      asset,
    ]);
  });

  it("checks CSS declaration URLs alongside stylesheet imports", async (context) => {
    const checkout = fixtureCheckout(context);
    const css = "studio/src/product.css";
    const shellAsset = "studio/src/shell.svg";
    const productAsset = "studio/src/product.svg";
    for (const file of [shellAsset, productAsset])
      writeFileSync(path.join(checkout, file), "<svg/>");
    writeFileSync(
      path.join(checkout, css),
      [
        ".shell { background: url('./shell.svg'); }",
        ".product { background: url(product.svg); }",
        ".external { background: url(https://example.invalid/shell.svg); }",
      ].join("\n"),
    );
    const { violations } = await scanProductImports(
      checkout,
      new Set([css, shellAsset, productAsset]),
      new Set([shellAsset]),
      new Set(),
      [],
    );
    expect(violations).toEqual([
      `studio/src/product.css:1 imports ${shellAsset}. ${fixImport(shellAsset)}`,
    ]);
  });

  it("checks static asset globs, URL constructors and constant imports", async (context) => {
    const checkout = fixtureCheckout(context);
    const product = "studio/src/product.ts";
    const shellAsset = "studio/src/shell.svg";
    writeFileSync(path.join(checkout, shellAsset), "<svg/>");
    writeFileSync(
      path.join(checkout, product),
      [
        'export const assets = import.meta.glob("./shell*.svg", { query: "?raw", eager: true });',
        'export const url = new URL("./shell.svg", import.meta.url);',
        'const name = "./shell.svg?raw"; export const load = () => import(name);',
        'export const concatenate = () => import("./shell" + ".svg?raw");',
        'export const excluded = import.meta.glob(["./*.svg", "!./shell.svg"]);',
      ].join("\n"),
    );
    const { violations } = await scanProductImports(
      checkout,
      new Set([product, shellAsset]),
      new Set([shellAsset]),
      new Set(),
      [],
    );
    expect(violations).toEqual(
      [1, 2, 3, 4].map(
        (line) => `${product}:${line} imports ${shellAsset}. ${fixImport(shellAsset)}`,
      ),
    );
  });

  it("allows standalone tests and rejects a product re-export from one", async (context) => {
    const checkout = fixtureCheckout(context);
    const product = "studio/src/product.ts";
    const testFile = "studio/src/product.test.ts";
    const shell = "studio/src/shell.ts";
    writeFileSync(path.join(checkout, shell), "export const shell = true;");
    writeFileSync(path.join(checkout, testFile), 'export { shell } from "./shell";');
    const files = new Set([testFile, shell]);
    const shellFiles = new Set([shell]);
    expect(await scanProductImports(checkout, files, shellFiles, new Set(), [])).toEqual({
      violations: [],
      stale: [],
    });
    files.add(product);
    writeFileSync(path.join(checkout, product), 'export { shell } from "./product.test";');
    const { violations } = await scanProductImports(checkout, files, shellFiles, new Set(), []);
    expect(violations).toEqual([
      `${product}:1 imports test-only module ${testFile}. Move shared code to a product module.`,
    ]);
  });

  it("distinguishes local require bindings from module loads", async (context) => {
    const checkout = fixtureCheckout(context);
    const file = path.join(checkout, "studio/src/product.ts");
    writeFileSync(
      file,
      [
        'export function label(require: (value: string) => string) { return require("./shell"); }',
        'export const load = () => require("./shell");',
        'import { named } from "./formatter";',
        'export function format() { const require = named; return require("./shell"); }',
      ].join("\n"),
    );
    expect(collectModuleReferences(file)).toEqual([
      { kind: "module", specifier: "./shell", line: 2 },
      { kind: "module", specifier: "./formatter", line: 3 },
    ]);
  });

  it("requires moved shell paths in the inventory and permits deletions", (context) => {
    const checkout = fixtureCheckout(context);
    const before = "studio/src/old.svg";
    const after = "studio/src/moved.svg";
    runGit(["init", "-q"], checkout);
    writeFileSync(path.join(checkout, before), "<svg/>");
    runGit(["add", before], checkout);
    const tree = runGit(["write-tree"], checkout).trim();
    const ref = runGit(
      [
        "-c",
        "user.name=Fixture",
        "-c",
        "user.email=fixture@example.invalid",
        "commit-tree",
        tree,
        "-m",
        "Shell inventory fixture",
      ],
      checkout,
    ).trim();
    runGit(["update-ref", "HEAD", ref], checkout);
    const history = [{ ref, rows: [before] }];

    renameSync(path.join(checkout, before), path.join(checkout, after));
    expect(renamedShellPaths(checkout, history, new Set([after]), new Set())).toEqual([
      `${before} -> ${after}`,
    ]);
    expect(renamedShellPaths(checkout, history, new Set([after]), new Set([after]))).toEqual([]);
    expect(runGit(["status", "--porcelain"], checkout)).toBe(` D ${before}\n?? ${after}\n`);

    rmSync(path.join(checkout, after));
    expect(renamedShellPaths(checkout, history, new Set(), new Set())).toEqual([]);
  });
});
