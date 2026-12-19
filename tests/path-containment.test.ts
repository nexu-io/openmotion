import test from 'node:test';
import assert from 'node:assert/strict';
import { normalizeSafeProjectPath } from '../src/services/project-files-service.ts';
import { readProjectZip } from '../shared/project-zip.ts';
import { deflateZip } from '../shared/game-static-play.ts';

const isInvalidPathError = (error: unknown): boolean =>
  (error as { code?: string } | null | undefined)?.code === 'INVALID_PATH';

test('normalizeSafeProjectPath accepts portable paths and normalizes portable separators', () => {
  assert.equal(normalizeSafeProjectPath('index.html'), 'index.html');
  assert.equal(normalizeSafeProjectPath('assets/media/clip.mp4'), 'assets/media/clip.mp4');
  // Windows separators and a leading slash are normalized, never treated as escapes.
  assert.equal(normalizeSafeProjectPath('assets\\media\\clip.mp4'), 'assets/media/clip.mp4');
  assert.equal(normalizeSafeProjectPath('/index.html'), 'index.html');
  assert.equal(normalizeSafeProjectPath('./index.html'), 'index.html');
});

test('normalizeSafeProjectPath refuses traversal, hidden, ignored and malformed segments', () => {
  const refused = [
    '../escape.txt',
    'a/../../escape.txt',
    'a/./b.txt',
    'assets/../secrets.txt',
    // Dot-prefixed names are refused as a whole, not only the `.` and `..` segments.
    '.env',
    '.git/config',
    '.hidden/index.html',
    'node_modules/pkg/index.js',
    'renders/out.png',
    'output/out.png',
    'dist/bundle.js',
    'index.html\u0000.txt',
    'x'.repeat(241),
    '',
  ];

  for (const tried of refused) {
    assert.throws(
      () => normalizeSafeProjectPath(tried),
      isInvalidPathError,
      `expected INVALID_PATH for ${JSON.stringify(tried)}`,
    );
  }
});

test('normalizeSafeProjectPath applies the portable-name policy only to writable paths', () => {
  // Readable, but never writable: portable filesystems cannot store these names.
  assert.equal(normalizeSafeProjectPath('CON.txt'), 'CON.txt');
  assert.equal(normalizeSafeProjectPath('assets/name.'), 'assets/name.');

  for (const tried of ['CON.txt', 'assets/name.', 'lpt9.mjs', 'trailing-space ']) {
    assert.throws(
      () => normalizeSafeProjectPath(tried, true),
      isInvalidPathError,
      `expected INVALID_PATH for writable ${JSON.stringify(tried)}`,
    );
  }
});

test('readProjectZip refuses traversal entries, folded collisions and file/directory conflicts', () => {
  const archiveOf = (names: readonly string[]): Buffer =>
    deflateZip(names.map((name) => ({ name, data: Buffer.from(`payload:${name}`) })));

  assert.deepEqual([...readProjectZip(archiveOf(['index.html'])).keys()], ['index.html']);

  // The reader keeps dot-prefixed entry names; rejecting those is the project-path validator's job,
  // so the two controls are pinned separately rather than assumed to agree.
  assert.deepEqual([...readProjectZip(archiveOf(['.hidden'])).keys()], ['.hidden']);

  for (const entry of ['../escape.txt', 'a/../../escape.txt', 'C:\\evil.txt', 'nested\\win.txt']) {
    assert.throws(
      () => readProjectZip(archiveOf([entry])),
      /INVALID_PROJECT_ARCHIVE/,
      `expected rejection for entry ${JSON.stringify(entry)}`,
    );
  }

  // Case-folded duplicates would silently overwrite each other on Windows and macOS.
  assert.throws(
    () => readProjectZip(archiveOf(['A.txt', 'a.txt'])),
    /INVALID_PROJECT_ARCHIVE/,
  );

  // A file that is also a directory prefix cannot be represented on any portable filesystem.
  assert.throws(
    () => readProjectZip(archiveOf(['dir', 'dir/child.txt'])),
    /INVALID_PROJECT_ARCHIVE/,
  );
});
