import { build } from "esbuild";
import { copyFile, readFile } from "node:fs/promises";
import { fileURLToPath } from "node:url";
const root = new URL("../", import.meta.url);
export const guideStylesheet = fileURLToPath(new URL("studio/src/template-guide/page.css", root));

export async function buildTemplateGuide(write = true) {
  // Inline the maintained symbol paths so the same icons work inside opaque-origin guide sandboxes.
  const sprite = await readFile(new URL("packages/design-system/icons.svg", root), "utf8");
  const icons = Object.fromEntries(
    [
      "arrow-left-line",
      "arrow-right-line",
      "refresh-line",
      "file-copy-line",
      "file-text-line",
      "download-2-line",
      "external-link-line",
    ].map((name) => {
      const symbol = sprite.match(
        new RegExp('<symbol id="ri-' + name + '"[^>]*>([\\s\\S]*?)</symbol>'),
      );
      if (!symbol) throw new Error("Missing shared guide icon: " + name);
      return [name, symbol[1]];
    }),
  );
  const result = await build({
    absWorkingDir: fileURLToPath(root),
    write,
    metafile: !write,
    entryPoints: [fileURLToPath(new URL("studio/src/legacy-host/templateGuide.ts", root))],
    outfile: fileURLToPath(new URL("studio/build/guide-assets/viewer.js", root)),
    bundle: true,
    format: "iife",
    platform: "browser",
    target: "es2022",
    minify: true,
    define: { __OPENMOTION_GUIDE_ICONS__: JSON.stringify(icons) },
  });
  if (write) await copyFile(guideStylesheet, new URL("studio/build/guide-assets/viewer.css", root));
  return result;
}

if (import.meta.main) await buildTemplateGuide();
