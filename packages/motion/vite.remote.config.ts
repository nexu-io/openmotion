import { fileURLToPath } from "node:url";
import { federation } from "@module-federation/vite";
import { defineConfig } from "vite";
import { motionPackageGraph } from "../../scripts/boundary/motion-package-graph.ts";
import { createStudioBrowserConfig } from "../../studio/vite.config.ts";
import pkg from "./package.json" with { type: "json" };

const studio = createStudioBrowserConfig();
const entry = fileURLToPath(new URL("./src/remote.ts", import.meta.url));
const frameworks = ["react", "react-dom", "react-router"] as const;

function share(requiredVersion: string) {
  return { singleton: true, strictVersion: true, requiredVersion, import: false as const };
}

export default defineConfig({
  ...studio,
  base: "./",
  publicDir: false,
  plugins: [
    ...studio.plugins,
    federation({
      name: "od_motion",
      filename: "remoteEntry.js",
      dts: false,
      manifest: true,
      exposes: { "./App": entry },
      shared: {
        ...Object.fromEntries(frameworks.map((name) => [name, share(pkg.peerDependencies[name])])),
        "react/jsx-runtime": share(pkg.peerDependencies.react),
        "react-dom/client": share(pkg.peerDependencies["react-dom"]),
      },
    }),
    motionPackageGraph(),
  ],
  worker: { plugins: () => [motionPackageGraph(true)] },
  build: {
    rolldownOptions: { input: entry },
    outDir: fileURLToPath(new URL("../../.artifacts/motion-remote", import.meta.url)),
    emptyOutDir: true,
    manifest: true,
  },
});
