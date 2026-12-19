import { afterEach, describe, expect, test } from "vitest";
import { mkdir, mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { parse } from "yaml";
import { bundleDependencyPointsAt, supportedNodeVersion } from "../../install.ts";
import { profileManifestWithBundle, workspacePatch } from "../../profile.ts";

const root = "/srv/openmotion";
const data = "/srv/openmotion-data";
const node = "/usr/local/bin/node";

const row = (output: string, id: string) => (parse(output) as any[]).filter((entry) => entry.id === id);

describe("DSH runtime", () => {
  test("accepts the Node.js lines DSH 0.3 supports", () => {
    for (const version of ["24.22.3", "24.23.0", "26.13.1", "27.0.0"]) expect(supportedNodeVersion(version), version).toBe(true);
    for (const version of ["24.22.2", "25.9.0", "26.13.0", "26.7.0"]) expect(supportedNodeVersion(version), version).toBe(false);
  });
});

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

describe("profile bundle dependency", () => {
  let directory: string | undefined;
  afterEach(async () => {
    if (directory) await rm(directory, { recursive: true, force: true });
    directory = undefined;
  });

  async function layout() {
    directory = await mkdtemp(path.join(tmpdir(), "openmotion-dsh-installer-"));
    const plugin = path.join(directory, "checkout/integrations/dsh/dist/plugin");
    const profile = path.join(directory, "profiles/web");
    await mkdir(plugin, { recursive: true });
    await mkdir(profile, { recursive: true });
    return { plugin, profile };
  }

  test("accepts the recorded link to the build this installer produced", async () => {
    const { plugin, profile } = await layout();
    for (const scheme of ["link", "file"])
      expect(bundleDependencyPointsAt(scheme + ":" + path.relative(profile, plugin), plugin, profile)).toBe(true);
  });

  test("reinstalls when the dependency names a published tarball or another package", async () => {
    const { plugin, profile } = await layout();
    const specs = [
      undefined,
      "^0.1.0",
      "file:" + path.join(directory!, "openmotion-dsh-0.1.0.tgz"),
      "link:../elsewhere",
    ];
    for (const spec of specs) expect(bundleDependencyPointsAt(spec, plugin, profile), String(spec)).toBe(false);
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