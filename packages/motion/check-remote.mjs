import assert from "node:assert/strict";
import { readFileSync, readdirSync } from "node:fs";
import { basename, join, relative } from "node:path";
import { fileURLToPath } from "node:url";
import { parseSync, Visitor } from "rolldown/utils";
import manifest from "@opendesignai/motion/open-design.json" with { type: "json" };
import { assertBuiltCssScope } from "./check-built-css.mjs";
import { assertNoBundledReact } from "./check-bundled-react.mjs";
import pkg from "./package.json" with { type: "json" };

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

const peers = pkg.peerDependencies;
const sharedVersions = new Map([
  ["react", peers.react],
  ["react-dom", peers["react-dom"]],
  ["react-router", peers["react-router"]],
  ["react/jsx-runtime", peers.react],
  ["react-dom/client", peers["react-dom"]],
]);
const sharedNames = [...sharedVersions.keys()].sort();
assert.ok(Array.isArray(federation.shared), "missing shared modules in manifest");
assert.deepEqual(
  federation.shared.map(({ name }) => name).sort(),
  sharedNames,
  "unexpected shared modules in manifest",
);
for (const { name, singleton, requiredVersion, assets } of federation.shared) {
  assert.equal(singleton, true, `${name}: expected singleton`);
  assert.equal(requiredVersion, sharedVersions.get(name), `${name}: expected peer range`);
  assert.deepEqual(assets?.js?.sync, [], `${name}: expected no sync JavaScript assets`);
  assert.deepEqual(assets?.js?.async, [], `${name}: expected no async JavaScript assets`);
}

const sharedMaps = files.filter((file) =>
  /^_virtual_mf-localSharedImportMap.*\.js$/.test(basename(file)),
);
assert.equal(sharedMaps.length, 1, "expected one Module Federation shared import map");

function literal(node) {
  if (node?.type === "TemplateLiteral" && node.expressions.length === 0)
    return node.quasis[0].value.cooked;
  if (node?.type === "UnaryExpression" && node.operator === "!" && node.argument.type === "Literal")
    return !node.argument.value;
  return node?.value;
}

function properties(node) {
  const object = node?.type === "ParenthesizedExpression" ? node.expression : node;
  return new Map(
    (object?.properties ?? [])
      .filter((property) => property.type === "Property" && !property.computed)
      .map(({ key, value }) => [key.name ?? key.value, value]),
  );
}

function assertSharedImportMap(program) {
  const bindings = new Map();
  let exportedBinding;
  for (const node of program.body) {
    if (node.type === "VariableDeclaration") {
      for (const { id, init } of node.declarations) bindings.set(id.name, init);
    }
    if (node.type === "ExportNamedDeclaration") {
      exportedBinding ??= node.specifiers.find(({ exported }) => exported.name === "usedShared")
        ?.local.name;
    }
  }
  const shares = properties(bindings.get(exportedBinding));
  assert.deepEqual([...shares.keys()].sort(), sharedNames, "unexpected modules in usedShared");
  for (const [name, share] of shares) {
    assert.equal(share.type, "CallExpression", `${name}: expected import: false`);
    const factory = bindings.get(share.callee.name);
    const config = properties(properties(factory?.body).get("shareConfig"));
    assert.equal(literal(config.get("import")), false, `${name}: expected import: false`);
    const options = properties(share.arguments[4]);
    assert.equal(
      literal(options.get("singleton")),
      true,
      `${name}: expected singleton in usedShared`,
    );
    assert.equal(
      literal(options.get("requiredVersion")),
      sharedVersions.get(name),
      `${name}: expected peer range in usedShared`,
    );
    assert.equal(literal(options.get("strictVersion")), true, `${name}: expected strictVersion`);
  }
}

const reactSpecifier = /^(?:react|react-dom|react-router|react-router-dom)(?:\/|$)/;
const federationRuntime =
  /^(?:remoteEntry\.js|assets[/\\](?:host(?:Init|Runtime)-|_virtual_mf).+\.js)$/;
const jsFiles = files.filter((file) => /\.[cm]?js$/.test(file));
const cssFiles = files.filter((file) => file.endsWith(".css"));
const bareImports = new Set();
const workers = new Set();
const wasmReferences = [];

for (const file of jsFiles) {
  const code = readOutput(file);
  if (!federationRuntime.test(file)) assertNoBundledReact(file, code);
  const parsed = parseSync(file, code);
  assert.equal(parsed.errors.length, 0, `${file}: ${parsed.errors[0]?.message}`);
  if (file === sharedMaps[0]) assertSharedImportMap(parsed.program);
  const checkImport = (source) => {
    const specifier = literal(source);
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
console.log(
  `${sharedVersions.size} host-only singleton shares, 0 bundled React or React Router implementations`,
);
console.log(`${jsFiles.length} JS files, 0 bare React imports`);
console.log(`${cssFiles.length} CSS files, 0 scope violations`);
console.log(`WASM assets: ${files.filter((file) => file.endsWith(".wasm")).join(", ") || "none"}`);
console.log(`WASM references in JS: ${wasmReferences.join(", ") || "none"}`);
console.log(`Worker entry points: ${[...workers].join(", ") || "none"}`);
