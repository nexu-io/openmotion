import assert from "node:assert/strict";
import path from "node:path";

/**
 * Apply the profile layer this package needs: a config-only override of the row
 * its bundle patch declares, plus the native action-card rows it extends.
 *
 * The plugin ships as a DSH profile bundle, so the row itself comes from
 * `cordis.patch.yml` in the package and only the per-installation paths stay in
 * the profile. A source installation from before the bundle contract inserted
 * the built entry by absolute path; that row is migrated here.
 */
export async function workspacePatch(text: string, root: string, data: string, node: string, inheritedModules: string[] = []) {
  const { parseDocument, isSeq, isMap } = await import("yaml");
  const doc = parseDocument(text);
  assert.equal(doc.errors.length, 0, "Invalid existing DSH profile YAML; preserve it for manual repair");
  assert(isSeq(doc.contents), "Expected a DSH patch list");
  const value = (row: unknown, key: string): unknown => (row as { get: (key: string) => unknown }).get(key);
  const modules = new Set(inheritedModules);
  const legacy: Array<{ row: any; list?: any }> = [];
  let override: any;
  for (const row of doc.contents.items) {
    if (!isMap(row)) continue;
    if (value(row, "id") === "mcp-openmotion" && value(row, "disabled") !== true)
      throw new Error("Disable the existing mcp-openmotion adapter before enabling the workspace plugin");
    const inserted = row.get("insert");
    const candidates: Array<{ candidate: any; list?: any }> = [{ candidate: row }];
    if (isSeq(inserted)) for (const item of inserted.items) candidates.push({ candidate: item, list: inserted });
    for (const { candidate, list } of candidates) {
      if (!isMap(candidate)) continue;
      if (typeof value(candidate, "name") === "string") modules.add(value(candidate, "name") as string);
      if (value(candidate, "id") === "mcp-openmotion" && value(candidate, "disabled") !== true)
        throw new Error("Disable the existing mcp-openmotion adapter before enabling the workspace plugin");
      if (value(candidate, "id") !== "openmotion-workspace") continue;
      if (typeof value(candidate, "name") === "string") legacy.push({ row: candidate, list });
      else {
        assert(!override, "Multiple OpenMotion workspace entries; select one before installation");
        override = candidate;
      }
    }
  }
  // Supported settings such as `templateSource` live on the legacy row and must
  // survive the move to the bundle override; only the installation paths change.
  const carried: Record<string, unknown> = {};
  for (const { row, list } of legacy) {
    for (const [key, wanted] of [["root", root], ["dataDirectory", data]]) {
      const existing = row.getIn(["config", key]);
      assert(typeof existing === "string" && path.resolve(existing) === wanted,
        "The profile uses another OpenMotion installation/workspace; keep it or choose a different profile");
    }
    const config = (row.toJS(doc) as { config?: Record<string, unknown> } | undefined)?.config;
    if (config !== undefined)
      for (const [key, value] of Object.entries(config))
        if (!["root", "dataDirectory", "node"].includes(key) && carried[key] === undefined) carried[key] = value;
    if (list === undefined) {
      doc.contents.items.splice(doc.contents.items.indexOf(row), 1);
      continue;
    }
    list.items.splice(list.items.indexOf(row), 1);
    const parent = doc.contents.items.find((item: any) => item?.get?.("insert") === list);
    if (list.items.length === 0 && parent !== undefined)
      doc.contents.items.splice(doc.contents.items.indexOf(parent), 1);
  }
  if (override) {
    for (const [key, wanted] of [["root", root], ["dataDirectory", data]]) {
      const existing = override.getIn(["config", key]);
      if (existing !== undefined)
        assert(typeof existing === "string" && path.resolve(existing) === wanted,
          "The profile uses another OpenMotion installation/workspace; keep it or choose a different profile");
    }
    for (const [key, value] of Object.entries(carried))
      if (override.getIn(["config", key]) === undefined) override.setIn(["config", key], value);
    override.setIn(["config", "root"], root);
    override.setIn(["config", "dataDirectory"], data);
    override.setIn(["config", "node"], node);
    override.delete("disabled");
  } else {
    doc.add({ id: "openmotion-workspace", config: { root, dataDirectory: data, node, ...carried } });
  }
  const cards = [
    { id: "action-cards", name: "@deepseek-ai/dsh-action-cards" },
    { id: "client-ui-action-cards", name: "@deepseek-ai/dsh-client-ui-action-cards" },
  ].filter(entry => !modules.has(entry.name));
  if (cards.length) doc.add({ insert: cards });
  return doc.toString();
}

/** Select a profile bundle in the manifest's ordered layer list, preserving every other field. */
export function profileManifestWithBundle(text: string, name = "openmotion-dsh"): string {
  const manifest = JSON.parse(text);
  const bundles: string[] = manifest.dsh?.profile?.bundles ?? [];
  if (bundles.includes(name)) return text;
  manifest.dsh = { ...manifest.dsh, profile: { ...manifest.dsh?.profile, bundles: [...bundles, name] } };
  return JSON.stringify(manifest, null, 2) + "\n";
}