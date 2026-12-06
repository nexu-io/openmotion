import { execFileSync } from "node:child_process";
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  realpathSync,
  rmSync,
  statSync,
  symlinkSync,
  writeFileSync,
} from "node:fs";
import os from "node:os";
import path from "node:path";
import ts from "typescript-5";
import { describe, expect, it, vi, type TestContext } from "vitest";
import {
  checkMotionTokenCount,
  motionTokenBaselineFile,
} from "../../scripts/boundary/motion-token-references";
import { resolvedModuleSites, studioModuleResolver } from "../../scripts/boundary/references";
import { publicI18nId } from "../vite-i18n-plugin";
import { resolveConfig } from "vite";

import {
  baselineFile,
  shellInventory,
  shellMovesFile,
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

const sessionMigrationEvents = new Set(["motion:account-changed"]);
const namespacedEvent = /^(?:motion:|om:|hf-studio-)/;
const globalEventTargets = new Set(["window", "globalThis", "self", "document"]);
const globalEventMethods = new Set(["addEventListener", "removeEventListener", "dispatchEvent"]);

function eventExpression(
  input: ts.Expression | undefined,
  checker: ts.TypeChecker,
  seen = new Set<ts.Declaration>(),
): ts.Expression | undefined {
  if (!input) return undefined;
  if (
    ts.isParenthesizedExpression(input) ||
    ts.isAsExpression(input) ||
    ts.isTypeAssertionExpression(input) ||
    ts.isNonNullExpression(input) ||
    ts.isSatisfiesExpression(input)
  )
    return eventExpression(input.expression, checker, seen);
  if (!ts.isIdentifier(input) && !ts.isPropertyAccessExpression(input)) return input;
  let symbol = checker.getSymbolAtLocation(ts.isIdentifier(input) ? input : input.name);
  if (symbol && symbol.flags & ts.SymbolFlags.Alias) symbol = checker.getAliasedSymbol(symbol);
  const declaration = symbol?.valueDeclaration;
  if (!declaration || seen.has(declaration)) return undefined;
  if (
    !ts.isPropertyAssignment(declaration) &&
    !(ts.isVariableDeclaration(declaration) && declaration.parent.flags & ts.NodeFlags.Const)
  )
    return undefined;
  seen.add(declaration);
  return eventExpression(declaration.initializer, checker, seen);
}

function globalEventMethod(callee: ts.Expression, checker: ts.TypeChecker): string | undefined {
  if (ts.isIdentifier(callee)) {
    if (globalEventMethods.has(callee.text) && !checker.getSymbolAtLocation(callee))
      return callee.text;
  } else if (ts.isPropertyAccessExpression(callee) && globalEventMethods.has(callee.name.text)) {
    const receiver = callee.expression;
    if (
      ts.isIdentifier(receiver) &&
      globalEventTargets.has(receiver.text) &&
      !checker.getSymbolAtLocation(receiver)?.declarations?.length
    )
      return callee.name.text;
  }
  return undefined;
}

function windowEventSites(
  checkout: string,
  files: Iterable<string>,
  isProduct: (file: string) => boolean,
) {
  const sources = [...files].filter(
    (file) => /\.[cm]?[jt]sx?$/.test(file) && !testPattern.test(file),
  );
  const paths = new Set(sources.map((file) => path.join(checkout, file)));
  const options: ts.CompilerOptions = {
    allowJs: true,
    noLib: true,
    types: [],
    module: ts.ModuleKind.ESNext,
    moduleResolution: ts.ModuleResolutionKind.Bundler,
    moduleDetection: ts.ModuleDetectionKind.Force,
    jsx: ts.JsxEmit.Preserve,
    paths: { "@/shell/*": [path.join(checkout, "studio/src/motion/shell/*")] },
  };
  const host = ts.createCompilerHost(options);
  host.fileExists = (file) => paths.has(file);
  const program = ts.createProgram([...paths], options, host);
  const checker = program.getTypeChecker();
  const sites: string[] = [];
  for (const file of sources) {
    if (!isProduct(file)) continue;
    const source = program.getSourceFile(path.join(checkout, file))!;
    const visit = (node: ts.Node) => {
      if (ts.isCallExpression(node)) {
        const method = globalEventMethod(node.expression, checker);
        if (method) {
          let event = eventExpression(node.arguments[0], checker);
          if (method === "dispatchEvent") {
            event =
              event &&
              ts.isNewExpression(event) &&
              ts.isIdentifier(event.expression) &&
              /^(?:Custom)?Event$/.test(event.expression.text)
                ? eventExpression(event.arguments?.[0], checker)
                : undefined;
          }
          if (
            event &&
            ts.isStringLiteralLike(event) &&
            namespacedEvent.test(event.text) &&
            !sessionMigrationEvents.has(event.text)
          ) {
            const { line } = source.getLineAndCharacterOfPosition(node.getStart(source));
            sites.push(`${file}:${line + 1} ${event.text}`);
          }
        }
      }
      ts.forEachChild(node, visit);
    };
    visit(source);
  }
  return sites;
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

function previousTokenBaselines() {
  // The Studio PR job checks out a merge commit whose first parent is the PR base.
  const [head, parent] = lines(git("rev-list", "--first-parent", "-2", "HEAD"));
  const target = git(
    "for-each-ref",
    "--format=%(objectname)",
    "refs/remotes/origin/pilot/mfe",
  ).trim();
  const refs = new Set([head, target || parent].filter(Boolean));
  return [...refs].flatMap((ref) => {
    const files = lines(
      git("ls-tree", "--name-only", "-r", ref, "--", motionTokenBaselineFile, shellMovesFile),
    );
    if (!files.includes(motionTokenBaselineFile)) return [];
    return [
      {
        count: motionTokenBaselineCount(git("show", `${ref}:${motionTokenBaselineFile}`)),
        moves: files.includes(shellMovesFile) ? lines(git("show", `${ref}:${shellMovesFile}`)) : [],
      },
    ];
  });
}

function motionTokenBaselineCount(contents: string) {
  const count: unknown = JSON.parse(contents);
  if (typeof count !== "number" || !Number.isSafeInteger(count) || count < 0) {
    throw new Error(`Set ${motionTokenBaselineFile} to a non-negative integer.`);
  }
  return count;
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

  it("rejects direct product imports of the standalone storage provider", async (context) => {
    const checkout = fixtureCheckout(context);
    const product = "studio/src/template-guide/product.ts";
    const provider = "studio/src/legacy-host/storage.ts";
    for (const file of [product, provider]) {
      mkdirSync(path.dirname(path.join(checkout, file)), { recursive: true });
    }
    writeFileSync(path.join(checkout, product), 'import "../legacy-host/storage";');
    writeFileSync(path.join(checkout, provider), "export const provider = {};\n");
    const { violations } = await scanProductImports(
      checkout,
      new Set([product, provider]),
      shellFiles,
      new Set(),
      [],
    );
    expect(violations).toEqual([`${product}:1 imports ${provider}. ${fixImport(provider)}`]);
  });

  it("keeps project sidebar navigation out of the standalone application chrome", async () => {
    const sidebar = path.join(studioDir, "src/motion/navigation/WorkspaceProjectNavigation.tsx");
    const adapter = path.join(studioDir, "src/motion/shell/applicationChrome.ts");
    const chrome = path.join(studioDir, "src/motion/ApplicationChrome.tsx");
    const references = await resolvedModuleSites(sidebar, await getStudioResolver());
    expect
      .soft(references.flatMap(({ targets }) => targets))
      .not.toContain(realpathSync.native(adapter));
    expect(readFileSync(adapter, "utf8") + readFileSync(chrome, "utf8")).not.toContain(
      "WorkspaceUtilityActions",
    );
  });

  it("keeps product events off the window", () => {
    const isProduct = (file: string) =>
      !shellFiles.has(file) && !nonProductFiles.has(file) && !interfaces.has(file);
    expect(
      windowEventSites(repository, files, isProduct),
      "Publish through the shell SDK events or a private emitter instead of the window.",
    ).toEqual([]);
  });

  it("limits size.ignore to the permanent whitelist", () => {
    checkSizeIgnore(readFileSync(path.join(repository, ".harness/config.json"), "utf8"));
  });

  it("keeps legacy Motion token references from increasing", () => {
    const baselineCount = motionTokenBaselineCount(
      readFileSync(path.join(repository, motionTokenBaselineFile), "utf8"),
    );
    const previous = previousTokenBaselines();
    const moves = existsSync(path.join(repository, shellMovesFile))
      ? listedFiles(repository, shellMovesFile)
      : [];
    vi.stubEnv("NODE_ENV", "production");
    vi.stubEnv("VITEST", undefined);
    try {
      const output = execFileSync(
        process.execPath,
        ["scripts/boundary/motion-token-references.ts", "--by-file"],
        { cwd: repository, encoding: "utf8" },
      );
      const references = new Map<string, number>(JSON.parse(output));
      const count = [...references.values()].reduce((sum, references) => sum + references, 0);
      const notice = checkMotionTokenCount(count, baselineCount, previous, { moves, references });
      if (notice) process.stderr.write(notice + "\n");
    } finally {
      vi.unstubAllEnvs();
    }
  }, 60_000);

  it.todo("reads the platform motion-token-aliases.css and verifies referenced names");
});

function fixtureCheckout({ onTestFinished }: TestContext) {
  const checkout = mkdtempSync(path.join(os.tmpdir(), "studio-shell-test-"));
  onTestFinished(() => rmSync(checkout, { recursive: true, force: true }));
  mkdirSync(path.join(checkout, "studio/src"), { recursive: true });
  return checkout;
}

describe("Studio product shell boundary regressions", () => {
  const from = "studio/src/shell.ts";
  const to = "studio/src/product.ts";
  const untouched = "studio/src/untouched-shell.ts";
  const move = `${from}\t${to}`;
  const wrongPaths = [`${from}\tstudio/src/other-product.ts`, `studio/src/other-shell.ts\t${to}`];
  const unusedMoves = [
    `${untouched}\tstudio/src/untouched-product.ts`,
    "studio/src/missing-shell.ts\tstudio/src/missing-product.ts",
  ];
  const unregistered = `List the new path in ${shellInventory}: ${from} -> ${to}. Shell inventory moves require platform owner approval.`;
  const unmatched = (row: string) => `Unmatched move in ${shellMovesFile}: ${row}`;

  it.for([
    { name: "allows a registered shell rename", rows: [move], expected: [] },
    { name: "rejects an unregistered shell rename", rows: [], expected: [unregistered] },
    {
      name: "rejects a shell rename when only unrelated pairs are registered",
      rows: wrongPaths,
      expected: [unregistered, ...wrongPaths.map(unmatched)],
    },
    {
      name: "rejects unused entries alongside a registered shell rename",
      rows: [move, ...unusedMoves],
      expected: unusedMoves.map(unmatched),
    },
    {
      name: "rejects a registered shell move when git sees a deletion and addition",
      rows: [move],
      expected: [unmatched(move)],
      replace: true,
    },
    {
      name: "ignores registered shell moves already in the comparison base",
      rows: [move],
      expected: [],
      historical: true,
    },
  ])("$name", ({ rows, expected, replace, historical }, context) => {
    const checkout = fixtureCheckout(context);
    const git = (...args: string[]) => execFileSync("git", args, { cwd: checkout });
    const commitFixture = (message: string) => {
      git("add", ".");
      git(
        "-c",
        "user.name=Shell Inventory Test",
        "-c",
        "user.email=shell-test@example.com",
        "-c",
        "commit.gpgsign=false",
        "commit",
        "-qm",
        message,
      );
    };
    git("init", "-q");
    mkdirSync(path.join(checkout, "scripts/boundary"), { recursive: true });
    writeFileSync(path.join(checkout, shellInventory), `${from}\n${untouched}\n`);
    writeFileSync(path.join(checkout, baselineFile), "");
    writeFileSync(path.join(checkout, from), "export const shell = true;\n");
    writeFileSync(path.join(checkout, untouched), "export const untouched = true;\n");
    commitFixture("Add shell fixture");
    if (replace) {
      git("rm", "-q", from);
      writeFileSync(path.join(checkout, to), "function createProject() { return 42; }\n");
    } else {
      git("mv", from, to);
    }
    writeFileSync(path.join(checkout, shellInventory), `${untouched}\n`);
    writeFileSync(path.join(checkout, shellMovesFile), rows.join("\n"));
    if (historical) {
      commitFixture("Register shell move");
      git("update-ref", "refs/remotes/origin/pilot/mfe", "HEAD");
      git("rm", "-q", to);
      commitFixture("Remove the former shell file");
    }
    expect(inventoryProblems(checkout)).toEqual(expected);
  });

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

  it("reports namespaced window events in product source only", (context) => {
    const checkout = fixtureCheckout(context);
    const product = "studio/src/product.ts";
    const shell = "studio/src/shell.ts";
    writeFileSync(path.join(checkout, shell), 'export const CHANGED = "om:changed";');
    writeFileSync(
      path.join(checkout, product),
      [
        'import { CHANGED } from "./shell";',
        "window.dispatchEvent(new CustomEvent<{ open: boolean }>(CHANGED, { detail: { open } }));",
        'window.addEventListener("motion:account-changed", refresh);',
        "window.removeEventListener(",
        '  "hf-studio-flush-pending-edits",',
        "  flush,",
        ");",
        'private.dispatchEvent(new Event("change"));',
        'window.addEventListener("focus", refresh);',
      ].join("\n"),
    );
    expect(windowEventSites(checkout, [product, shell], (file) => file === product)).toEqual([
      `${product}:2 om:changed`,
      `${product}:4 hf-studio-flush-pending-edits`,
    ]);
  });

  it.for([
    {
      name: "nested dispatch generics",
      source: 'window.dispatchEvent(new CustomEvent<Record<string, unknown>>("motion:foo"));',
      sites: ["1 motion:foo"],
    },
    {
      name: "optional global receiver",
      source: 'window?.addEventListener("motion:foo", fn);',
      sites: ["1 motion:foo"],
    },
    {
      name: "bare global listener",
      source: 'addEventListener("motion:foo", fn);',
      sites: ["1 motion:foo"],
    },
    {
      name: "typed constant",
      source: 'const EV: string = "motion:foo";\nwindow.removeEventListener(EV, fn);',
      sites: ["2 motion:foo"],
    },
    {
      name: "constant object member",
      source: 'const EV = { A: "om:foo" } as const;\nself.addEventListener(EV.A, fn);',
      sites: ["2 om:foo"],
    },
    {
      name: "exemption in a different file",
      source: 'const EV = "motion:foo";\nwindow.addEventListener(EV, fn);',
      other: 'const EV = "motion:account-changed";',
      sites: ["2 motion:foo"],
    },
    {
      name: "private EventTarget",
      source:
        'const bus = new EventTarget();\nbus.dispatchEvent(new CustomEvent("motion:internal"));',
      sites: [],
    },
    {
      name: "unrelated constant in a different file",
      source: 'const EVENT = "resize";\nwindow.addEventListener(EVENT, fn);',
      other: 'const EVENT = "motion:auth-recovery";',
      sites: [],
    },
    {
      name: "commented listener",
      source: '// window.addEventListener("motion:gateway-changed", fn);',
      sites: [],
    },
  ])("checks window event syntax for $name", ({ source, other, sites }, context) => {
    const checkout = fixtureCheckout(context);
    const product = "studio/src/product.ts";
    const shell = "studio/src/shell.ts";
    writeFileSync(path.join(checkout, product), source);
    writeFileSync(path.join(checkout, shell), other ?? "");
    expect(windowEventSites(checkout, [product, shell], (file) => file === product)).toEqual(
      sites.map((site) => `${product}:${site}`),
    );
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
