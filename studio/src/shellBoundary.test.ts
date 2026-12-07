import { existsSync, globSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { collectStaticImportGraph as collectRoutingGraph } from "../../scripts/check-routing";
import { escapeRegex } from "./utils/regex";
import { getHistoryShortcutLabel } from "./utils/historyShortcuts";
import { settingsSectionLabel } from "./motion/runtime/settingsMeta";
import { LAZY_PAGE_MODULE_PATHS } from "./motion/router/lazyPages";
import { readWorkspacePage } from "./motion/navigation/workspacePageRouting";
import {
  isWorkspacePageOpen,
  resolveActiveWorkspaceRoute,
  resolveNavTrackingPage,
  resolveRouteArrival,
  workspaceRouteRegistry,
} from "./motion/router/routeRegistry";
import {
  collectRuntimeSpecifiers,
  resolveRelativeModule,
  resolveStudioModule,
} from "./shellBoundaryTestHelpers";

const studioSrcDir = import.meta.dirname;
const studioDir = path.resolve(studioSrcDir, "..");

function collectStaticImportGraph(entryFile: string): {
  files: Set<string>;
  externals: Set<string>;
} {
  const files = new Set<string>([entryFile]);
  const externals = new Set<string>();
  const queue = [entryFile];

  while (queue.length > 0) {
    const current = queue.shift()!;
    if (!/\.(?:[cm]?[jt]sx?)$/i.test(current)) continue;
    const source = readFileSync(current, "utf8");
    for (const specifier of collectRuntimeSpecifiers(source, current)) {
      const resolved = resolveStudioModule(studioDir, current, specifier);
      if (resolved) {
        if (!files.has(resolved)) {
          files.add(resolved);
          queue.push(resolved);
        }
      } else if (!specifier.startsWith(".")) {
        externals.add(specifier);
      }
    }
  }

  return { files, externals };
}

describe("Studio entry shell dependency boundary", () => {
  it("uses the host session event for account changes", () => {
    const files = globSync("**/*.{ts,tsx}", {
      cwd: studioSrcDir,
      exclude: ["**/*.test.{ts,tsx}"],
    });
    const offenders = files.filter((file) =>
      readFileSync(path.join(studioSrcDir, file), "utf8").includes("motion:account-changed"),
    );
    expect(offenders).toEqual([]);
  });

  it("resolves Studio-root imports in both static graphs", () => {
    const fixtureDir = mkdtempSync(path.join(tmpdir(), "studio-shell-graph-"));
    try {
      const entry = path.join(fixtureDir, "entry.ts");
      writeFileSync(entry, 'import "/src/utils/regex.js?fixture";\n');
      const expectedFiles = new Set([entry, path.join(studioSrcDir, "utils/regex.ts")]);

      expect(collectRoutingGraph(entry).files).toEqual(expectedFiles);
      expect(collectStaticImportGraph(entry).files).toEqual(expectedFiles);
    } finally {
      rmSync(fixtureDir, { recursive: true, force: true });
    }
  });

  it("keeps early Explore discovery independent of React, the page and the routing catalog", () => {
    const graph = collectStaticImportGraph(path.resolve(studioSrcDir, "startStudio.ts"));
    for (const file of [
      "main.tsx",
      "motion/ExploreStudios.tsx",
      "motion/router/lazyPages.ts",
      "../../shared/studio-catalog.ts",
    ]) {
      expect(graph.files.has(path.resolve(studioSrcDir, file)), file).toBe(false);
    }
    expect(graph.externals.has("react")).toBe(false);
  });

  it("keeps @hyperframes/parsers barrel, heavy editor helpers, and lazy workspace pages out of main.tsx static graph", () => {
    const mainEntry = path.resolve(studioSrcDir, "main.tsx");
    const graph = collectStaticImportGraph(mainEntry);

    // Positive traversal controls so a broken resolver cannot make negative assertions pass vacuously.
    expect(graph.files.has(path.resolve(studioSrcDir, "motion/MotionApp.tsx"))).toBe(true);
    expect(
      graph.files.has(path.resolve(studioSrcDir, "motion/navigation/WorkspaceFrame.tsx")),
    ).toBe(true);
    expect(graph.files.has(path.resolve(studioSrcDir, "motion/router/RouteViewport.tsx"))).toBe(
      true,
    );
    expect(graph.externals.has("react")).toBe(true);

    const forbiddenExternals = [
      "@hyperframes/parsers",
      "@babel/parser",
      "recast",
      "esprima",
      "acorn",
      "cssomnom",
      "linkedom",
      "@mcp-b/global",
    ];
    for (const pkg of forbiddenExternals) {
      expect(graph.externals.has(pkg), `main.tsx must not statically import ${pkg}`).toBe(false);
    }
    const hyperframesImports = [...graph.externals].filter((pkg) =>
      pkg.startsWith("@hyperframes/"),
    );
    expect(
      hyperframesImports,
      `main.tsx must not statically import @hyperframes/* runtime packages`,
    ).toEqual([]);

    const forbiddenEditorModules = [
      "motion/MotionStudioHost.tsx",
      "motion/navigation/WorkspaceSearchResults.tsx",
      "motion/navigation/ImageMegaMenu.tsx",
      "motion/navigation/VideoMegaMenu.tsx",
      "motion/navigation/AudioNavMenu.tsx",
      "motion/navigation/ScenarioMegaMenu.tsx",
      "motion/skillCatalog.ts",
      "motion/model-hubs/gemini-4/videos.json",
      "../../shared/black-friday-references.json",
      "player/store/playerStore.ts",
      "player/lib/thumbnailPageLifecycle.ts",
      "webmcp/polyfill.ts",
      "utils/sourcePatcher.ts",
      "utils/studioHelpers.ts",
      "i18n/sourceCatalog.ts",
      "i18n/skill-library/index.ts",
      ...LAZY_PAGE_MODULE_PATHS,
    ];
    for (const rel of forbiddenEditorModules) {
      const fullPath = path.resolve(studioSrcDir, rel);
      expect(existsSync(fullPath), `guarded module must exist: ${rel}`).toBe(true);
      expect(graph.files.has(fullPath), `main.tsx must not statically import ${rel}`).toBe(false);
    }

    // Ensure no raw Studio i18n locale JSON files or per-locale virtual bundles are statically pulled into main.tsx.
    const i18nDirs = ["i18n", "motion/i18n"].map(
      (dir) => path.resolve(studioSrcDir, dir) + path.sep,
    );
    for (const file of graph.files) {
      expect(
        file.endsWith(".json") && i18nDirs.some((dir) => file.startsWith(dir)),
        `main.tsx must not statically import locale dictionary JSON: ${file}`,
      ).toBe(false);
    }
    for (const ext of graph.externals) {
      expect(
        ext.startsWith("virtual:openmotion-i18n/locale/"),
        `main.tsx must load per-locale virtual chunks dynamically, not statically: ${ext}`,
      ).toBe(false);
    }
  });

  it("keeps WorkspaceBreadcrumb decoupled from SettingsCenter", () => {
    const breadcrumb = path.resolve(studioSrcDir, "motion/navigation/WorkspaceBreadcrumb.tsx");
    const settingsCenter = path.resolve(studioSrcDir, "legacy-shell/settings/SettingsCenter.tsx");
    const graph = collectStaticImportGraph(breadcrumb);
    expect(graph.files.has(path.resolve(studioSrcDir, "motion/runtime/settingsMeta.ts"))).toBe(
      true,
    );
    expect(graph.files.has(settingsCenter)).toBe(false);
  });

  it("keeps ExploreStudios decoupled from heavy ModelHub showcase catalogs", () => {
    const explore = path.resolve(studioSrcDir, "motion/ExploreStudios.tsx");
    const graph = collectStaticImportGraph(explore);
    expect(
      graph.files.has(path.resolve(studioSrcDir, "motion/campaign/ExploreBlackFridayHero.tsx")),
    ).toBe(true);
    expect(
      graph.files.has(
        path.resolve(studioSrcDir, "motion/campaign/ExploreBlackFridaySpotlight.tsx"),
      ),
    ).toBe(true);
    for (const heavyModule of [
      "motion/modelHubs.ts",
      "motion/gemini4Videos.ts",
      "motion/model-hubs/curatedCases.ts",
    ]) {
      expect(
        graph.files.has(path.resolve(studioSrcDir, heavyModule)),
        `ExploreStudios must not statically import ${heavyModule}`,
      ).toBe(false);
    }
  });

  it("captures side-effect imports and resolves bundler .js -> .ts/.tsx specifiers", () => {
    const sample = [
      'import "@hyperframes/parsers";',
      'import type { Foo } from "type-only-pkg";',
      'import { type Bar } from "inline-type-only-pkg";',
      'import { type Baz, realValue } from "mixed-pkg";',
      'export { helper } from "./utils/regex.js";',
      'export type { SettingsSectionMeta } from "./motion/runtime/settingsMeta.js";',
    ].join("\n");

    expect(collectRuntimeSpecifiers(sample, "virtual.tsx")).toEqual([
      "@hyperframes/parsers",
      "mixed-pkg",
      "./utils/regex.js",
    ]);

    expect(resolveRelativeModule(path.resolve(studioSrcDir, "main.tsx"), "./utils/regex.js")).toBe(
      path.resolve(studioSrcDir, "utils/regex.ts"),
    );
    expect(
      resolveRelativeModule(
        path.resolve(studioSrcDir, "components/editor/PropertyPanelFlat.tsx"),
        "./propertyPanelAudioFxGroup.js",
      ),
    ).toBe(path.resolve(studioSrcDir, "components/editor/propertyPanelAudioFxGroup.tsx"));
  });

  it("preserves extracted lightweight shell helper behavior", () => {
    expect(escapeRegex("a+b*(c)?[d]")).toBe("a\\+b\\*\\(c\\)\\?\\[d\\]");
    expect(getHistoryShortcutLabel("undo")).toMatch(/^(?:Cmd|Ctrl)\+Z$/);
    expect(getHistoryShortcutLabel("redo")).toMatch(/^(?:Cmd|Ctrl)\+Shift\+Z$/);
    expect(settingsSectionLabel("providers")).toBe("Model providers");
    expect(settingsSectionLabel("brand-kit")).toBe("Settings");
  });
});

describe("workspace route registry", () => {
  it("marks only editor, explore, and assets as keepAlive", () => {
    const keepAliveIds = workspaceRouteRegistry.filter((r) => r.keepAlive).map((r) => r.id);
    expect(keepAliveIds.sort()).toEqual(["assets", "editor", "explore"]);
  });

  it("resolves active routes, tracking pages, and arrival views consistently", () => {
    const explore = readWorkspacePage("");
    expect(
      resolveActiveWorkspaceRoute(explore, { templatesPage: false, standaloneMcp: false }).id,
    ).toBe("explore");
    expect(resolveNavTrackingPage(explore, { templatesPage: false, standaloneMcp: false })).toBe(
      "explore",
    );
    expect(resolveRouteArrival(explore, false)).toBe("explore");
    expect(isWorkspacePageOpen(explore, false)).toBe(true);

    const cinemaScene = readWorkspacePage("?page=cinema&scene=text-to-video");
    expect(
      resolveActiveWorkspaceRoute(cinemaScene, { templatesPage: false, standaloneMcp: false }).id,
    ).toBe("studio");
    expect(
      resolveNavTrackingPage(cinemaScene, { templatesPage: false, standaloneMcp: false }),
    ).toBe("creative_studio");
    expect(resolveRouteArrival(cinemaScene, false)).toBeNull();

    const cinemaLanding = readWorkspacePage("?page=cinema");
    expect(
      resolveActiveWorkspaceRoute(cinemaLanding, { templatesPage: false, standaloneMcp: false }).id,
    ).toBe("cinema");
    expect(resolveRouteArrival(cinemaLanding, false)).toBe("cinema");

    const gameStudio = readWorkspacePage("?page=game");
    expect(
      resolveActiveWorkspaceRoute(gameStudio, { templatesPage: false, standaloneMcp: false }).id,
    ).toBe("not-found");
    expect(resolveRouteArrival(gameStudio, false)).toBeNull();

    const editor = readWorkspacePage("?project=project", "#project/project");
    expect(
      resolveActiveWorkspaceRoute(editor, { templatesPage: false, standaloneMcp: false }).id,
    ).toBe("editor");
    expect(isWorkspacePageOpen(editor, false)).toBe(false);

    const mcp = readWorkspacePage("?page=mcp");
    expect(resolveActiveWorkspaceRoute(mcp, { templatesPage: false, standaloneMcp: true }).id).toBe(
      "mcp",
    );
    expect(resolveNavTrackingPage(mcp, { templatesPage: false, standaloneMcp: true })).toBe("mcp");
  });
});
