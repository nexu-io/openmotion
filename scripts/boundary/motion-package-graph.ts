import { realpathSync } from "node:fs";
import path from "node:path";
import type { RenderedChunk } from "rolldown";
import type { Plugin } from "vite";
import { publicI18nId } from "../../studio/vite-i18n-plugin.ts";
import { observeTransform, watchContext } from "./build-graph.ts";
import {
  interfaces,
  listedFiles,
  motionPackageGraphBaselineFile as baselineFile,
  relativeModulePath,
  shellInventory,
} from "./policy.ts";

const shellPath = /^studio\/src\/(?:legacy-host\/|legacy-shell\/|(?:main\.tsx|startStudio\.ts)$)/;

export function motionPackageGraph(worker = false): Plugin {
  let studio: string;
  let root: string;
  let shell: Set<string>;
  const paths = new Map<string, string>();
  const watched = new Map<string, Set<string>>();
  const rendered = new Map<string, RenderedChunk>();
  const relative = (id: string) => relativeModulePath(root, paths, id);
  const isShell = (file: string) => shell.has(file) || shellPath.test(file);

  function record(id: string, source: string) {
    const file = relative(source);
    if (!isShell(file)) return;
    const files = watched.get(id) ?? new Set<string>();
    files.add(file);
    watched.set(id, files);
  }

  return {
    name: "motion:package-graph",
    apply: "build",
    configResolved(config) {
      studio = config.root;
      root = realpathSync.native(path.resolve(studio, ".."));
      observeTransform(config, "vite:css", record);
      observeTransform(config, "vite:asset-import-meta-url", record);
      const tailwind = "@tailwindcss/vite:generate:build";
      if (config.plugins.some((plugin) => plugin.name === tailwind)) {
        observeTransform(config, tailwind, (id, file) => {
          if (file.endsWith(".css")) record(id, file);
        });
      }
      if (worker) return;
      const i18n = config.plugins.find((plugin) => plugin.name === "openmotion-i18n");
      const hook = i18n?.load;
      const load = typeof hook === "function" ? hook : hook?.handler;
      if (!i18n || !hook || typeof load !== "function")
        throw new Error(
          "Cannot observe build dependencies of openmotion-i18n. Check the Motion package boundary integration.",
        );
      const observed: typeof load = function (id, ...args) {
        return load.call(watchContext(this, id, record), id, ...args);
      };
      if (typeof hook === "function") i18n.load = observed;
      else hook.handler = observed;
    },
    buildStart() {
      paths.clear();
      watched.clear();
      shell = new Set(listedFiles(root, shellInventory));
    },
    renderStart() {
      rendered.clear();
    },
    renderChunk(_code, chunk) {
      // Vite removes pure CSS chunks before the final bundle hooks.
      rendered.set(chunk.fileName, chunk);
    },
    generateBundle: {
      order: "post",
      handler(_options, bundle) {
        const stale = new Set(worker ? [] : listedFiles(root, baselineFile));
        const allowed = new Set(stale);
        const problems = new Set<string>();
        function check(file: string, output: string) {
          if (!isShell(file)) return;
          stale.delete(file);
          if (!allowed.has(file)) problems.add(`Legacy shell input ${file} in ${output}.`);
        }

        const outputs = Object.values(bundle);
        const chunks = outputs.filter((output) => output.type === "chunk");
        for (const chunk of chunks) rendered.delete(chunk.preliminaryFileName);
        for (const chunk of [...chunks, ...rendered.values()]) {
          const output = `chunk ${chunk.fileName}`;
          for (const id of [...chunk.moduleIds, chunk.facadeModuleId]) {
            if (!id) continue;
            check(relative(id), output);
            for (const file of watched.get(id) ?? []) check(file, output);
            const virtual = publicI18nId(id);
            if (!virtual) continue;
            const info = this.getModuleInfo(id);
            if (info?.isEntry) problems.add(`Legacy shell entry ${virtual} in ${output}.`);
            for (const importer of [
              ...(info?.importers ?? []),
              ...(info?.dynamicImporters ?? []),
            ]) {
              if (!interfaces.has(relative(importer))) {
                problems.add(
                  `Legacy shell import ${virtual} from ${relative(importer)} in ${output}.`,
                );
              }
            }
          }
        }

        for (const asset of outputs) {
          if (asset.type !== "asset") continue;
          const owners = chunks.filter(
            ({ viteMetadata }) =>
              viteMetadata?.importedAssets.has(asset.fileName) ||
              viteMetadata?.importedCss.has(asset.fileName),
          );
          const output = owners.length
            ? `asset ${asset.fileName} referenced by ${owners.map((chunk) => chunk.fileName).join(", ")}`
            : `asset ${asset.fileName}`;
          for (const file of asset.originalFileNames)
            check(relative(path.resolve(studio, file)), output);
        }
        for (const file of stale) problems.add(`Remove unused ${file} from ${baselineFile}.`);
        if (problems.size) this.error([...problems].sort().join("\n"));
        if (!worker)
          this.info(`Motion package graph checked with ${allowed.size} legacy shell inputs.`);
      },
    },
  };
}
