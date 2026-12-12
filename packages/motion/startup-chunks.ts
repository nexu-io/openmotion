import type { ChunkingContext, CodeSplittingGroup, OutputBundle } from "rolldown";
import { fileURLToPath } from "node:url";

const app = fileURLToPath(new URL("./src/App.ts", import.meta.url));
const explore = fileURLToPath(
  new URL("../../studio/src/motion/ExploreStudios.tsx", import.meta.url),
);
const editor = fileURLToPath(
  new URL("../../studio/src/motion/MotionStudioHost.tsx", import.meta.url),
);
const editorApp = fileURLToPath(new URL("../../studio/src/App.tsx", import.meta.url));

function staticDependencies(root: string, context: ChunkingContext) {
  const ids = new Set([root]);
  for (const id of ids) {
    for (const dependency of context.getModuleInfo(id)?.importedIds ?? []) ids.add(dependency);
  }
  return ids;
}

function hasOtherRoute(id: string, context: ChunkingContext) {
  const callers = new Set([id]);
  for (const caller of callers) {
    if (caller === explore) continue;
    const module = context.getModuleInfo(caller);
    if (!module || module.isEntry || module.dynamicImporters.length) return true;
    for (const importer of module.importers) callers.add(importer);
  }
  return false;
}

function hasNonEditorCaller(id: string, context: ChunkingContext) {
  const callers = new Set([id]);
  for (const caller of callers) {
    if (caller === editor || caller === editorApp) continue;
    const module = context.getModuleInfo(caller);
    if (!module || module.isEntry) return true;
    for (const importer of [...module.importers, ...module.dynamicImporters]) callers.add(importer);
  }
  return false;
}

export function startupChunkGroups(): CodeSplittingGroup[] {
  let mountIds: Set<string> | undefined;
  let exploreIds: Set<string> | undefined;
  let editorIds: Set<string> | undefined;
  const classify = (id: string, context: ChunkingContext) => {
    mountIds ??= staticDependencies(app, context);
    exploreIds ??= staticDependencies(explore, context);
    editorIds ??= new Set([
      ...staticDependencies(editor, context),
      ...staticDependencies(editorApp, context),
    ]);
    if (id === app) return;
    if (mountIds.has(id)) return "motionMount";
    if (exploreIds.has(id)) {
      if (!hasOtherRoute(id, context)) return "ExploreStudios";
      return editorIds.has(id) ? "exploreStudioShared" : "exploreShared";
    }
    if (id === editor || id === editorApp || !editorIds.has(id)) return;
    return hasNonEditorCaller(id, context) ? "studioEditorShared" : "studioEditorCore";
  };
  return [
    {
      debugName: "startup",
      name(id, context) {
        const name = classify(id, context);
        return name === "studioEditorShared" ? undefined : name;
      },
      includeDependenciesRecursively: false,
    },
    {
      debugName: "editor-shared",
      name: (id, context) =>
        classify(id, context) === "studioEditorShared" ? "studioEditorShared" : undefined,
      includeDependenciesRecursively: false,
      entriesAware: true,
    },
  ];
}

export function exploreStartupGraph(bundle: OutputBundle) {
  const chunks = Object.values(bundle).filter((output) => output.type === "chunk");
  const entry = chunks.find((chunk) => chunk.isEntry && chunk.facadeModuleId === app);
  if (!entry) throw new Error("Missing Motion mount entry");
  const route = chunks.find((chunk) => chunk.facadeModuleId === explore);
  if (!route) throw new Error("Missing Explore route entry");
  const pending = new Set([entry.fileName, route.fileName]);
  const modules = [];
  for (const file of pending) {
    const chunk = bundle[file];
    if (chunk?.type !== "chunk") throw new Error(`Missing startup chunk: ${file}`);
    const forbidden = chunk.moduleIds.find((id) =>
      /(?:studio[/]src[/]App\.tsx|MotionStudioHost\.tsx|thumbnailScheduler\.ts|CrashFeedbackPrompt\.tsx|StudioFeedbackCard\.tsx|templateHandoff\.ts|deferredGlyphs\.ts|McpConnectionPage\.tsx|OpenMotionAgentTools\.tsx|webmcp[/]registrar\.|shared[/]webmcp-tools\.|node_modules[/](?:@mcp-b|@modelcontextprotocol)[/])/.test(
        id,
      ),
    );
    if (forbidden) throw new Error(`Non-startup module in Explore graph: ${forbidden}`);
    const imports = chunk.imports.filter((name) => Object.hasOwn(bundle, name));
    for (const dependency of imports) pending.add(dependency);
    modules.push({
      file,
      imports,
      css: [...(chunk.viteMetadata?.importedCss ?? [])],
    });
  }
  return { schema: 1, entry: entry.fileName, explore: route.fileName, modules };
}
