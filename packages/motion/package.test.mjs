import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  readdirSync,
  realpathSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join, relative } from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";
import { validateManifest } from "@opendesignai/contracts";
import { assertContract, checkProduct } from "@opendesignai/contracts/testing";
import { Window } from "happy-dom";
import { build, parseAst } from "vite";
import manifest from "@opendesignai/motion/open-design.json" with { type: "json" };
import { inventoryProblems } from "../../scripts/boundary/inventory.ts";
import pkg from "./package.json" with { type: "json" };

const dist = new URL("./dist/", import.meta.url);
const files = readdirSync(dist, { recursive: true });
const entry = new URL(pkg.exports["./App"].import, import.meta.url);
const readOutput = (file) => readFileSync(join(fileURLToPath(dist), file), "utf8");

test("the manifest resolves to the built mount and its declarations", () => {
  assert.deepEqual(validateManifest(manifest), []);
  const installed = new URL(
    "../../node_modules/@opendesignai/motion/open-design.json",
    import.meta.url,
  );
  assert.ok(
    existsSync(new URL(manifest.$schema, installed)),
    "$schema must resolve from the installed package",
  );
  const expose = manifest.od.app.mount.expose;
  assert.ok(Object.hasOwn(pkg.exports, expose));
  const target = pkg.exports[expose];
  assert.equal(import.meta.resolve(pkg.name + expose.slice(1)), entry.href);
  assert.ok(target.types.startsWith("./dist/"));
  assert.match(readFileSync(new URL(target.types, import.meta.url), "utf8"), /function mount\(/);

  const { body } = parseAst(readFileSync(entry, "utf8"));
  const names = body
    .filter((node) => node.type === "ExportNamedDeclaration")
    .flatMap((node) => node.specifiers.map(({ exported }) => exported.name));
  assert.deepEqual(names, ["mount"]);
});

test("the entry imports only eager CSS and the package styles honor Motion scope", async (t) => {
  const cssFiles = files.filter((file) => file.endsWith(".css"));
  const entryImports = [...readFileSync(entry, "utf8").matchAll(/^import "(\.\/[^"]+\.css)";$/gm)];
  assert.ok(entryImports.length > 0);
  assert.ok(entryImports.length < cssFiles.length, "lazy CSS should stay out of the entry");
  assert.ok(readFileSync(entry, "utf8").startsWith(entryImports[0][0]));
  for (const [, file] of entryImports) assert.ok(cssFiles.includes(file.slice(2)));
  const chunkImports = new Set(
    files
      .filter((file) => file.endsWith(".js"))
      .flatMap((file) =>
        [...readOutput(file).matchAll(/^import "\.\/([^"]+\.css)";$/gm)].map(([, css]) => css),
      ),
  );
  for (const file of cssFiles)
    assert.ok(chunkImports.has(file), `${file} is not imported by any chunk`);

  const window = new Window({ url: "http://localhost/motion" });
  try {
    const styles = cssFiles.map((file) => {
      const css = readOutput(file);
      assert.doesNotMatch(css, /--lightningcss-(?:light|dark)\b/, file);
      const style = window.document.createElement("style");
      style.textContent = css;
      // Scan the emitted text without a round trip through the DOM emulator's CSS serializer.
      Object.defineProperty(style, "sheet", { value: null });
      return style;
    });
    const report = await checkProduct({
      manifest,
      document: window.document,
      mount(element) {
        window.document.head.append(...styles);
        const content = element.appendChild(window.document.createElement("div"));
        return {
          unmount() {
            for (const style of styles) style.remove();
            content.remove();
          },
        };
      },
    });
    assertContract(report);
    const cssChecks = report.checks.filter(({ id }) => id === "globals.styles");
    assert.ok(cssChecks.length > 0, "the contract did not check the built styles");
    for (const check of cssChecks) assert.equal(check.status, "pass", check.details.join("\n"));
  } finally {
    await window.close();
  }
  t.diagnostic(`${cssFiles.length} CSS files, 0 scope violations`);
});

test("the package imports shared dependencies as ESM", () => {
  const peers = Object.keys(pkg.peerDependencies);
  const cjsRequire = new RegExp(
    "Calling `require`|" + String.raw`\b(?:__)?require\(\s*["'](?:${peers.join("|")})(?=[/"'])`,
  );
  const imports = new Set();
  for (const file of files.filter((file) => file.endsWith(".js"))) {
    const code = readOutput(file);
    assert.equal(code.match(cjsRequire)?.[0], undefined, `CommonJS require in ${file}`);
    const { body } = parseAst(code);
    for (const node of body) {
      if (node.type === "ImportDeclaration") imports.add(node.source.value);
    }
    assert.doesNotMatch(code, /__CLIENT_INTERNALS_DO_NOT_USE_OR_WARN_USERS_THEY_CANNOT_UPGRADE/);
    assert.doesNotMatch(code, /react\.transitional\.element|Minified React error #/);
    assert.doesNotMatch(code, /useNavigate\(\) may be used only in the context of a <Router>/);
  }
  for (const peer of [...peers, "react/jsx-runtime", "react-dom/client"]) {
    assert.ok(imports.has(peer), `missing external import: ${peer}`);
  }
});

test("npm packs only the manifest and build artifacts", (t) => {
  const [archive] = JSON.parse(
    execFileSync("npm", ["pack", "--dry-run", "--json"], {
      cwd: import.meta.dirname,
      encoding: "utf8",
    }),
  );
  const paths = archive.files.map((file) => file.path);
  assert.deepEqual(paths.filter((file) => !file.startsWith("dist/")).sort(), [
    "open-design.json",
    "package.json",
  ]);
  for (const required of ["dist/App.js", "dist/App.d.ts"]) assert.ok(paths.includes(required));
  t.diagnostic(`${paths.length} files in the pack list`);
});

const repo = fileURLToPath(new URL("../../", import.meta.url));
const legacy = "studio/src/legacy-shell/";
const validation = `${legacy}settings/settingsValidation.ts`;
const primitives = `${legacy}shellPrimitives.css`;
const snapshot = `${legacy}chrome/githubRepositorySnapshot.json`;

function packageProbe(t, code, files = {}) {
  const dir = realpathSync.native(mkdtempSync(join(tmpdir(), "motion-package-")));
  t.after(() => rmSync(dir, { force: true, recursive: true }));
  const specifier = (file) => JSON.stringify(relative(dir, join(repo, file)).replaceAll("\\", "/"));
  for (const [name, body] of Object.entries({ "probe.ts": code, ...files })) {
    writeFileSync(join(dir, name), body(specifier));
  }
  return buildPackageProbe(dir);
}

function buildPackageProbe(dir, root) {
  return build({
    configFile: fileURLToPath(new URL("./vite.config.ts", import.meta.url)),
    root,
    logLevel: "silent",
    build: { lib: { entry: join(dir, "probe.ts"), fileName: "probe" }, write: false },
  });
}

test("the package build rejects a legacy shell module", async (t) => {
  await assert.rejects(
    packageProbe(t, (specifier) => `export { modelIdError } from ${specifier(validation)};`),
    /Legacy shell input studio\/src\/legacy-shell\/settings\/settingsValidation\.ts in chunk probe\.js/,
  );
});

test("the package build rejects a legacy shell stylesheet inlined by CSS import", async (t) => {
  await assert.rejects(
    packageProbe(t, () => 'import "./probe.css";', {
      "probe.css": (specifier) => `@import ${specifier(primitives)};`,
    }),
    /Legacy shell input studio\/src\/legacy-shell\/shellPrimitives\.css in chunk probe\.js/,
  );
});

test("the package build identifies the chunk referencing a legacy shell asset", async (t) => {
  await assert.rejects(
    packageProbe(
      t,
      (specifier) => `export { default } from ${specifier(snapshot + "?url&no-inline")};`,
    ),
    /Legacy shell input studio\/src\/legacy-shell\/chrome\/githubRepositorySnapshot\.json in asset .+ referenced by probe\.js/,
  );
});

test("the package worker build rejects a legacy shell module", async (t) => {
  await assert.rejects(
    packageProbe(t, () => 'export { default } from "./task.ts?worker&inline";', {
      "task.ts": (specifier) =>
        `import { modelIdError } from ${specifier(validation)}; postMessage(modelIdError(""));`,
    }),
    /Legacy shell input studio\/src\/legacy-shell\/settings\/settingsValidation\.ts in chunk assets\/task-.+\.js/,
  );
});

test("the package build rejects virtual shell locale imports outside the i18n adapters", async (t) => {
  await assert.rejects(
    packageProbe(
      t,
      () => 'export const locale = () => import("virtual:openmotion-i18n/locale/ja");',
    ),
    /Legacy shell import virtual:openmotion-i18n\/locale\/ja from .+probe\.ts in chunk locale-ja-.+\.js/,
  );
});

test("the package build reports baseline rows without a matching input", async (t) => {
  const dir = realpathSync.native(mkdtempSync(join(tmpdir(), "motion-package-")));
  t.after(() => rmSync(dir, { force: true, recursive: true }));
  const studio = join(dir, "studio");
  const shellInput = "studio/src/i18n/auth-recovery-ui.json";
  mkdirSync(join(studio, "src/i18n"), { recursive: true });
  mkdirSync(join(dir, "scripts/boundary"), { recursive: true });
  writeFileSync(join(dir, shellInput), "{}");
  writeFileSync(join(dir, "scripts/boundary/shell-files.txt"), shellInput + "\n");
  writeFileSync(join(dir, "scripts/boundary/motion-package-graph-baseline.txt"), shellInput + "\n");
  writeFileSync(join(dir, "probe.ts"), "export const value = 42;");
  await assert.rejects(
    buildPackageProbe(dir, studio),
    /Remove unused studio\/src\/i18n\/auth-recovery-ui\.json from scripts\/boundary\/motion-package-graph-baseline\.txt/,
  );
});

test("the Motion graph baseline rejects added and duplicate paths", (t) => {
  const dir = mkdtempSync(join(tmpdir(), "motion-graph-inventory-"));
  t.after(() => rmSync(dir, { force: true, recursive: true }));
  const git = (...args) => execFileSync("git", args, { cwd: dir });
  const baseline = "scripts/boundary/motion-package-graph-baseline.txt";
  const existing = "studio/src/i18n/auth-recovery-ui.json";
  const added = "studio/src/legacy-shell/styles/loading.css";
  const writeBaseline = (...rows) => writeFileSync(join(dir, baseline), `${rows.join("\n")}\n`);

  mkdirSync(join(dir, "scripts/boundary"), { recursive: true });
  writeFileSync(join(dir, "scripts/boundary/shell-files.txt"), "");
  writeFileSync(join(dir, "scripts/boundary/shell-import-baseline.tsv"), "");
  writeBaseline(existing);
  git("init", "-q");
  git("add", ".");
  git(
    "-c",
    "user.name=Motion Test",
    "-c",
    "user.email=motion@example.invalid",
    "-c",
    "commit.gpgsign=false",
    "commit",
    "-qm",
    "Seed the Motion graph baseline",
  );

  writeBaseline(existing, added);
  const additions = inventoryProblems(dir);
  writeBaseline(existing, existing);
  const duplicates = inventoryProblems(dir);
  assert.deepEqual(
    { additions, duplicates },
    {
      additions: [`Remove added entries from ${baseline}: ${added}`],
      duplicates: [
        `Remove duplicate paths from ${baseline}: ${existing}`,
        `Remove added entries from ${baseline}: ${existing}`,
      ],
    },
  );
});
