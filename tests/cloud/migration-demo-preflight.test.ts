import assert from 'node:assert/strict';
import { test } from 'node:test';
import { sha256Hex } from '../../src/studio/etag.ts';
import { buildProjectZip } from '../../src/services/project-archive-service.ts';
import { MAX_TEXT_FILE_BYTES } from '../../src/services/project-files-service.ts';
import {
  MIGRATION_DEMO_MAX_TEXT_BYTES, preflightMigrationArchive, cssWithoutComments,
  type MigrationPreflightReason,
} from '../../src/services/migration-demo-preflight.ts';

const html = (body = '<div id="title" data-start="0" data-duration="3" data-track-index="0">Synthetic</div>', head = '', root = ' data-no-timeline') =>
  '<!doctype html><html><head>' + head + '</head><body><div data-composition-id="root" data-width="1280" data-height="720" data-duration="3"' + root + '>' + body + '</div></body></html>';
const zip = (entries: Record<string, string | Buffer>) => buildProjectZip(new Map(Object.entries(entries).map(([name, bytes]) => [name, Buffer.from(bytes)])));
const check = (archive: Buffer, kind: 'motion' | 'unsupported' | 'unknown' = 'unknown', overrides: { title?: string; archiveSha256?: string; bytes?: number } = {}) =>
  preflightMigrationArchive({ title: 'Synthetic', archiveSha256: sha256Hex(archive), bytes: archive.length, archive, sourceKind: kind, ...overrides });
const rejected = async (archive: Buffer, reason: MigrationPreflightReason, kind: 'motion' | 'unsupported' | 'unknown' = 'unknown') =>
  assert.deepEqual(await check(archive, kind), { outcome: 'stay_on_old', reason });

test('only native, independently validated motion source is eligible', async () => {
  const valid = zip({ 'index.html': html() });
  assert.deepEqual(await check(valid), { outcome: 'eligible', version: 1 });
  await rejected(valid, 'UNSUPPORTED_KIND', 'unsupported');
  await rejected(zip({ 'index.html': '<html><body>Static design</body></html>' }), 'UNSUPPORTED_KIND');
  await rejected(zip({ 'screen.html': html() }), 'MISSING_ENTRY');
  await rejected(zip({ 'index.html': html(undefined, '', '') }), 'RENDER_LINT');
  // The native linter rejects a structurally invalid timed element even
  // though this has valid dimensions, an entry and a no-timeline marker.
  await rejected(zip({ 'index.html': html('<div id="row" data-start="0">Untimed</div>') }), 'RENDER_LINT');
});

test('frozen digest, UTF-8, metadata and text bounds fail closed', async () => {
  const valid = zip({ 'index.html': html() });
  assert.deepEqual(await check(valid, 'motion', { archiveSha256: 'a'.repeat(64) }), { outcome: 'stay_on_old', reason: 'ARCHIVE_MISMATCH' });
  assert.deepEqual(await check(valid, 'motion', { title: 'x'.repeat(101) }), { outcome: 'stay_on_old', reason: 'INVALID_TITLE' });
  await rejected(zip({ 'index.html': Buffer.from(html(), 'utf16le') }), 'INVALID_UTF8');
  await rejected(zip({ 'index.html': html(), 'project.json': '{bad' }), 'INVALID_METADATA');
  await rejected(zip({ 'index.html': html(), 'Project.json': '{"name":"Synthetic"}' }), 'INVALID_METADATA');
  await rejected(zip({ 'index.html': html(), 'hyperframes.json': '{"entry":"index.html","width":"large"}' }), 'INVALID_METADATA');
  assert.equal(MIGRATION_DEMO_MAX_TEXT_BYTES, MAX_TEXT_FILE_BYTES);
  await rejected(zip({ 'index.html': html(), 'notes.txt': Buffer.alloc(MAX_TEXT_FILE_BYTES + 1, 65) }), 'TEXT_SIZE');
});

test('CSS comment lexing preserves quoted delimiters and ordinary declarations', () => {
  const source = '.before{content:"/*"} .caption{color:red} .after{content:"*/"}';
  assert.equal(cssWithoutComments(source), source);
  assert.equal(cssWithoutComments('/* actual author note */' + source), ' ' + source);
});

test('resource references and unverified runtime dependencies stay on old', async () => {
  await rejected(zip({ 'index.html': html('<img src="missing.png" data-start="0" data-duration="3">') }), 'MISSING_REFERENCE');
  await rejected(zip({ 'index.html': html(undefined, '<link rel="stylesheet" href="style.css">') }), 'MISSING_REFERENCE');
  await rejected(zip({ 'index.html': html(undefined, '<style>body{background:url(no.png)}</style>') }), 'MISSING_REFERENCE');
  // Preserve normal quoted text containing comment delimiters. Actual
  // comments are skipped, but the adjacent declarations still get checked.
  const css = '/* author note */ .caption:before{content:"/* example */"} .caption{background:url(no.png)}';
  await rejected(zip({ 'index.html': html(undefined, '<style>' + css + '</style>') }), 'MISSING_REFERENCE');
  assert.deepEqual(await check(zip({ 'index.html': html(undefined, '<style>.caption:before{content:"/* example */"}</style>') })), { outcome: 'eligible', version: 1 });
  await rejected(zip({ 'index.html': html(undefined, '<link rel="stylesheet" href="notes.txt">'), 'notes.txt': 'not CSS' }), 'UNSUPPORTED_CONTENT');
  await rejected(zip({ 'index.html': html(), 'deck.html': '<html><body>Deck</body></html>' }), 'UNSUPPORTED_CONTENT');
  await rejected(zip({ 'index.html': html('<img src="https://example.invalid/p.png" data-start="0" data-duration="3">') }), 'OFFLINE_POLICY');
  await rejected(zip({ 'index.html': html(undefined, '<script>fetch("https://example.invalid/data")</script>') }), 'OFFLINE_POLICY');
  await rejected(zip({ 'index.html': html('<img src="style.css" data-start="0" data-duration="3">'), 'style.css': 'body{}' }), 'INVALID_MEDIA');
});

test('invalid media is never accepted, and a missing decoder fails closed', {
  skip: !process.env.MOTION_MIGRATION_DEMO_FFMPEG,
}, async () => {
  const archive = zip({ 'index.html': html('<img src="bad.png" data-start="0" data-duration="3">'), 'bad.png': Buffer.from('not a PNG') });
  await rejected(archive, 'INVALID_MEDIA');
  assert.deepEqual(await preflightMigrationArchive({ title: 'Synthetic', bytes: archive.length,
    archiveSha256: sha256Hex(archive), archive }, 'ffmpeg'), { outcome: 'stay_on_old', reason: 'PREFLIGHT_UNAVAILABLE' });
  assert.deepEqual(await preflightMigrationArchive({ title: 'Synthetic', bytes: archive.length,
    archiveSha256: sha256Hex(archive), archive }, '/nonexistent-demo-decoder'), { outcome: 'stay_on_old', reason: 'PREFLIGHT_UNAVAILABLE' });
});
