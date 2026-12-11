import assert from 'node:assert/strict';
import test from 'node:test';
import path from 'node:path';
import { defaultDownloadPath } from '../src/download-paths.ts';

const dir = path.join(path.sep, 'home', 'user', 'Downloads');

test('a plain filename stays inside the preferred download directory', () => {
  assert.equal(defaultDownloadPath(dir, 'clip.mp4'), path.join(dir, 'clip.mp4'));
});

test('a filename that carries a path cannot move the save dialog elsewhere', () => {
  // Content-Disposition is remote input; a server-chosen name must not pick the directory.
  for (const filename of ['../../etc/passwd', '..\\..\\Windows\\System32\\cmd.exe', '/etc/shadow', 'C:\\temp\\x.exe']) {
    const resolved = defaultDownloadPath(dir, filename);
    assert.equal(path.dirname(resolved), dir, `filename ${filename}`);
  }
});

test('control characters and empty names fall back to a safe default', () => {
  assert.equal(defaultDownloadPath(dir, ''), path.join(dir, 'download'));
  assert.equal(defaultDownloadPath(dir, '   '), path.join(dir, 'download'));
  assert.equal(defaultDownloadPath(dir, '..'), path.join(dir, 'download'));
  assert.equal(defaultDownloadPath(dir, '.'), path.join(dir, 'download'));
  assert.equal(defaultDownloadPath(dir, 'bad\u0000name.bin'), path.join(dir, 'badname.bin'));
});

test('a traversal segment is stripped but the basename is kept', () => {
  assert.equal(defaultDownloadPath(dir, '../../report.pdf'), path.join(dir, 'report.pdf'));
});