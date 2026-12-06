import { readFileSync } from "node:fs";
import { posix } from "node:path";
import { fileURLToPath } from "node:url";
import { esmExternalRequirePlugin } from "rolldown/plugins";
import ts from "typescript-5";
import { defineConfig, type Plugin } from "vite";
import { motionPackageGraph } from "../../scripts/boundary/motion-package-graph.ts";
import { createStudioBrowserConfig } from "../../studio/vite.config.ts";
import pkg from "./package.json" with { type: "json" };

const entry = fileURLToPath(new URL("./src/App.ts", import.meta.url));
const peers = Object.keys(pkg.peerDependencies).map((peer) => new RegExp(`^${peer}(?:/|$)`));
const isPeer = (id: string) => peers.some((peer) => peer.test(id));

function packageEntry(): Plugin {
  return {
    name: "motion:package-entry",
    enforce: "post",
    generateBundle(_options, bundle) {
      function collectEagerCss(file: string, visited: Set<string>, css: Set<string>) {
        const chunk = bundle[file];
        if (chunk?.type !== "chunk" || visited.has(file)) return;
        visited.add(file);
        for (const dependency of chunk.imports) collectEagerCss(dependency, visited, css);
        for (const stylesheet of chunk.viteMetadata?.importedCss ?? []) css.add(stylesheet);
      }

      for (const chunk of Object.values(bundle)) {
        if (chunk.type !== "chunk") continue;
        const bundledPeer = chunk.moduleIds.find((id) =>
          isPeer(id.split("/node_modules/").at(-1)?.split("?")[0] ?? ""),
        );
        if (bundledPeer)
          this.error(`Shared dependency bundled in ${chunk.fileName}: ${bundledPeer}`);
        const stylesheets = new Set(chunk.isEntry ? undefined : chunk.viteMetadata?.importedCss);
        if (chunk.isEntry) collectEagerCss(chunk.fileName, new Set(), stylesheets);
        const cssImports = [...stylesheets].map((file) => {
          const href = posix.relative(posix.dirname(chunk.fileName), file);
          return `import ${JSON.stringify(href.startsWith(".") ? href : "./" + href)};\n`;
        });
        chunk.code = cssImports.join("") + chunk.code;
      }

      const declaration = ts.transpileDeclaration(readFileSync(entry, "utf8"), {
        fileName: entry,
        reportDiagnostics: true,
      });
      if (declaration.diagnostics?.length) {
        this.error(
          ts.formatDiagnosticsWithColorAndContext(declaration.diagnostics, {
            getCanonicalFileName: (file) => file,
            getCurrentDirectory: () => import.meta.dirname,
            getNewLine: () => "\n",
          }),
        );
      }
      this.emitFile({ type: "asset", fileName: "App.d.ts", source: declaration.outputText });
    },
  };
}

const shared = createStudioBrowserConfig();

export default defineConfig({
  ...shared,
  publicDir: false,
  plugins: [
    ...shared.plugins,
    esmExternalRequirePlugin({ external: peers }),
    packageEntry(),
    motionPackageGraph(),
  ],
  worker: { plugins: () => [motionPackageGraph(true)] },
  build: {
    lib: { entry: { App: entry }, formats: ["es"] },
    outDir: fileURLToPath(new URL("./dist", import.meta.url)),
    emptyOutDir: true,
    cssCodeSplit: true,
    chunkSizeWarningLimit: 4500,
  },
});
