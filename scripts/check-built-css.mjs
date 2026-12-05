// Check that built CSS keeps native light-dark().
//
// Vite 8 minifies CSS with Lightning CSS, which lowers light-dark() for its default cssTarget into
// --lightningcss-light/--lightningcss-dark variables. Those do not follow `color-scheme: inherit`, so
// dock panels (dockview pins `color-scheme: dark`) would render dark-theme colors in the light theme.
// The Vite configs exclude that lowering with `css.lightningcss.exclude: Features.LightDark`; this
// check reads the build output, so it also catches a minifier, target or dependency change that
// brings the lowering back.
//
// usage: node scripts/check-built-css.mjs [target...]   (default: every target; build them first)
import { readFile, readdir } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";

const root = fileURLToPath(new URL("../", import.meta.url));

// `minimum` is the number of native light-dark() calls in the current build. Lower it only when the
// sources use fewer light-dark() calls, never to accept lowered output.
export const builtCssTargets = {
  studio: { build: "npm run build:studio", directory: "studio/build/editor-assets", minimum: 90 },
  "open-design-ui": {
    build: "npm run build:open-design-ui",
    directory: "dist/open-design-ui/dist",
    file: "styles.css",
    minimum: 42,
  },
  "open-design-ui-site": {
    build: "npm run components:build",
    directory: "dist/open-design-ui-site/assets",
    minimum: 68,
  },
};

const occurrences = (text, needle) => text.split(needle).length - 1;

export async function checkBuiltCss(name, checkout = root) {
  const target = builtCssTargets[name];
  if (!target)
    throw new Error(
      `Unknown CSS target "${name}"; expected ${Object.keys(builtCssTargets).join(", ")}`,
    );
  const directory = path.join(checkout, target.directory);
  const files = await readdir(directory).catch((error) => {
    if (error.code === "ENOENT") return [];
    throw error;
  });
  const cssFiles = files
    .filter((file) => (target.file ? file === target.file : file.endsWith(".css")))
    .sort();
  if (!cssFiles.length) {
    return {
      name,
      files: 0,
      lightDark: 0,
      lowered: 0,
      problems: [`no CSS in ${target.directory}; run \`${target.build}\` first`],
    };
  }
  let lightDark = 0;
  let lowered = 0;
  const loweredFiles = [];
  for (const file of cssFiles) {
    const css = await readFile(path.join(directory, file), "utf8");
    lightDark += occurrences(css, "light-dark(");
    const variables = occurrences(css, "--lightningcss-");
    lowered += variables;
    if (variables) loweredFiles.push(`${file} (${variables})`);
  }
  const problems = [];
  if (lowered)
    problems.push(`${lowered} --lightningcss-* polyfill variable(s) in ${loweredFiles.join(", ")}`);
  if (lightDark < target.minimum)
    problems.push(`${lightDark} native light-dark() call(s); expected at least ${target.minimum}`);
  return { name, files: cssFiles.length, lightDark, lowered, problems };
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const names = process.argv.slice(2);
  for (const name of names.length ? names : Object.keys(builtCssTargets)) {
    const result = await checkBuiltCss(name);
    const summary = `${name}: ${result.files} CSS file(s), light-dark()=${result.lightDark}, --lightningcss-=${result.lowered}`;
    if (!result.problems.length) {
      console.log(`ok ${summary}`);
      continue;
    }
    process.exitCode = 1;
    console.error(`FAIL ${summary}`);
    for (const problem of result.problems) console.error(`  - ${problem}`);
    console.error(
      "  Keep `css.lightningcss.exclude: Features.LightDark` in the Vite config (see studio/vite.config.ts).",
    );
  }
}
