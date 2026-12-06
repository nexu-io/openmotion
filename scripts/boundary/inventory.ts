import { execFileSync } from "node:child_process";
import { copyFileSync, existsSync, mkdtempSync, rmSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import {
  baselineFile,
  shellInventory,
  shellMovesFile,
  consume,
  listedFiles,
  motionPackageGraphBaselineFile,
  occurrences,
} from "./policy.ts";

function git(cwd: string, args: string[], index?: string, input?: string) {
  return execFileSync("git", args, {
    cwd,
    encoding: "utf8",
    maxBuffer: 32 * 1024 * 1024,
    env: index ? { GIT_INDEX_FILE: index } : undefined,
    input,
    stdio: ["pipe", "pipe", "pipe"],
  });
}

function previousRows(checkout: string, ref: string, file: string) {
  if (!git(checkout, ["ls-tree", "--name-only", ref, "--", file]).trim()) return;
  return git(checkout, ["show", `${ref}:${file}`])
    .split(/\r?\n/)
    .filter(Boolean);
}

function renames(checkout: string, ref: string) {
  const temporary = mkdtempSync(path.join(os.tmpdir(), "studio-shell-index-"));
  const index = path.join(temporary, "index");
  try {
    const actualIndex = git(checkout, [
      "rev-parse",
      "--path-format=absolute",
      "--git-path",
      "index",
    ]).trim();
    copyFileSync(actualIndex, index);
    const untracked = git(checkout, ["ls-files", "--others", "--exclude-standard", "-z"], index);
    if (untracked)
      git(
        checkout,
        [
          "--literal-pathspecs",
          "add",
          "--intent-to-add",
          "--pathspec-from-file=-",
          "--pathspec-file-nul",
        ],
        index,
        untracked,
      );
    const records = git(
      checkout,
      ["diff", "--no-ext-diff", "-M30%", "-l0", "--diff-filter=R", "--name-status", "-z", ref],
      index,
    ).split("\0");
    const moves = new Map<string, string>();
    for (let i = 0; i + 2 < records.length; i += 3) moves.set(records[i + 1], records[i + 2]);
    return moves;
  } finally {
    rmSync(temporary, { recursive: true, force: true });
  }
}

export function inventoryProblems(checkout: string) {
  const rows = listedFiles(checkout, shellInventory);
  const shell = new Set(rows);
  const graphRows = existsSync(path.join(checkout, motionPackageGraphBaselineFile))
    ? listedFiles(checkout, motionPackageGraphBaselineFile)
    : [];
  const baselines = new Map([
    [baselineFile, listedFiles(checkout, baselineFile)],
    [motionPackageGraphBaselineFile, graphRows],
  ]);
  const problems = new Set<string>();
  for (const [file, count] of occurrences(graphRows)) {
    if (count > 1)
      problems.add(`Remove duplicate paths from ${motionPackageGraphBaselineFile}: ${file}`);
  }
  const approvedMoves = new Set<string>();
  const moveRows = existsSync(path.join(checkout, shellMovesFile))
    ? listedFiles(checkout, shellMovesFile)
    : [];
  for (const row of moveRows) {
    const columns = row.split("\t");
    if (columns.length !== 2 || columns.some((column) => !column.trim())) {
      problems.add(`Expected two tab-separated paths in ${shellMovesFile}: ${JSON.stringify(row)}`);
    } else if (approvedMoves.has(row)) {
      problems.add(`Remove duplicate moves from ${shellMovesFile}: ${JSON.stringify(row)}`);
    } else {
      approvedMoves.add(row);
    }
  }
  for (const [file, count] of occurrences(rows)) {
    if (count > 1) problems.add(`Remove duplicate paths from ${shellInventory}: ${file}`);
    if (!existsSync(path.join(checkout, file)))
      problems.add(`Remove or update missing shell path ${file} in ${shellInventory}.`);
  }
  if (!existsSync(path.join(checkout, ".git"))) return [...problems];
  const head = git(checkout, ["rev-list", "--first-parent", "-2", "HEAD"]).trim().split("\n");
  const target = git(checkout, [
    "for-each-ref",
    "--format=%(objectname)",
    "refs/remotes/origin/pilot/mfe",
  ]).trim();
  const refs = new Set(head);
  if (target) refs.add(target);
  if (!target || !previousRows(checkout, target, shellInventory)) {
    const initial = git(checkout, [
      "log",
      "-1",
      "--format=%H",
      "--diff-filter=A",
      "--",
      shellInventory,
    ]).trim();
    if (initial) refs.add(initial);
  }
  for (const ref of refs) {
    const priorShell = previousRows(checkout, ref, shellInventory) ?? [];
    const priorBaselines = [...baselines].flatMap(([file, current]) => {
      const prior = previousRows(checkout, ref, file);
      return prior ? [{ file, current, prior }] : [];
    });
    const priorMoves = new Set(previousRows(checkout, ref, shellMovesFile));
    const addedMoves = [...approvedMoves].filter((row) => !priorMoves.has(row));
    const removed = priorShell.filter(
      (file) => !shell.has(file) || !existsSync(path.join(checkout, file)),
    );
    const addedEntries = priorBaselines.some(({ current, prior }) => {
      const counts = occurrences(prior);
      return current.some((row) => !consume(counts, row));
    });
    if (!removed.length && !addedMoves.length && !addedEntries) continue;
    const moves = renames(checkout, ref);
    for (const old of removed) {
      const to = moves.get(old);
      if (to && !shell.has(to) && !approvedMoves.has(`${old}\t${to}`))
        problems.add(
          `List the new path in ${shellInventory}: ${old} -> ${to}. Shell inventory moves require platform owner approval.`,
        );
      else if (!to && existsSync(path.join(checkout, old)))
        problems.add(`Restore these existing shell files in ${shellInventory}: ${old}`);
    }
    for (const row of addedMoves) {
      const [old, to] = row.split("\t");
      if (!removed.includes(old) || moves.get(old) !== to || shell.has(to))
        problems.add(`Unmatched move in ${shellMovesFile}: ${row}`);
    }
    for (const { file, current, prior } of priorBaselines) {
      const counts = occurrences(
        prior.map((row) => {
          const paths = file === baselineFile ? row.split("\t") : [row];
          return paths.map((source) => moves.get(source) ?? source).join("\t");
        }),
      );
      for (const row of current) {
        if (!consume(counts, row)) problems.add(`Remove added entries from ${file}: ${row}`);
      }
    }
  }
  return [...problems];
}

if (import.meta.main) {
  const problems = inventoryProblems(process.cwd());
  if (problems.length) {
    console.error(problems.join("\n"));
    process.exitCode = 1;
  }
}
