import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.dirname(path.dirname(fileURLToPath(import.meta.url)));
const workflowPath = path.join(root, '.github', 'workflows', 'desktop-signed-config.yml');

function runBlockBody(source) {
  const lines = source.split('\n');
  const start = lines.findIndex((line) => line.trim() === 'run: |');
  assert.notEqual(start, -1, 'desktop-signed-config.yml must keep a run block');
  const indent = lines[start].length - lines[start].trimStart().length;
  const body = [];
  for (const line of lines.slice(start + 1)) {
    if (line.trim() === '') {
      body.push(line);
      continue;
    }
    const lineIndent = line.length - line.trimStart().length;
    if (lineIndent <= indent) break;
    body.push(line);
  }
  return body.join('\n');
}

test('desktop signed-config takes the free-form sequence input from the environment, not from script text', async () => {
  const source = await readFile(workflowPath, 'utf8');

  // A workflow_dispatch string input must never be interpolated into a `run:` body: GitHub
  // expands `${{ }}` before the shell parses the script, so a crafted value becomes shell syntax.
  assert.doesNotMatch(source, /SEQUENCE_OVERRIDE="\$\{\{\s*inputs\.sequence\s*\}\}"/);
  assert.match(source, /INPUT_SEQUENCE:\s*\$\{\{\s*inputs\.sequence\s*\}\}/);

  const body = runBlockBody(source);
  assert.doesNotMatch(body, /\$\{\{\s*inputs\./, 'run block must not interpolate workflow inputs');
  assert.doesNotMatch(body, /\$\{\{\s*github\.(?:ref|event_name)\s*\}\}/, 'run block must not interpolate ref context');
  assert.match(body, /SEQUENCE_OVERRIDE="\$\{INPUT_SEQUENCE\}"/);
});

test('desktop signed-config rejects a sequence value that is not a positive integer', async () => {
  const source = await readFile(workflowPath, 'utf8');
  const body = runBlockBody(source);

  // Validation must run before the value is appended to $GITHUB_OUTPUT, which is line-oriented:
  // an unchecked newline would let a caller define additional step outputs.
  assert.match(body, /\[\[ "\$\{SEQUENCE_OVERRIDE\}" =~ \^\[1-9\]\[0-9\]\*\$ \]\]/);
  const validationIndex = body.indexOf('SEQUENCE_OVERRIDE');
  const outputIndex = body.indexOf('>> "${GITHUB_OUTPUT}"');
  assert.notEqual(validationIndex, -1);
  assert.notEqual(outputIndex, -1);
  assert.ok(
    body.indexOf('must be a positive integer') < outputIndex,
    'sequence validation must happen before the value reaches $GITHUB_OUTPUT',
  );
});