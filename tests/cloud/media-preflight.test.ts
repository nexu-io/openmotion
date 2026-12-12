import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdtempSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import config from "../../.harness/config.json" with { type: "json" };

const command = config.verify.tests.find((suite) => suite.id === "cloud")?.run;
assert.ok(command);

for (const { ffmpeg, ffprobe, expected } of [
  { ffmpeg: "missing", ffprobe: "missing", expected: "ffmpeg, ffprobe" },
  { ffmpeg: "missing", ffprobe: "ffprobe", expected: "ffmpeg" },
  { ffmpeg: "ffmpeg", ffprobe: "missing", expected: "ffprobe" },
  { ffmpeg: "broken", ffprobe: "ffprobe", expected: "ffmpeg" },
  { ffmpeg: "ffmpeg", ffprobe: "ffmpeg", expected: "ffprobe" },
  { ffmpeg: "ffmpeg", ffprobe: "ffprobe", expected: "" },
]) {
  test(`cloud harness with ffmpeg=${ffmpeg}, ffprobe=${ffprobe}`, (t) => {
    const dir = mkdtempSync(join(tmpdir(), "media preflight "));
    t.after(() => rmSync(dir, { recursive: true, force: true }));
    symlinkSync(process.execPath, join(dir, "node"));
    const script = (name: string, body: string) =>
      writeFileSync(join(dir, name), `#!/bin/sh\n${body}\n`, { mode: 0o755 });
    script("npm", 'echo "$*"');
    script("broken", 'echo "$0" >&2; exit 1');
    for (const name of ["ffmpeg", "ffprobe"]) {
      script(name, `[ "$1" = -version ] && echo "${name} version test"`);
    }
    const args = ["--noprofile", "--norc", "-eo", "pipefail", "-c", command];
    const result = spawnSync("/bin/bash", args, {
      cwd: new URL("../../", import.meta.url),
      encoding: "utf8",
      env: {
        PATH: dir,
        HYPERFRAMES_FFMPEG_PATH: join(dir, ffmpeg),
        HYPERFRAMES_FFPROBE_PATH: join(dir, ffprobe),
      },
    });
    assert.equal(result.status, expected ? 1 : 0, result.stderr);
    if (expected) {
      assert.ok(result.stderr.includes(`Missing or unusable: ${expected}.`), result.stderr);
      assert.match(result.stderr, /brew install ffmpeg/);
      assert.ok(!result.stderr.includes(dir));
      assert.equal(result.stdout, "");
    } else {
      assert.equal(result.stdout, "run build:studio\nrun test:cloud\n");
    }
  });
}
