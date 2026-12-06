import { Scanner } from "@tailwindcss/oxide";
import { isUtf8 } from "node:buffer";
import { execFileSync } from "node:child_process";
import { existsSync, lstatSync, readFileSync, realpathSync } from "node:fs";
import { createRequire } from "node:module";
import path from "node:path";
import { build, isCSSRequest, mergeConfig, type InlineConfig, type Plugin } from "vite";
import { transform as parseStylesheet } from "lightningcss";
import { buildBrowserExport } from "../build-browser-export.mjs";
import { buildTemplateGuide, guideStylesheet } from "../build-template-guide.mjs";

const { DomUtils, parseDocument } = createRequire(
  import.meta.resolve("@hyperframes/lint/package.json"),
)("htmlparser2") as typeof import("htmlparser2");
const needle = "var(--motion-";
const gameCatalogs = new Set([
  "studio/src/i18n/game-studio-ui.json",
  "studio/src/i18n/opengame-stage1-ui.json",
]);

function motionSource(file: string, shell: ReadonlySet<string>) {
  return (
    file.startsWith("studio/src/") &&
    !shell.has(file) &&
    !file.startsWith("studio/src/motion/game/") &&
    !gameCatalogs.has(file)
  );
}

function trackedCandidates(root: string, shell: ReadonlySet<string>) {
  const entries = execFileSync("git", ["ls-files", "--stage", "-z"], {
    cwd: root,
    encoding: "utf8",
    maxBuffer: 32 * 1024 * 1024,
  })
    .split("\0")
    .filter(Boolean)
    .map((entry) => ({
      mode: entry.slice(0, 6),
      file: entry.slice(entry.indexOf("\t") + 1),
    }));
  const links = entries
    .filter(({ mode, file }) => mode === "120000" && motionSource(file, shell))
    .map(({ file }) => path.resolve(root, file))
    .filter((file) => existsSync(file))
    .map((file) => realpathSync(file));
  return entries
    .filter(({ mode, file }) => {
      if (!mode.startsWith("100")) return false;
      if (file.startsWith("studio/src/")) return motionSource(file, shell);
      const absolute = path.resolve(root, file);
      return (
        file.startsWith("studio/") ||
        links.some((dir) => absolute === dir || absolute.startsWith(dir + path.sep))
      );
    })
    .map(({ file }) => file);
}

// Binary data bytes from the MIME Sniffing standard, used only without a text loader.
function isBinaryDataByte(byte: number) {
  return byte <= 8 || byte === 11 || (byte >= 14 && byte <= 26) || (byte >= 28 && byte <= 31);
}

function isStyleAsset(file: string) {
  return isCSSRequest(file.toLowerCase()) || /\.(?:html?|svg)$/i.test(file);
}

export const motionTokenBaselineFile = "scripts/boundary/motion-token-baseline.json";

export function checkMotionTokenCount(
  current: number,
  baseline: number,
  previous: (number | { count: number; moves: string[] })[],
  migration?: { moves: string[]; references: ReadonlyMap<string, number> },
) {
  const file = motionTokenBaselineFile;
  const limits = previous.map((prior) => {
    const { count, moves } = typeof prior === "number" ? { count: prior, moves: [] } : prior;
    if (!migration) return count;
    const targets = new Set(
      migration.moves.filter((row) => !moves.includes(row)).map((row) => row.split("\t")[1]),
    );
    return [...targets].reduce(
      (sum, target) => sum + (migration.references.get(target) ?? 0),
      count,
    );
  });
  const limit = Math.min(baseline, ...limits);
  if (baseline > limit)
    throw new Error(
      `The baseline in ${file} exceeds the allowed limit. Restore it to ${limit} or fewer references.`,
    );
  if (current > baseline)
    throw new Error(
      `Legacy Motion token references increased from ${baseline} to ${current}. Remove the added references.`,
    );
  if (current < baseline)
    return `Legacy Motion token references decreased from ${baseline} to ${current}. Tighten ${file} to ${current}.`;
}

function observeTailwindInputs(plugin: Plugin, inputs: Set<string>, utilities: Set<string>) {
  const transform = plugin.transform;
  if (!transform || typeof transform === "function")
    throw new Error("Expected the Tailwind build transform.");
  const { handler } = transform;
  plugin.transform = {
    ...transform,
    async handler(code, id, ...rest) {
      const context = Object.create(this);
      context.addWatchFile = (file: string) => {
        inputs.add(file);
        this.addWatchFile(file);
      };
      const result = await handler.call(context, code, id, ...rest);
      const css = typeof result === "string" ? result : result?.code?.toString();
      if (css?.includes("--motion-")) {
        parseStylesheet({
          filename: id,
          code: Buffer.from(css),
          visitor: {
            Selector(parts) {
              for (const part of parts)
                if (part.type === "class" && part.name.includes(needle)) utilities.add(part.name);
            },
          },
        });
      }
      return result;
    },
  };
}

export async function motionTokenReferences(
  root: string,
  shell: ReadonlySet<string>,
  config: InlineConfig,
  additionalTextInputs: string[] = [],
) {
  const tracked = new Set(trackedCandidates(root, shell));
  const text = new Set(additionalTextInputs);
  const modules = new Set<string>();
  const tailwind = new Set<string>();
  const utilities = new Set<string>();
  function originalStyles(id: string, sources: (string | null)[]) {
    for (const source of sources) {
      if (!source) continue;
      // Tailwind's optimized maps make absolute names relative to the filesystem root.
      for (const base of [path.dirname(id), path.parse(root).root]) {
        const file = path.resolve(base, source);
        if (existsSync(file)) text.add(file);
      }
    }
  }
  const inspect: InlineConfig = {
    logLevel: "error",
    build: { write: false, reportCompressedSize: false },
    css: {
      devSourcemap: true,
      postcss: {
        plugins: [
          {
            postcssPlugin: "motion-token-css-inputs",
            Once(sheet) {
              sheet.walk((node) => {
                const file = node.source?.input.file;
                if (file) text.add(file);
              });
            },
          },
        ],
      },
    },
    plugins: [
      {
        name: "motion-token-inputs",
        enforce: "pre",
        configResolved({ plugins }) {
          for (const plugin of plugins)
            if (plugin.name === "@tailwindcss/vite:generate:build")
              observeTailwindInputs(plugin, tailwind, utilities);
        },
        transform(code, id) {
          const [file, query] = id.split("?", 2);
          const params = new URLSearchParams(query);
          const urlOnly =
            !params.has("raw") &&
            (params.has("url") || this.environment.config.assetsInclude(file));
          if (!urlOnly || isStyleAsset(file)) modules.add(file);
          if (urlOnly) return;
          if (code.includes(needle)) text.add(file);
          if (isCSSRequest(id)) originalStyles(file, this.getCombinedSourcemap().sources);
        },
      },
      {
        name: "motion-token-stylesheet-sources",
        generateBundle(_, bundle) {
          for (const output of Object.values(bundle)) {
            if (output.type !== "asset") continue;
            for (const file of output.originalFileNames) {
              if (isStyleAsset(file)) modules.add(path.resolve(this.environment.config.root, file));
            }
          }
        },
      },
    ],
  };
  await build(mergeConfig(config, inspect));
  for (const sources of [text, modules, tailwind]) {
    const files = [...sources];
    sources.clear();
    for (const file of files) {
      if (path.isAbsolute(file) && existsSync(file)) sources.add(realpathSync.native(file));
    }
  }
  const references = new Map<string, string[]>();
  const represented = new Set<string>();
  const scanOnly = new Map<string, string>();
  const scanner = new Scanner({});
  function names(source: string) {
    return Array.from(source.matchAll(/var\((--motion-[a-zA-Z0-9-]+)/g), (hit) => hit[1]);
  }
  function htmlNames(source: string) {
    const document = parseDocument(source, { withStartIndices: true, withEndIndices: true });
    const examples = DomUtils.filter((node) => {
      if (node.type !== "text") return false;
      for (let parent = node.parent; parent?.type === "tag"; parent = parent.parent)
        if (parent.name === "pre" || parent.name === "code") return true;
      return false;
    }, document);
    let countable = "";
    let cursor = 0;
    for (const { startIndex, endIndex } of examples) {
      if (startIndex === null || endIndex === null) continue;
      countable += source.slice(cursor, startIndex);
      cursor = endIndex + 1;
    }
    return names(countable + source.slice(cursor));
  }
  for (const absolute of [...new Set([...text, ...modules, ...tailwind])].sort()) {
    const file = path.relative(root, absolute).split(path.sep).join("/");
    if (!tracked.has(file) || !lstatSync(absolute, { throwIfNoEntry: false })?.isFile()) continue;
    const bytes = readFileSync(absolute);
    if (!bytes.includes(needle)) continue;
    if (!text.has(absolute) && (!isUtf8(bytes) || bytes.some(isBinaryDataByte))) continue;
    const source = bytes.toString("utf8");
    const loaded = text.has(absolute) || modules.has(absolute);
    if (loaded) references.set(file, /\.html?$/i.test(file) ? htmlNames(source) : names(source));
    if (tailwind.has(absolute)) {
      const candidates = scanner.getCandidatesWithPositions({
        content: source,
        extension: path.extname(file).slice(1),
      });
      for (const { candidate } of candidates) {
        if (!utilities.has(candidate)) continue;
        if (loaded) represented.add(candidate);
        else scanOnly.set(candidate, file);
      }
    }
  }
  // Tailwind emits one rule per candidate, including candidates repeated in test assertions.
  for (const [candidate, file] of scanOnly) {
    if (!represented.has(candidate))
      references.set(file, [...(references.get(file) ?? []), ...names(candidate)]);
  }
  return references;
}

export async function studioMotionTokenReferences(root: string, shell: ReadonlySet<string>) {
  const [browser, guide] = await Promise.all([
    buildBrowserExport(false),
    buildTemplateGuide(false),
  ]);
  const entries = [
    guideStylesheet,
    ...[browser, guide].flatMap(({ metafile }) => {
      if (!metafile)
        throw new Error("Expected esbuild input metadata for the Studio browser bundles.");
      return Object.keys(metafile.inputs).map((file) => path.resolve(root, file));
    }),
  ];
  return motionTokenReferences(
    root,
    shell,
    { configFile: path.join(root, "studio/vite.config.ts") },
    entries,
  );
}

if (import.meta.main) {
  const root = realpathSync(path.resolve(import.meta.dirname, "../.."));
  const shell = new Set(
    readFileSync(path.join(root, "scripts/boundary/shell-files.txt"), "utf8").trim().split(/\r?\n/),
  );
  const refs = await studioMotionTokenReferences(root, shell);
  if (process.argv.includes("--by-file"))
    console.log(JSON.stringify([...refs].map(([file, names]) => [file, names.length])));
  else console.log([...refs.values()].reduce((sum, names) => sum + names.length, 0));
}
