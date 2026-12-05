import { existsSync, realpathSync } from "node:fs";
import path from "node:path";
import { isCSSRequest, type Plugin, type ResolvedConfig } from "vite";
import { studioModuleResolver } from "./references.ts";
import { importBudget, type TransformedModule } from "./import-budget.ts";
import { publicI18nId } from "../../studio/vite-i18n-plugin.ts";
import { inventoryProblems } from "./inventory.ts";
import {
  baselineFile,
  fixImport,
  interfaces,
  listedFiles,
  nonProductInventory,
  occurrences,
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
  const transformed = new Map<string, TransformedModule>();
  let historicalSources = new Set<string>();
  const dynamicEdges: Edges = new Map();
  const staticEdges: Edges = new Map();
  let root: string;
  let define: Record<string, string> = {};
  let resolve: ReturnType<typeof studioModuleResolver>;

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

  async function checkGraph() {
    const shell = new Set(listedFiles(root, shellInventory));
    const excluded = new Set([...listedFiles(root, nonProductInventory), ...interfaces]);
    const rows = listedFiles(root, baselineFile);
    const baseline = occurrences(rows);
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
      let budget: Awaited<ReturnType<typeof importBudget>> | undefined;
      if (historicalSources.has(from)) {
        const hasRuntimeDebt = [...(graph.get(id) ?? [])].some((target) =>
          baseline.has(`${from}\t${relative(target)}`),
        );
        budget = await importBudget(
          path.join(root, from),
          resolve,
          transformed.get(id),
          hasRuntimeDebt,
        );
        for (const [target, sites] of budget.observed) {
          const to = relative(target);
          if (shell.has(to) && sites.size > (baseline.get(`${from}\t${to}`) ?? 0))
            problems.push(`${from} imports ${to}. ${fixImport(to)}`);
        }
      }
      for (const dependency of graph.get(id) ?? []) {
        const to = relative(dependency);
        if (excluded.has(to)) continue;
        const virtual = publicI18nId(dependency);
        if (virtual) {
          problems.push(`${from} imports ${virtual}. Import the capability from @/shell/i18n.`);
        } else if (shell.has(to)) {
          const dynamic = dynamicEdges.get(id)?.has(dependency) ?? false;
          const hasStatic = staticEdges.get(id)?.has(dependency) || !dynamic;
          const count = budget?.count(dependency, hasStatic, dynamic) ?? 1;
          if (/[?#]/.test(dependency) || count > (baseline.get(`${from}\t${to}`) ?? 0))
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
          transformed.clear();
          historicalSources = new Set(
            listedFiles(root, baselineFile).map((row) => row.split("\t", 1)[0]),
          );
          dynamicEdges.clear();
          staticEdges.clear();
          workerInputs.clear();
          workerWatches.clear();
        }
      },
      configResolved(config) {
        if (!worker) {
          resolve = studioModuleResolver(config);
          define = Object.fromEntries(
            Object.entries(config.define ?? {}).map(([key, value]) => [
              key,
              typeof value === "string" ? value : JSON.stringify(value),
            ]),
          );
        }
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
      transform: {
        order: "post",
        filter: { id: /\.[cm]?[jt]sx?$/ },
        handler(code, id) {
          if (!historicalSources.has(relative(id))) return;
          const map = this.getCombinedSourcemap();
          transformed.set(id, {
            code,
            define,
            map: {
              ...map,
              file: id,
              sourceRoot: "",
              sources: map.sources.map((s) => s ?? ""),
              sourcesContent: map.sourcesContent?.map((s) => s ?? "") ?? [],
            },
          });
        },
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
      async generateBundle() {
        const start = performance.now();
        for (const id of this.getModuleIds()) {
          const info = this.getModuleInfo(id)!;
          if (historicalSources.has(relative(id)) && !graph.has(id)) graph.set(id, new Set());
          if (worker && info.isEntry) workerInputs.add(id);
          for (const target of info.importedIds) addEdge(staticEdges, id, target);
          for (const target of info.dynamicallyImportedIds) addEdge(dynamicEdges, id, target);
          for (const target of [...info.importedIds, ...info.dynamicallyImportedIds])
            addEdge(graph, id, target);
        }
        if (worker) return;
        const problems = await checkGraph();
        if (problems.length) this.error(problems.join("\n"));
        this.info(`Studio shell boundary checked in ${Math.round(performance.now() - start)} ms.`);
      },
    };
  }
  return { client: plugin(false), worker: () => [plugin(true)] };
}
