import { isUtf8 } from "node:buffer";
import { execFileSync } from "node:child_process";
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  readdirSync,
  realpathSync,
  rmSync,
  statSync,
  symlinkSync,
  writeFileSync,
} from "node:fs";
import os from "node:os";
import path from "node:path";
import { describe, expect, it, type TestContext } from "vitest";
import { resolvedModuleSites, studioModuleResolver } from "../../scripts/boundary/references";
import { publicI18nId } from "../vite-i18n-plugin";
import { isCSSRequest, resolveConfig } from "vite";

import {
  baselineFile,
  shellInventory,
  nonProductInventory,
  interfaces,
  testPattern,
  consume,
  occurrences,
  fixImport,
  listedFiles,
} from "../../scripts/boundary/policy";
import { inventoryProblems } from "../../scripts/boundary/inventory";

const studioDir = path.resolve(import.meta.dirname, "..");
const repository = path.resolve(studioDir, "..");
const sourcePattern = /\.(?:[cm]?[jt]sx?|css)$/;

const motionTokenBaselineFile = "scripts/boundary/motion-token-baseline.json";
const motionTokenContentPattern = /\.(?:html?|json|md|svg)$/;
const motionTokenTestPattern = /\.test\.tsx?$/;
const gameCatalogs = new Set([
  "studio/src/i18n/game-studio-ui.json",
  "studio/src/i18n/opengame-stage1-ui.json",
]);

function git(...args: string[]) {
  return execFileSync("git", args, {
    cwd: repository,
    encoding: "utf8",
    stdio: ["ignore", "pipe", "pipe"],
  });
}

let studioResolver: Promise<ReturnType<typeof studioModuleResolver>> | undefined;

function getStudioResolver() {
  return (studioResolver ??= resolveConfig(
    { configFile: path.join(studioDir, "vite.config.ts"), logLevel: "silent" },
    "build",
    "production",
    "production",
  ).then(studioModuleResolver));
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
      .filter((file) => existsSync(path.join(checkout, file)))
      .map((file) => [realpathSync.native(path.join(checkout, file)), file]),
  );
  const remaining = occurrences(baseline);
  const violations: string[] = [];
  for (const file of files) {
    if (!sourcePattern.test(file) || testPattern.test(file)) continue;
    if (shellFiles.has(file) || nonProductFiles.has(file) || interfaces.has(file)) continue;
    const source = path.join(checkout, file);
    if (!statSync(source).isFile()) continue;
    for (const reference of await resolvedModuleSites(source, resolve)) {
      for (const resolved of reference.targets) {
        const target = canonicalShellPaths.get(resolved);
        const virtual = publicI18nId(resolved);
        const location = `${file}:${reference.line}`;
        if (virtual) {
          violations.push(
            `${location} imports ${virtual}. Import the capability from @/shell/i18n.`,
          );
          continue;
        }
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

function checkSizeIgnore(json: string) {
  const ignore = JSON.parse(json).size?.ignore;
  expect(
    Array.isArray(ignore) ? [...ignore].sort() : ignore,
    "Set .harness/config.json size.ignore to exactly the permanent whitelist.",
  ).toEqual(["**/vendor/**", "library/**", "template-library/**", "templates/**"]);
}

function lines(text: string) {
  return text.split(/\r?\n/).filter(Boolean);
}

function previousFileContents(file: string) {
  // The Studio PR job checks out a merge commit whose first parent is the PR base.
  const references = new Set([
    ...lines(git("rev-list", "--first-parent", "-2", "HEAD")),
    ...lines(git("for-each-ref", "--format=%(objectname)", "refs/remotes/origin/pilot/mfe")),
  ]);
  return [...references].flatMap((ref) =>
    git("ls-tree", "--name-only", "-r", ref, "--", file).trim()
      ? [git("show", `${ref}:${file}`)]
      : [],
  );
}

function listedFiles(file: string) {
  return lines(readFileSync(path.join(repository, file), "utf8"));
}

function motionTokenBaselineCount(contents: string) {
  const count: unknown = JSON.parse(contents);
  if (typeof count !== "number" || !Number.isSafeInteger(count) || count < 0) {
    throw new Error(`Set ${motionTokenBaselineFile} to a non-negative integer.`);
  }
  return count;
}

function* motionTokenReferences(
  root: string,
  files: Iterable<string>,
  shellFiles: ReadonlySet<string>,
) {
  const scanned = new Set<string>();
  const directories = new Set<string>();

  function* references(file: string): Generator<string> {
    if (shellFiles.has(file)) return;
    if (file.startsWith("studio/src/motion/game/") || gameCatalogs.has(file)) return;

    const absolutePath = path.join(root, file);
    const stat = statSync(absolutePath, { throwIfNoEntry: false });
    if (!stat) return;

    const target = realpathSync(absolutePath);
    if (stat.isDirectory()) {
      if (directories.has(target)) return;
      directories.add(target);
      for (const entry of readdirSync(target)) yield* references(`${file}/${entry}`);
      directories.delete(target);
      return;
    }
    if (!stat.isFile() || motionTokenTestPattern.test(file) || scanned.has(target)) return;

    const content = readFileSync(target);
    const sourceFile = [file, target].some(
      (name) =>
        sourcePattern.test(name) || motionTokenContentPattern.test(name) || isCSSRequest(name),
    );
    if (
      !sourceFile &&
      content.includes(0) &&
      (!isUtf8(content) || (file.endsWith(".bin") && content[0] === 0))
    ) {
      return;
    }

    scanned.add(target);
    for (const [, name] of content.toString("utf8").matchAll(/var\((--motion-[a-zA-Z0-9-]+)/g)) {
      yield name;
    }
  }

  for (const file of files) yield* references(file);
}

describe("Studio product shell boundary", () => {
  const files = new Set(
    git("ls-files", "-z", "--cached", "--others", "--exclude-standard", "--", "studio/src/")
      .split("\0")
      .filter((file) => file && existsSync(path.join(repository, file))),
  );
  const shellRows = listedFiles(repository, shellInventory);
  const shellFiles = new Set(shellRows);
  const nonProductFiles = new Set(listedFiles(repository, nonProductInventory));
  const baseline = listedFiles(repository, baselineFile);

  it("keeps the shell inventory complete and only shrinks recorded imports", () => {
    expect(inventoryProblems(repository)).toEqual([]);
  }, 30_000);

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
  }, 30_000);

  it("limits size.ignore to the permanent whitelist", () => {
    checkSizeIgnore(readFileSync(path.join(repository, ".harness/config.json"), "utf8"));
  });

  it("keeps legacy Motion token references from increasing", () => {
    const baselineCount = motionTokenBaselineCount(
      readFileSync(path.join(repository, motionTokenBaselineFile), "utf8"),
    );
    const previousCounts =
      previousFileContents(motionTokenBaselineFile).map(motionTokenBaselineCount);
    const limit = Math.min(baselineCount, ...previousCounts);
    expect(
      baselineCount,
      `The baseline in ${motionTokenBaselineFile} can only decrease. Restore it to ${limit} or fewer references.`,
    ).toBeLessThanOrEqual(limit);

    const currentCount = [...motionTokenReferences(repository, files, shellFiles)].length;
    expect(
      currentCount,
      `Legacy Motion token references increased from ${baselineCount} to ${currentCount}. Remove the added references.`,
    ).toBeLessThanOrEqual(baselineCount);
    if (currentCount < baselineCount) {
      process.stderr.write(
        `Legacy Motion token references decreased from ${baselineCount} to ${currentCount}. Tighten ${motionTokenBaselineFile} to ${currentCount}.\n`,
      );
    }
  });

  it.todo("reads the platform motion-token-aliases.css and verifies referenced names");
});

function fixtureCheckout({ onTestFinished }: TestContext) {
  const checkout = mkdtempSync(path.join(os.tmpdir(), "studio-shell-test-"));
  onTestFinished(() => rmSync(checkout, { recursive: true, force: true }));
  mkdirSync(path.join(checkout, "studio/src"), { recursive: true });
  return checkout;
}

describe("Studio product shell boundary regressions", () => {
  it.for(["virtual:openmotion-i18n/meta", "virtual:openmotion-i18n/locale/ja"])(
    "reports the private translation module %s in product source",
    async (id, context) => {
      const checkout = fixtureCheckout(context);
      const file = "studio/src/product.ts";
      writeFileSync(path.join(checkout, file), `import("${id}")`);
      const result = await scanProductImports(checkout, new Set([file]), new Set(), new Set(), []);
      expect(result.violations).toEqual([
        `${file}:1 imports ${id}. Import the capability from @/shell/i18n.`,
      ]);
    },
  );

  it.for([
    ["nonnull", "import(target!)"],
    ["assertion", "import(<string>target)"],
    ["template", "import(`./${part}`)"],
    ["conditional", 'import(location.hash ? "./shell" : "./product")'],
    ["same-target-branches", 'import(location.hash ? "./shell" : target)'],
  ])("counts the independent source site for %s", async ([, expression], context) => {
    const checkout = fixtureCheckout(context);
    const file = "studio/src/product.ts";
    const shell = "studio/src/shell.ts";
    writeFileSync(path.join(checkout, shell), "");
    writeFileSync(
      path.join(checkout, file),
      [
        'import type { T } from "./shell";',
        'const part = "shell", target = "./shell";',
        expression,
      ].join("\n"),
    );
    const { violations } = await scanProductImports(
      checkout,
      new Set([file]),
      new Set([shell]),
      new Set(),
      [file + "\t" + shell],
    );
    expect(violations).toEqual([`${file}:3 imports ${shell}. ${fixImport(shell)}`]);
  });

  it.for(["type", "typeof", "require", "shadow-require", "css-upper-url"])(
    "checks the source-only case %s",
    async (name, context) => {
      const checkout = fixtureCheckout(context);
      const shell = name === "css-upper-url" ? "studio/src/shell.svg" : "studio/src/shell.ts";
      writeFileSync(path.join(checkout, shell), "");
      const snippets: Record<string, string> = {
        type: 'import type { Locale } from "./shell";',
        typeof: 'export type L = import("./shell").Locale;',
        require: 'export const load = () => require("./shell");',
        "shadow-require":
          'export function label(require: (s: string) => string) { return require("./shell"); }',
        "css-upper-url": '.p { background: URL("./shell.svg"); }',
      };
      const file = "studio/src/product." + (name === "css-upper-url" ? "css" : "ts");
      writeFileSync(path.join(checkout, file), snippets[name]);
      const { violations } = await scanProductImports(
        checkout,
        new Set([file, shell]),
        new Set([shell]),
        new Set(),
        [],
      );
      expect(violations).toEqual(
        name === "shadow-require" ? [] : [`${file}:1 imports ${shell}. ${fixImport(shell)}`],
      );
    },
  );

  it.for(["reorder", "duplicate", "space", "extra", "missing", "layout"])(
    "checks size-%s",
    (name) => {
      const original = JSON.parse(
        readFileSync(path.join(repository, ".harness/config.json"), "utf8"),
      );
      const patterns: string[] = original.size.ignore;
      const variants: Record<string, string[]> = {
        reorder: [...patterns].reverse(),
        duplicate: [...patterns, patterns[0]],
        space: [patterns[0] + " ", ...patterns.slice(1)],
        extra: [...patterns, "studio/**"],
        missing: patterns.slice(1),
        layout: patterns,
      };
      original.size.ignore = variants[name];
      const check = () =>
        checkSizeIgnore(JSON.stringify(original, null, name === "layout" ? 4 : 0));
      if (name === "reorder" || name === "layout") check();
      else expect(check).toThrow("exactly the permanent whitelist");
    },
  );

  it("matches a symlink to the asset's inventory path", async (context) => {
    const checkout = fixtureCheckout(context);
    const asset = path.join(realpathSync.native(checkout), "studio/src/inventory.svg");
    writeFileSync(asset, "<svg/>");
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
    expect(await resolve(from, { kind: "module", specifier: "./link.svg?raw" })).toEqual([asset]);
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
    const references = await resolvedModuleSites(file, async (_from, ref) =>
      ref.kind === "module" ? [ref.specifier] : [],
    );
    expect(references.map(({ line, targets }) => [line, ...targets])).toEqual([
      [2, "./shell"],
      [3, "./formatter"],
    ]);
  });
});

describe("Legacy Motion token source selection", () => {
  it.each([
    { file: "real.pcss", source: ".a{color:var(--motion-a)}", expected: ["--motion-a"] },
    { file: "theme.txt", source: ".b{color:var(--motion-b)}", expected: ["--motion-b"] },
    { file: "toolbar.spec.css", source: ".c{color:var(--motion-c)}", expected: ["--motion-c"] },
    { file: "toolbar.test.ts", source: 'const color = "var(--motion-a)";', expected: [] },
    { file: "toolbar.test.tsx", source: 'const color = "var(--motion-a)";', expected: [] },
    { file: "image.bin", source: "\0var(--motion-a)", expected: [] },
    {
      file: "theme.css",
      source: "/* banner\0 */ .visible{color:var(--motion-nul)}\n",
      expected: ["--motion-nul"],
    },
    {
      file: "late.css",
      source: `.visible{color:var(--motion-late)}\n/*${"x".repeat(65536)}\0*/\n`,
      expected: ["--motion-late"],
    },
    {
      file: "image.dat",
      source: Buffer.from("\x89PNG\r\n\x00.x{color:var(--motion-ok)}", "latin1"),
      expected: [],
    },
  ])("selects the expected references in $file", ({ file, source, expected }) => {
    const root = mkdtempSync(path.join(os.tmpdir(), "motion-token-sources-"));
    try {
      const relativePath = `studio/src/motion/${file}`;
      const absolutePath = path.join(root, relativePath);
      mkdirSync(path.dirname(absolutePath), { recursive: true });
      writeFileSync(absolutePath, source);

      expect([...motionTokenReferences(root, [relativePath], new Set())]).toEqual(expected);
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  });

  it.each([
    {
      link: "shared",
      target: "studio/src/motion/styles",
      source: ".visible{color:blue}",
      expected: [],
    },
    {
      link: "shared.css",
      target: "studio/src/motion/styles",
      source: ".visible{color:var(--motion-linked)}",
      expected: ["--motion-linked"],
    },
    {
      link: "shared",
      target: "studio/styles",
      source: ".visible{color:var(--motion-linked)}",
      expected: ["--motion-linked"],
    },
    {
      link: "shared.test.ts",
      target: "studio/styles",
      source: ".visible{color:var(--motion-linked)}",
      expected: ["--motion-linked"],
    },
  ])("scans $target through $link once", ({ link, target, source, expected }) => {
    const root = mkdtempSync(path.join(os.tmpdir(), "motion-token-sources-"));
    try {
      const motion = "studio/src/motion";
      const alias = `${motion}/${link}`;
      const stylesheet = `${target}/base.css`;
      mkdirSync(path.join(root, target), { recursive: true });
      mkdirSync(path.join(root, motion), { recursive: true });
      writeFileSync(path.join(root, stylesheet), source);
      symlinkSync(path.relative(motion, target), path.join(root, alias), "dir");

      const files = target.startsWith(`${motion}/`) ? [alias, stylesheet] : [alias];
      expect([...motionTokenReferences(root, files, new Set())]).toEqual(expected);
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  });
});
