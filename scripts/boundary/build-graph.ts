import { existsSync, realpathSync } from "node:fs";
import path from "node:path";
import { isCSSRequest, type Plugin, type ResolvedConfig } from "vite";
import { inventoryProblems } from "./inventory.ts";
import {
  baselineFile,
  fixImport,
  interfaces,
  listedFiles,
  nonProductInventory,
  shellInventory,
  testPattern,
} from "./policy.ts";

type Edges = Map<string, Set<string>>;

function addEdge(graph: Edges, from: string, to: string) {
  const targets = graph.get(from) ?? new Set<string>();
  targets.add(to);
  graph.set(from, targets);
}

function observeTransform(
  config: ResolvedConfig,
  name: string,
  record: (from: string, to: string) => void,
) {
  const hook = config.plugins.find((plugin) => plugin.name === name)?.transform;
  if (!hook || typeof hook === "function")
    throw new Error(
      `Cannot observe build dependencies of ${name}. Check the Studio boundary integration.`,
    );
  const transform = hook.handler;
  hook.handler = function (code, id, ...args) {
    // Vite reports inlined inputs through the transforming module's watch context.
    const context = Object.create(this);
    context.addWatchFile = (file: string) => {
      record(id, file);
      this.addWatchFile(file);
    };
    return transform.call(context, code, id, ...args);
  };
}

export function studioBoundaryPlugins() {
  const graph: Edges = new Map();
  const workerInputs = new Set<string>();
  const workerWatches: Edges = new Map();
  const paths = new Map<string, string>();
  let root: string;

  function relative(id: string) {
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

  function checkGraph() {
    const shell = new Set(listedFiles(root, shellInventory));
    const excluded = new Set([...listedFiles(root, nonProductInventory), ...interfaces]);
    const baseline = new Set(listedFiles(root, baselineFile));
    const product = (file: string) =>
      file.startsWith("studio/src/") &&
      !shell.has(file) &&
      !excluded.has(file) &&
      !testPattern.test(file);
    const pending = new Set<string>();
    const problems = inventoryProblems(root);
    for (const [from, targets] of workerWatches) {
      for (const to of targets) if (workerInputs.has(to)) addEdge(graph, from, to);
    }
    for (const id of graph.keys()) if (product(relative(id))) pending.add(id);
    for (const id of pending) {
      const from = relative(id);
      for (const dependency of graph.get(id) ?? []) {
        const to = relative(dependency);
        if (excluded.has(to)) continue;
        if (shell.has(to)) {
          if (/[?#]/.test(dependency) || !baseline.has(`${from}\t${to}`))
            problems.push(`${from} imports ${to}. ${fixImport(to)}`);
        } else if (to.startsWith("studio/src/") && testPattern.test(to)) {
          problems.push(
            `${from} imports test-only module ${to}. Move shared code to a product module.`,
          );
        } else {
          pending.add(dependency);
        }
      }
    }
    return [...new Set(problems)].sort();
  }

  function plugin(worker: boolean): Plugin {
    const loadedStyles = new Set<string>();
    return {
      name: "studio-product-shell-boundary",
      apply: "build",
      buildStart() {
        loadedStyles.clear();
        if (!worker) {
          graph.clear();
          paths.clear();
          workerInputs.clear();
          workerWatches.clear();
        }
      },
      configResolved(config) {
        root = realpathSync.native(path.resolve(config.root, ".."));
        const watch = (from: string, to: string) => addEdge(graph, from, to);
        observeTransform(config, "vite:css", watch);
        observeTransform(config, "vite:asset-import-meta-url", watch);
        observeTransform(config, "vite:worker-import-meta-url", (from, to) =>
          addEdge(workerWatches, from, to),
        );
        if (config.plugins.some((p) => p.name === "@tailwindcss/vite:generate:build")) {
          observeTransform(config, "@tailwindcss/vite:generate:build", (from, to) => {
            if (to.endsWith(".css") && from !== to) watch(from, to);
          });
        }
      },
      async moduleParsed({ id }) {
        if (!isCSSRequest(id)) return;
        loadedStyles.add(id);
        for (const dependency of graph.get(id) ?? []) {
          if (
            !isCSSRequest(dependency) ||
            loadedStyles.has(dependency) ||
            !relative(dependency).startsWith("studio/src/")
          )
            continue;
          loadedStyles.add(dependency);
          await this.load({ id: dependency });
        }
      },
      generateBundle() {
        const start = performance.now();
        for (const id of this.getModuleIds()) {
          const info = this.getModuleInfo(id)!;
          if (worker && info.isEntry) workerInputs.add(id);
          for (const target of [...info.importedIds, ...info.dynamicallyImportedIds])
            addEdge(graph, id, target);
        }
        if (worker) return;
        const problems = checkGraph();
        if (problems.length) this.error(problems.join("\n"));
        this.info(`Studio shell boundary checked in ${Math.round(performance.now() - start)} ms.`);
      },
    };
  }
  return { client: plugin(false), worker: () => [plugin(true)] };
}
