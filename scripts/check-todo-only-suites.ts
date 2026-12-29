import assert from 'node:assert/strict';
import { readFile, readdir } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { isMain } from '../shared/entry.ts';
import ts from 'typescript';

const root = fileURLToPath(new URL('../', import.meta.url));
const TEST_FILE_RE = /\.test\.(?:[cm]?[jt]sx?)$/i;

/**
 * A `*.test.*` file that defines cases but schedules none of them reports green while proving
 * nothing. `it.todo`/`test.todo` and `it.skip`/`test.skip` are still useful inside a suite that
 * also has real cases, so this only rejects a file whose every case is disabled.
 */
interface TestCaseCounts {
  readonly total: number;
  readonly disabled: number;
}

async function collectTestFiles(directory: string, into: string[]): Promise<void> {
  let entries;
  try {
    entries = await readdir(directory, { withFileTypes: true });
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === 'ENOENT') return;
    throw error;
  }
  for (const entry of entries) {
    if (entry.name === 'node_modules' || entry.name === 'dist' || entry.name === 'build') continue;
    const full = path.join(directory, entry.name);
    if (entry.isDirectory()) await collectTestFiles(full, into);
    else if (entry.isFile() && TEST_FILE_RE.test(entry.name)) into.push(full);
  }
}

const CASE_NAMES = new Set(['it', 'test', 'specify']);
const GROUP_NAMES = new Set(['describe', 'suite', 'context']);

/** Reduce `it.todo(...)`, `it.skip(...)`, `it.only.skip(...)` to its base name and modifiers. */
function calleeRootAndModifiers(callee: ts.Expression): { root: string | null; modifiers: string[] } {
  let base: ts.Expression = callee;
  const modifiers: string[] = [];
  while (ts.isPropertyAccessExpression(base)) {
    modifiers.push(base.name.text);
    base = base.expression;
  }
  return { root: ts.isIdentifier(base) ? base.text : null, modifiers };
}

/**
 * Count case-defining calls. `it`/`test`/`specify` are the three Vitest spellings; `describe`,
 * `suite` and `context` are grouping blocks, so they are not counted as cases themselves.
 *
 * A case is disabled when its own modifier chain carries `todo`/`skip`, or when it sits inside a
 * grouping block whose chain does. `describe.skip('suite', () => { it('x', fn) })` schedules
 * nothing, so its cases must count as disabled or the guard would pass the exact silent-green
 * suite it exists to catch.
 */
export function countTestCases(sourceText: string, fileName = 'test.ts'): TestCaseCounts {
  const sourceFile = ts.createSourceFile(fileName, sourceText, ts.ScriptTarget.Latest, false, ts.ScriptKind.TS);
  let total = 0;
  let disabled = 0;

  const visit = (node: ts.Node, groupDisabled: boolean): void => {
    let disabledInside = groupDisabled;
    if (ts.isCallExpression(node)) {
      const { root, modifiers } = calleeRootAndModifiers(node.expression);
      const selfDisabled = modifiers.some(modifier => modifier === 'todo' || modifier === 'skip');
      if (root && CASE_NAMES.has(root)) {
        total += 1;
        if (groupDisabled || selfDisabled) disabled += 1;
      }
      // A disabled grouping block disables every case in its body.
      if (root && GROUP_NAMES.has(root) && selfDisabled) disabledInside = true;
    }
    ts.forEachChild(node, child => visit(child, disabledInside));
  };
  visit(sourceFile, false);

  return { total, disabled };
}

/** Reject a test file that declares cases but schedules none of them. */
export function assertNoTodoOnlySuite(counts: TestCaseCounts, displayPath: string): void {
  assert.ok(
    !(counts.total > 0 && counts.disabled === counts.total),
    `${displayPath} defines ${counts.total} test case(s) and every one is todo/skip, so the suite reports green while asserting nothing. Replace the placeholders with real cases or remove the file.`,
  );
}

export async function checkTodoOnlySuites(): Promise<void> {
  const files: string[] = [];
  for (const folder of ['studio/src', 'studio/tests', 'tests', 'packages', 'gateway', 'desktop/tests', 'integrations']) {
    await collectTestFiles(path.resolve(root, folder), files);
  }
  assert.ok(files.length > 0, 'No test files were found; the todo-only guard cannot inspect anything.');

  for (const file of files) {
    const counts = countTestCases(await readFile(file, 'utf8'), file);
    assertNoTodoOnlySuite(counts, path.relative(root, file).split(path.sep).join('/'));
  }
}

if (isMain(import.meta.url)) {
  await checkTodoOnlySuites();
  console.log('No test file is entirely todo/skip placeholders.');
}