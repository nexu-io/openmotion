import { SourceMap, type SourceMapPayload } from "node:module";
import { rolldown } from "rolldown";
import { resolvedModuleSites, type studioModuleResolver } from "./references.ts";

type Site = Awaited<ReturnType<typeof resolvedModuleSites>>[number];
export type TransformedModule = {
  code: string;
  map: SourceMapPayload;
  define?: Record<string, string>;
};

function originalSite(sites: Site[], map: SourceMap, site: Site) {
  const origin = map.findEntry(site.line - 1, site.column);
  if (!("originalLine" in origin)) return;
  const line = origin.originalLine + 1;
  const column = origin.originalColumn;
  return sites.find(
    (s) =>
      (s.usage === site.usage || s.usage === "asset") &&
      (s.line < line || (s.line === line && s.column <= column)) &&
      (s.endLine > line || (s.endLine === line && s.endColumn > column)),
  );
}

async function resolveComputedCalls(
  file: string,
  transformed: TransformedModule,
  sites: Site[],
  resolve: ReturnType<typeof studioModuleResolver>,
) {
  const calls = sites.filter((site) => site.incomplete && site.call);
  if (!calls.length) return;
  const edits = calls.flatMap((site, index) => {
    const { start, argumentStart, argumentEnd, end } = site.call!;
    return [
      { start, end: argumentStart, text: "import(" },
      { start: argumentEnd, end, text: `, {with:{boundarySite:"${index}"}})` },
    ];
  });
  let code = transformed.code;
  for (const edit of edits.sort((a, b) => b.start - a.start)) {
    code = code.slice(0, edit.start) + edit.text + code.slice(edit.end);
  }
  const bundle = await rolldown({
    input: file,
    transform: { define: transformed.define },
    experimental: { importAttributes: true },
    logLevel: "silent",
    plugins: [
      {
        name: "trace-computed-module-target",
        load: () => code,
        async resolveId(id, importer, { attributes }) {
          if (!importer) return id;
          const site = calls[Number(attributes.boundarySite)];
          if (site) {
            for (const target of await resolve(file, { kind: "module", specifier: id }))
              site.targets.add(target);
          }
          return { id, external: true };
        },
      },
    ],
  });
  try {
    await bundle.generate({});
  } finally {
    await bundle.close();
  }
}

export async function importBudget(
  file: string,
  resolve: ReturnType<typeof studioModuleResolver>,
  transformed?: TransformedModule,
  hasRuntimeDebt = false,
) {
  const source = await resolvedModuleSites(file, resolve);
  const observed = new Map<string, Set<Site>>();
  const runtime = new Map<string, Set<string>>();
  function record(target: string, site: Site, usage?: Site["usage"]) {
    const sites = observed.get(target) ?? new Set();
    sites.add(site);
    observed.set(target, sites);
    if (!usage) return;
    const usages = runtime.get(target) ?? new Set();
    usages.add(usage);
    runtime.set(target, usages);
  }
  for (const site of source) {
    for (const target of site.targets) record(target, site, transformed ? undefined : site.usage);
  }
  if (transformed) {
    const map = new SourceMap(transformed.map);
    const built = await resolvedModuleSites(file, resolve, transformed.code);
    if (hasRuntimeDebt) await resolveComputedCalls(file, transformed, built, resolve);
    const claimed = new Map<string, Set<Site>>();
    for (const site of built) {
      const mapped = originalSite(source, map, site);
      for (const target of site.targets) {
        const used = claimed.get(target) ?? new Set<Site>();
        const original =
          mapped && !used.has(mapped) && (mapped.incomplete || mapped.targets.has(target))
            ? mapped
            : source.find(
                (s) =>
                  !used.has(s) &&
                  s.usage === site.usage &&
                  s.syntax === site.syntax &&
                  s.targets.has(target),
              );
        if (original) used.add(original);
        claimed.set(target, used);
        record(target, original ?? site, site.usage);
      }
    }
  }
  return {
    observed,
    count(target: string, hasStatic: boolean, dynamic: boolean) {
      let count = observed.get(target)?.size ?? 0;
      const usages = runtime.get(target);
      if (hasStatic && !usages?.has("static") && !usages?.has("asset")) count++;
      if (dynamic && !usages?.has("dynamic")) count++;
      return count;
    },
  };
}
