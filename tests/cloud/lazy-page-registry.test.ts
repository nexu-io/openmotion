import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';

/**
 * `LAZY_PAGE_MODULE_PATHS` is maintained by hand next to the real lazy loaders and is consumed by
 * `studio/src/shellBoundary.test.ts` as the source of paths the static shell must not import. Nothing
 * checked that the listed modules still exist or that a loader still points at them, so a renamed or
 * deleted page would leave the boundary guard asserting an absence that can never fail.
 *
 * The list is read as text on purpose: importing `lazyPages.ts` would pull React and the chunk-reload
 * runtime into this test.
 */
const root = fileURLToPath(new URL('../../', import.meta.url));
const routerDir = path.join(root, 'studio/src/router');
const registrySource = readFileSync(path.join(routerDir, 'lazyPages.ts'), 'utf8');
const loaderSource = registrySource + readFileSync(path.join(routerDir, 'pageImports.ts'), 'utf8');

const listed = [...registrySource.matchAll(/^\s{2}'([\w./-]+\.tsx)',$/gm)].map(match => match[1]);
const loaded = new Set(
  [...loaderSource.matchAll(/import\('\.\.\/([\w./-]+)'\)/g)].map(match => match[1]),
);

test('the lazy page registry lists every path once', () => {
  assert.ok(listed.length > 0, 'no lazy page paths were parsed; the registry shape changed');
  assert.equal(new Set(listed).size, listed.length, 'LAZY_PAGE_MODULE_PATHS contains a duplicate entry');
});

test('every listed lazy page still exists', () => {
  const missing = listed.filter(entry => !existsSync(path.join(root, 'studio/src', entry)));
  assert.deepEqual(missing, [], 'these LAZY_PAGE_MODULE_PATHS entries no longer exist under studio/src');
});

test('every listed lazy page is still loaded by a dynamic import', () => {
  const unloaded = listed.filter(entry => !loaded.has(entry.replace(/\.tsx$/, '')));
  assert.deepEqual(
    unloaded,
    [],
    'these LAZY_PAGE_MODULE_PATHS entries are not imported by lazyPages.ts or pageImports.ts',
  );
});