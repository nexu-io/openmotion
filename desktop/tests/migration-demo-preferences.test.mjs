import assert from 'node:assert/strict';
import { test } from 'node:test';
import { mkdtempSync, readFileSync, realpathSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { applyMigrationPreferences, parseMigrationPreferences } from '../src/migration-demo-preferences.ts';

test('migration handoff accepts only the two enum preferences', () => {
  assert.deepEqual(parseMigrationPreferences('{"locale":"ja","theme":"system"}'), { locale: 'ja', theme: 'system' });
  assert.equal(parseMigrationPreferences(undefined), undefined);
  for (const value of ['{"locale":"not-supported"}', '{"theme":"default"}', '{"theme":"dark","apiKey":"SYNTHETIC"}', '[]', '{']) {
    assert.throws(() => parseMigrationPreferences(value), /Invalid local preference/);
  }
});

test('local preferences require application/readback and never reapply after receipt', async () => {
  const profile = mkdtempSync(path.join(realpathSync(tmpdir()), 'motion-prefs-test-'));
  try {
    const origin = 'http://127.0.0.1:4173';
    const calls = [];
    const win = { loadURL: async url => { calls.push(url); }, webContents: {
      getURL: () => origin, executeJavaScript: async script => { calls.push(script); return true; },
    } };
    const preferences = { locale: 'ja', theme: 'dark' };
    await applyMigrationPreferences(win, origin, profile, 'job', preferences);
    assert.equal(calls.length, 3);
    assert.match(calls[0], /motion\.studio\.locale/);
    assert.match(calls[0], /hf-studio-ui-preferences/);
    assert.equal(calls[1], origin);
    assert.match(calls[2], /root\.lang/);
    const receipt = JSON.parse(readFileSync(path.join(profile, 'migration-preferences-receipt.json'), 'utf8'));
    assert.deepEqual(receipt, { jobId: 'job', state: 'applied', preferences });
    await applyMigrationPreferences(win, origin, profile, 'job', preferences);
    assert.equal(calls.length, 3);
    await assert.rejects(applyMigrationPreferences(win, origin, profile, 'other', preferences), /mismatch/);
  } finally { rmSync(profile, { recursive: true, force: true }); }
});

test('does not issue a receipt if write/readback or reload fails; empty scope is local only', async () => {
  const profile = mkdtempSync(path.join(realpathSync(tmpdir()), 'motion-prefs-test-'));
  const origin = 'http://127.0.0.1:4173';
  try {
    const fail = { loadURL: async () => {}, webContents: { getURL: () => origin, executeJavaScript: async () => false } };
    await assert.rejects(applyMigrationPreferences(fail, origin, profile, 'job', { locale: 'ja' }), /could not be applied/);
    assert.throws(() => readFileSync(path.join(profile, 'migration-preferences-receipt.json')), /ENOENT/);
    let reloads = 0;
    const ok = { loadURL: async () => { reloads++; }, webContents: { getURL: () => origin, executeJavaScript: async () => true } };
    await assert.rejects(applyMigrationPreferences(ok, origin, profile, 'job', { theme: 'dark' }, () => { throw Error('reload not ready'); }), /reload not ready/);
    assert.throws(() => readFileSync(path.join(profile, 'migration-preferences-receipt.json')), /ENOENT/);
    reloads = 0;
    await applyMigrationPreferences(ok, origin, profile, 'job', {});
    assert.equal(reloads, 0);
    assert.deepEqual(JSON.parse(readFileSync(path.join(profile, 'migration-preferences-receipt.json'), 'utf8')), { jobId: 'job', state: 'applied', preferences: {} });
    await assert.rejects(applyMigrationPreferences(ok, origin, profile, 'job', { locale: 'en' }), /mismatch/);
  } finally { rmSync(profile, { recursive: true, force: true }); }
});
