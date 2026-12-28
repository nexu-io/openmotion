import test from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import { isLocaleJsonFile } from '../studio/vite-i18n-plugin.ts';
import { I18N_EXTENSION_SOURCES } from '../studio/src/i18n/manifest.ts';

test('every shared multi-locale i18n source is watched for HMR', () => {
  const repoRoot = process.cwd();
  let shared = 0;
  for (const source of I18N_EXTENSION_SOURCES) {
    if (source.kind !== 'multi-locale-json' || !source.path.startsWith('shared/')) continue;
    shared += 1;
    assert.ok(
      isLocaleJsonFile(path.resolve(repoRoot, source.path)),
      `${source.path} is registered but not watched for HMR`,
    );
  }
  assert.ok(shared >= 2, 'expected the shared asset-name and scenario-media modules');
});

test('the allowlist still covers studio module files and ignores others', () => {
  const repoRoot = process.cwd();
  assert.ok(isLocaleJsonFile(path.resolve(repoRoot, 'studio/src/i18n/mcp-ui.json')));
  assert.equal(isLocaleJsonFile(path.resolve(repoRoot, 'studio/src/i18n/manifest.ts')), false);
  assert.equal(isLocaleJsonFile(path.resolve(repoRoot, 'shared/not-registered.json')), false);
});