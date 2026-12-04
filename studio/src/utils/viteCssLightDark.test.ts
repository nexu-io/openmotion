import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";

/**
 * Vite 8 minifies CSS with Lightning CSS, which lowers `light-dark()` for the default cssTarget into
 * `--lightningcss-light/dark` variables. Those do not follow `color-scheme: inherit`, so dockview's
 * `color-scheme: dark` theme class would keep dock panels on dark values in the light theme. Every
 * Vite build that ships Studio or Open Design UI CSS excludes that lowering. The built output itself
 * is checked by `scripts/check-built-css.mjs` after the CI build.
 */
const configs = [
  "studio/vite.config.ts",
  "packages/open-design-ui/vite.config.ts",
  "scripts/build-open-design-ui.mjs",
];

describe("Vite CSS minification keeps light-dark() native", () => {
  it.each(configs)("%s excludes Lightning CSS light-dark() lowering", (file) => {
    const config = readFileSync(resolve(import.meta.dirname, "../../..", file), "utf8");
    expect(config).toMatch(/^import \{ Features \} from ['"]lightningcss['"];?$/m);
    expect(config).toMatch(/\bcss:\s*\{[\s\S]*?\blightningcss:\s*\{\s*exclude:\s*Features\.LightDark\s*\}/);
  });
});
