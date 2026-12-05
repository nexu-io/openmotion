import test from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { appendFile, cp, mkdtemp, readFile, realpath, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { exportAdapters } from "../scripts/export-adapters.ts";

const source = fileURLToPath(new URL("../", import.meta.url));
// What the exporter reads from a runtime, plus the root contributor rules that must stay out of the plugins.
const runtimeInputs = [
  "package.json",
  "AGENTS.md",
  "CLAUDE.md",
  ".codex-plugin",
  "shared/mcp-release.json",
  "integrations/adapters",
  "skills",
  "docs",
  "packages/design-system",
];

test("local adapters ship the adapter documents, never the contributor rules at the runtime root", async (t) => {
  const directory = await realpath(await mkdtemp(path.join(tmpdir(), "motion-adapters-")));
  t.after(() => rm(directory, { recursive: true, force: true }));
  const runtime = path.join(directory, "runtime");
  // Copy tracked files only, so the temporary runtime holds what a source checkout delivers.
  const tracked = execFileSync("git", ["ls-files", "-z", "--", ...runtimeInputs], {
    cwd: source,
    encoding: "utf8",
  });
  for (const file of tracked.split("\0").filter(Boolean))
    await cp(path.join(source, file), path.join(runtime, file));
  // The exporter only checks that the stdio entry exists, and the source tree no longer has one.
  await writeFile(path.join(runtime, "mcp.ts"), "");

  const exportPlugins = async (name: string) => {
    const output = path.join(directory, name);
    const { hosts } = await exportAdapters(runtime, path.join(directory, "projects"), output);
    assert.deepEqual(hosts, ["codex", "claude", "workbuddy", "deepseek"]);
    return Promise.all(
      hosts.map(async (host) => {
        for (const document of ["AGENTS.md", "CLAUDE.md"]) {
          assert.equal(
            await readFile(path.join(output, host, "openmotion", document), "utf8"),
            await readFile(path.join(runtime, "integrations/adapters", document), "utf8"),
            `${host} ${document} must be the adapter document`,
          );
        }
        const { version } = JSON.parse(await readFile(path.join(runtime, "package.json"), "utf8"));
        return {
          host,
          archive: await readFile(path.join(output, `openmotion-${host}-${version}-local.zip`)),
        };
      }),
    );
  };

  const before = await exportPlugins("before");
  const marker = "od-harness:begin";
  await appendFile(
    path.join(runtime, "AGENTS.md"),
    `\n<!-- ${marker} -->\nContributor-only repository rules.\n<!-- od-harness:end -->\n`,
  );
  await writeFile(path.join(runtime, "CLAUDE.md"), "@AGENTS.md\n");
  const after = await exportPlugins("after");

  const adapterRules = await readFile(path.join(runtime, "integrations/adapters/AGENTS.md"));
  for (const [index, { host, archive }] of after.entries()) {
    assert(
      archive.equals(before[index].archive),
      `${host} ZIP must not change with the runtime root documents`,
    );
    // ZIP entries are stored uncompressed, so a byte search covers every file in the archive.
    assert(archive.includes(adapterRules), `${host} ZIP must carry the adapter AGENTS.md verbatim`);
    assert(!archive.includes(marker), `${host} ZIP must not carry the contributor block`);
  }
});
