import { execFileSync } from "node:child_process";
import { mkdirSync, mkdtempSync, readFileSync, renameSync, rmSync, writeFileSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { expect, it } from "vitest";
import { inventoryProblems } from "../../scripts/boundary/inventory";
import { baselineFile, shellInventory } from "../../scripts/boundary/policy";

it.for([
  "missing-inventory",
  "duplicate-inventory",
  "grow-baseline",
  "rename-omit",
  "move-outside",
  "move-listed",
  "move-with-debt",
  "delete",
])("checks the shell inventory case %s", (name, context) => {
  const root = mkdtempSync(path.join(os.tmpdir(), "studio-inventory-"));
  context.onTestFinished(() => rmSync(root, { recursive: true, force: true }));
  function write(file: string, body: string) {
    mkdirSync(path.dirname(path.join(root, file)), { recursive: true });
    writeFileSync(path.join(root, file), body);
  }
  const git = (...args: string[]) => execFileSync("git", args, { cwd: root, encoding: "utf8" });
  git("init", "-q");
  const old = "studio/src/motion/shell.json";
  const dest =
    name === "rename-omit" || name === "move-listed"
      ? "studio/src/motion/renamed.json"
      : "studio/renamed.json";
  const importer = "studio/src/product.ts";
  const hasDebt = name === "move-with-debt";
  write(old, '{"shell":true}');
  write(importer, hasDebt ? 'import "./motion/shell.json"' : "");
  write(shellInventory, old + "\n");
  write(baselineFile, hasDebt ? importer + "\t" + old + "\n" : "");
  git("add", ".");
  git(
    "-c",
    "user.name=Fixture",
    "-c",
    "user.email=fixture@example.invalid",
    "-c",
    "commit.gpgSign=false",
    "commit",
    "-qm",
    "Initialize fixture",
  );
  let expected: string[] = [];
  if (name === "duplicate-inventory") {
    write(shellInventory, old + "\n" + old + "\n");
    expected = [`Remove duplicate paths from ${shellInventory}: ${old}`];
  } else if (name === "missing-inventory") {
    write(shellInventory, "");
    expected = [`Restore these existing shell files in ${shellInventory}: ${old}`];
  } else if (name === "grow-baseline") {
    write(importer, 'import "./motion/shell.json"');
    write(baselineFile, importer + "\t" + old + "\n");
    expected = [`Remove added entries from ${baselineFile}: ${importer}\t${old}`];
  } else if (name === "delete") {
    rmSync(path.join(root, old));
    write(shellInventory, "");
  } else {
    renameSync(path.join(root, old), path.join(root, dest));
    const registered = name === "move-listed" || hasDebt;
    write(shellInventory, registered ? dest + "\n" : "");
    if (!registered)
      expected = [
        `List the new path in ${shellInventory}: ${old} -> ${dest}. Shell inventory moves require platform owner approval.`,
      ];
    if (hasDebt) {
      write(importer, 'import "../renamed.json"');
      write(baselineFile, importer + "\t" + dest + "\n");
    }
  }
  const index = path.join(root, ".git/index");
  const before = readFileSync(index);
  expect(inventoryProblems(root)).toEqual(expected);
  expect(readFileSync(index)).toEqual(before);
  git("add", ".");
  git(
    "-c",
    "user.name=Fixture",
    "-c",
    "user.email=fixture@example.invalid",
    "-c",
    "commit.gpgSign=false",
    "commit",
    "-qm",
    "Update fixture",
  );
  expect(inventoryProblems(root)).toEqual(expected);
  git(
    "-c",
    "user.name=Fixture",
    "-c",
    "user.email=fixture@example.invalid",
    "-c",
    "commit.gpgSign=false",
    "commit",
    "--allow-empty",
    "-qm",
    "Record follow-up",
  );
  expect(inventoryProblems(root)).toEqual(expected);
});
