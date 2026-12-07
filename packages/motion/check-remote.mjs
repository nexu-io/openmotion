import assert from "node:assert/strict";
import { readFileSync, readdirSync } from "node:fs";
import { join, relative } from "node:path";
import { fileURLToPath } from "node:url";
import { parseSync, Visitor } from "rolldown/utils";
import manifest from "@opendesignai/motion/open-design.json" with { type: "json" };
import { assertBuiltCssScope } from "./check-built-css.mjs";

const dist =
  process.argv[2] ?? fileURLToPath(new URL("../../.artifacts/motion-remote", import.meta.url));
const files = readdirSync(dist, { recursive: true, withFileTypes: true })
  .filter((entry) => entry.isFile())
  .map((entry) => relative(dist, join(entry.parentPath, entry.name)))
  .sort();
const readOutput = (file) => readFileSync(join(dist, file), "utf8");
const federation = JSON.parse(readOutput("mf-manifest.json"));
const { remoteEntry } = federation.metaData;
assert.deepEqual(remoteEntry, { name: "remoteEntry.js", path: "", type: "module" });
assert.ok(files.includes(remoteEntry.name), "missing remoteEntry.js");
assert.ok(
  federation.exposes.some(({ path }) => path === manifest.od.app.mount.expose),
  "missing the Motion mount exposure",
);

const reactSpecifier = /^(?:react|react-dom|react-router|react-router-dom)(?:\/|$)/;
const jsFiles = files.filter((file) => /\.[cm]?js$/.test(file));
const cssFiles = files.filter((file) => file.endsWith(".css"));
const bareImports = new Set();
const workers = new Set();
const wasmReferences = [];

for (const file of jsFiles) {
  const code = readOutput(file);
  const parsed = parseSync(file, code);
  assert.equal(parsed.errors.length, 0, `${file}: ${parsed.errors[0]?.message}`);
  const checkImport = (source) => {
    const specifier =
      source?.type === "TemplateLiteral" && source.expressions.length === 0
        ? source.quasis[0].value.cooked
        : source?.value;
    if (typeof specifier === "string" && reactSpecifier.test(specifier)) {
      bareImports.add(`${file}: ${specifier}`);
    }
  };
  new Visitor({
    ImportDeclaration: (node) => checkImport(node.source),
    ExportNamedDeclaration: (node) => checkImport(node.source),
    ExportAllDeclaration: (node) => checkImport(node.source),
    ImportExpression: (node) => checkImport(node.source),
    CallExpression(node) {
      if (/^(?:__)?require$/.test(node.callee.name ?? "")) checkImport(node.arguments[0]);
    },
    NewExpression({ callee, arguments: [entry] }) {
      const name = callee.name ?? callee.property?.name;
      if (name !== "Worker" && name !== "SharedWorker") return;
      const target = entry?.callee?.name === "URL" ? entry.arguments[0]?.value : entry?.value;
      const location = `${name} in ${file}`;
      workers.add(typeof target === "string" ? `${location} -> ${target}` : location);
    },
  }).visit(parsed.program);
  if (/\bWebAssembly\b|\.wasm\b|data:application\/wasm/.test(code)) wasmReferences.push(file);
}

assert.equal(bareImports.size, 0, `Bare React imports:\n${[...bareImports].join("\n")}`);
await assertBuiltCssScope(cssFiles, readOutput);
console.log(`${jsFiles.length} JS files, 0 bare React imports`);
console.log(`${cssFiles.length} CSS files, 0 scope violations`);
console.log(`WASM assets: ${files.filter((file) => file.endsWith(".wasm")).join(", ") || "none"}`);
console.log(`WASM references in JS: ${wasmReferences.join(", ") || "none"}`);
console.log(`Worker entry points: ${[...workers].join(", ") || "none"}`);
