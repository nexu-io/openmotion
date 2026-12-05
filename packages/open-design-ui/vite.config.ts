import react from "@vitejs/plugin-react";
import tailwindcss from "@tailwindcss/vite";
import { Features } from "lightningcss";
import { fileURLToPath } from "node:url";
import { defineConfig } from "vite";

export default defineConfig({
  root: fileURLToPath(new URL(".", import.meta.url)),
  plugins: [react(), tailwindcss()],
  resolve: { alias: { "open-design-ui": fileURLToPath(new URL(".", import.meta.url)) } },
  // Keep light-dark() native: Vite 8's Lightning CSS minifier would otherwise lower it into
  // --lightningcss-* variables that ignore `color-scheme: inherit` (see studio/vite.config.ts).
  css: { lightningcss: { exclude: Features.LightDark } },
  build: {
    outDir: fileURLToPath(new URL("../../dist/open-design-ui-site", import.meta.url)),
    emptyOutDir: true,
    // Vite 8 bundles with Rolldown, which rejects the object form of `manualChunks`.
    rolldownOptions: {
      output: {
        codeSplitting: {
          groups: [
            {
              name: "syntax-highlighting",
              test: /[\\/]node_modules[\\/]@lezer[\\/](?:javascript|highlight)[\\/]/,
            },
          ],
        },
        assetFileNames: (asset) =>
          asset.names.includes("registry.json") ? "registry.json" : "assets/[name]-[hash][extname]",
      },
    },
  },
});
