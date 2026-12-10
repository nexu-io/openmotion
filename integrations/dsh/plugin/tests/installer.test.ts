import { describe, expect, test } from "vitest";
import { parse } from "yaml";
import { profileManifestWithBundle, workspacePatch } from "../../profile.ts";

const root = "/srv/openmotion";
const data = "/srv/openmotion-data";
const node = "/usr/local/bin/node";

const row = (output: string, id: string) => (parse(output) as any[]).filter((entry) => entry.id === id);

describe("DSH profile patch", () => {
  test("migrates a legacy absolute-path insert to a bundle override", async () => {
    const legacy = [
      "- insert:",
      "    - id: openmotion-workspace",
      "      name: /srv/openmotion/integrations/dsh/dist/plugin/lib/index.js",
      "      config:",
      "        root: /srv/openmotion",
      "        dataDirectory: /srv/openmotion-data",
      "        templateSource: hosted",
      "",
    ].join("\n");
    const output = await workspacePatch(legacy, root, data, node);
    expect(output).not.toContain("dist/plugin/lib/index.js");
    expect(row(output, "openmotion-workspace")).toEqual([
      { id: "openmotion-workspace", config: { root, dataDirectory: data, templateSource: "hosted", node } },
    ]);
  });

  test("keeps one override and refreshes the node executable", async () => {
    const existing = [
      "- id: openmotion-workspace",
      "  config:",
      "    root: /srv/openmotion",
      "    dataDirectory: /srv/openmotion-data",
      "    node: /old/node",
      "    templateSource: hosted",
      "",
    ].join("\n");
    const found = row(await workspacePatch(existing, root, data, node), "openmotion-workspace");
    expect(found).toHaveLength(1);
    expect(found[0].config.node).toBe(node);
    expect(found[0].config.templateSource).toBe("hosted");
  });

  test("refuses a profile bound to another installation", async () => {
    const other = [
      "- id: openmotion-workspace",
      "  config:",
      "    root: /elsewhere",
      "    dataDirectory: /elsewhere/data",
      "",
    ].join("\n");
    await expect(workspacePatch(other, root, data, node)).rejects.toThrow(/another OpenMotion/);
  });

  test("adds the native action cards only when the profile does not inherit them", async () => {
    const inherited = await workspacePatch("[]", root, data, node, [
      "@deepseek-ai/dsh-action-cards",
      "@deepseek-ai/dsh-client-ui-action-cards",
    ]);
    expect(inherited).not.toContain("@deepseek-ai/dsh-action-cards");
    expect(await workspacePatch("[]", root, data, node)).toContain("@deepseek-ai/dsh-action-cards");
  });
});

describe("profile manifest", () => {
  test("selects the bundle once and preserves every other field", () => {
    const manifest = JSON.stringify(
      {
        name: "dsh-profile-example",
        dependencies: { example: "^1.0.0" },
        dsh: { profile: { bundles: ["@deepseek-ai/dsh-base"] } },
      },
      null,
      2,
    ) + "\n";
    const selected = profileManifestWithBundle(manifest);
    const parsed = JSON.parse(selected);
    expect(parsed.dsh.profile.bundles).toEqual(["@deepseek-ai/dsh-base", "openmotion-dsh"]);
    expect(parsed.dependencies).toEqual({ example: "^1.0.0" });
    expect(profileManifestWithBundle(selected)).toBe(selected);
  });
});