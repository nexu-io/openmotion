import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";
import tailwindcss from "@tailwindcss/vite";
import { Features } from "lightningcss";
import { fileURLToPath } from "node:url";
import { readFile } from "node:fs/promises";
import path from "node:path";
import { resolveDesignSystemFile } from "../packages/design-system/index.js";
import {
  createSentryVitePlugins,
  resolveStudioSourcemapOption,
} from "../packages/observability/vite.ts";
import { openmotionI18nPlugin } from "./vite-i18n-plugin.ts";
import { studioPreviewAssets } from "../scripts/studio-preview-assets.ts";
import { mediaOrigin, mediaPrefix } from "../shared/repository-media.ts";
import { studioBoundaryPlugins } from "../scripts/boundary/build-graph.ts";
import { scopeMotionCss } from "./motion-css-scope.mjs";
import { motionCssNamespace } from "./motion-css-namespace.mjs";

const local = (file: string) => fileURLToPath(new URL(file, import.meta.url));
const boundary = studioBoundaryPlugins();
const cssNamespace = motionCssNamespace();
const previewAssets = [...studioPreviewAssets(local(".."))];
const skillPreviewHashes = Object.fromEntries(
  previewAssets
    .filter(([name]) => !name.startsWith("hub-"))
    .map(([name, { lock }]) => [name, lock.sha256]),
);
const modelHubPreviewHashes = Object.fromEntries(
  previewAssets
    .filter(([name]) => name.startsWith("hub-"))
    .map(([name, { lock }]) => [name, lock.sha256]),
);

export default defineConfig({
  base: "/",
  root: local("./"),
  worker: { plugins: boundary.worker },
  plugins: [
    boundary.client,
    react(),
    tailwindcss(),
    cssNamespace.vite,
    openmotionI18nPlugin(),
    {
      name: "openmotion-design-system",
      configureServer(server) {
        server.middlewares.use(async (req, res, next) => {
          const file = resolveDesignSystemFile(
            new URL(req.url || "/", "http://localhost").pathname,
          );
          if (!file) return next();
          try {
            const types: Record<string, string> = {
              ".css": "text/css",
              ".js": "text/javascript",
              ".html": "text/html",
              ".json": "application/json",
              ".svg": "image/svg+xml",
              ".png": "image/png",
              ".ttf": "font/ttf",
              ".txt": "text/plain",
            };
            res.setHeader("Content-Type", types[path.extname(file)] || "application/octet-stream");
            res.end(await readFile(local("../packages/design-system/" + file)));
          } catch (error) {
            next(error);
          }
        });
      },
    },
    ...createSentryVitePlugins(process.env),
  ],
  define: {
    __STUDIO_VERSION__: JSON.stringify("0.9.7"),
    __STUDIO_PREVIEW_BASE__: JSON.stringify(`${mediaOrigin}/${mediaPrefix}`),
    __STUDIO_PREVIEW_HASHES__: JSON.stringify(skillPreviewHashes),
    __MODEL_HUB_PREVIEW_HASHES__: JSON.stringify(modelHubPreviewHashes),
    ...(!process.env.VITEST
      ? { "import.meta.env.VITE_HYPERFRAMES_NO_TELEMETRY": JSON.stringify("1") }
      : {}),
  },
  resolve: {
    alias: [
      { find: "@/shell", replacement: local("./src/motion/shell") },
      { find: "open-design-ui", replacement: local("../packages/open-design-ui") },
      {
        find: /^@openmotion\/observability\/(.+)$/,
        replacement: local("../packages/observability/$1.ts"),
      },
      {
        find: "@openmotion/observability",
        replacement: local("../packages/observability/index.ts"),
      },
      { find: "canvas", replacement: local("./src/shims/canvasBrowserStub.js") },
      { find: /^\/design-system\//, replacement: local("../packages/design-system/") },
    ],
  },
  css: {
    postcss: { plugins: [scopeMotionCss, cssNamespace.postcss] },
    // Vite 8 minifies CSS with Lightning CSS, which lowers light-dark() for the default cssTarget
    // (Chrome 111 / Safari 16.4) into --lightningcss-light/--lightningcss-dark variables set next to
    // the color-scheme declarations it processed. Dockview pins color-scheme: dark on .dv-shell and
    // dock.css resets it with `inherit`, but the generated variables do not follow `inherit`, so the
    // light theme would render dock panels with dark values. Keep light-dark() native by excluding
    // that lowering; whether to raise the browser floor (cssTarget) is decided separately.
    // scripts/check-built-css.mjs checks the built CSS for this.
    lightningcss: { exclude: Features.LightDark },
  },
  build: {
    outDir: "build",
    assetsDir: "editor-assets",
    emptyOutDir: true,
    sourcemap: resolveStudioSourcemapOption(process.env),
    chunkSizeWarningLimit: 4500,
    // Vite 8 bundles with Rolldown: `rollupOptions` is a deprecated alias of `rolldownOptions`,
    // and `output.manualChunks` is a deprecated compat shim for `output.codeSplitting.groups`.
    rolldownOptions: {
      treeshake: {
        // HyperFrames 0.9.7 emits unused imports of these CJS parser entry points.
        // Their APIs stay available to consumers that actually invoke the parsers.
        moduleSideEffects: (id: string) =>
          !/\/node_modules\/(?:@babel\/parser\/lib\/index|recast\/main)\.js(?:\?|$)/.test(id),
      },
      output: {
        // Same vendor split as the Vite 6 `manualChunks` function. Groups capture their
        // dependencies recursively (Rolldown default), so leaf libraries get a higher
        // priority than the HyperFrames groups that depend on them; otherwise linkedom,
        // the AST parsers etc. would be folded into `vendor-hyperframes`.
        codeSplitting: {
          groups: [
            // Vite's empty stand-in for Node built-ins is shared by mediabunny, HyperFrames and the
            // AST parsers. Captured into `vendor-mediabunny`, it made `vendor-hyperframes` import that
            // whole chunk statically, so keep it on its own.
            { name: "browser-external", test: /^__vite-browser-external/, priority: 40 },
            {
              name: "vendor-react",
              test: /[\\/]node_modules[\\/](?:react|react-dom|scheduler)[\\/]/,
              priority: 30,
            },
            {
              name: "vendor-router",
              test: /[\\/]node_modules[\\/]react-router(?:-dom)?[\\/]/,
              priority: 30,
            },
            { name: "vendor-base-ui", test: /[\\/]node_modules[\\/]@base-ui[\\/]/, priority: 20 },
            { name: "vendor-icons", test: /[\\/]node_modules[\\/]lucide-react[\\/]/, priority: 20 },
            {
              name: "vendor-mediabunny",
              test: /[\\/]node_modules[\\/]mediabunny[\\/]/,
              priority: 20,
            },
            {
              name: "vendor-mcp-web",
              test: /[\\/]node_modules[\\/](?:@modelcontextprotocol|@mcp-b|zod)[\\/]/,
              priority: 20,
            },
            {
              name: "vendor-codemirror",
              test: /[\\/]node_modules[\\/](?:@codemirror|@lezer)[\\/]/,
              priority: 20,
            },
            {
              name: "vendor-dockview",
              test: /[\\/]node_modules[\\/]dockview-core[\\/]/,
              priority: 20,
            },
            {
              name: "vendor-ast",
              test: /[\\/]node_modules[\\/](?:@babel[\\/]parser|recast|ast-types|esprima|acorn)[\\/]/,
              priority: 20,
            },
            { name: "vendor-gsap", test: /[\\/]node_modules[\\/]gsap[\\/]/, priority: 20 },
            { name: "vendor-linkedom", test: /[\\/]node_modules[\\/]linkedom[\\/]/, priority: 20 },
            {
              name: "vendor-i18n",
              test: /[\\/]studio[\\/]src[\\/]i18n[\\/].*\.json$/,
              priority: 20,
            },
            {
              name: "vendor-hyperframes-player",
              test: /[\\/]node_modules[\\/]@hyperframes[\\/]player[\\/]/,
              priority: 15,
            },
            {
              name: "vendor-hyperframes",
              test: /[\\/]node_modules[\\/]@hyperframes[\\/]/,
              priority: 10,
            },
          ],
        },
      },
    },
  },
});
