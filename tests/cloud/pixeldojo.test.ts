import assert from 'node:assert/strict';
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { prepareImport } from '../../scripts/pixeldojo/import.ts';
import { phase1Tools, validateInput } from '../../shared/phase1-tools.ts';

const project = '22222222-2222-4222-8222-222222222222';

test('PixelDojo generation and import', async (t) => {
  const original = process.env.PIXELDOJO_API_KEY;
  process.env.PIXELDOJO_API_KEY = 'fixture-key';
  const dir = await mkdtemp(join(tmpdir(), 'pixeldojo-'));
  t.after(() => {
    if (original === undefined) delete process.env.PIXELDOJO_API_KEY;
    else process.env.PIXELDOJO_API_KEY = original;
    return rm(dir, { recursive: true, force: true });
  });
  const file = join(dir, 'sample.png');
  const calls: string[] = [];
  let fail = false;
  const send = t.mock.method(globalThis, 'fetch', async (url: string, options: RequestInit) => {
    assert.equal(new URL(url).origin, 'https://pixeldojo.ai');
    assert.equal(options.redirect, 'error');
    const headers = new Headers(options.headers);
    assert.equal(headers.get('authorization'), 'Bearer fixture-key');
    if (url.endsWith('/upload')) {
      assert.ok(options.body instanceof FormData);
      return Response.json({ url: 'https://example.org/reference.jpg' });
    }
    if (options.method === 'GET') {
      assert.equal(url, 'https://pixeldojo.ai/api/v1/jobs/job_123');
      return Response.json({ jobId: 'job_123', status: 'completed', output: calls.at(-1)?.endsWith('p-video/run')
        ? { video: 'https://example.org/movie.mp4' } : { images: ['https://example.org/image.jpg'] } });
    }
    calls.push(url);
    assert.ok(headers.get('idempotency-key'));
    if (fail) throw new TypeError('Connection lost');
    const video = url.endsWith('p-video/run');
    const params = JSON.parse(String(options.body));
    assert.equal(params.prompt, 'Boat');
    if (video) assert.equal(params.duration, 5);
    if (calls.length > 2) assert.equal(video ? params.image : params.images[0], 'https://example.org/reference.jpg');
    return Response.json({ jobId: 'job_123', status: 'pending' });
  });

  await t.test('rejects invalid input before any upload or charge', async () => {
    await writeFile(file, 'not an image');
    await assert.rejects(prepareImport('bad', 'image', 'Boat'));
    await assert.rejects(prepareImport(project, 'video', 'Boat', file));
    await assert.rejects(prepareImport(project, '--resume', 'bad'));
    await assert.rejects(prepareImport(project, 'image', ' '));
    assert.equal(send.mock.callCount(), 0);
  });
  await writeFile(file, Buffer.from('89504e470d0a1a0a', 'hex'));
  for (const ref of [undefined, file]) {
    for (const kind of ['image', 'video']) {
      await t.test(kind + (ref ? ' with reference' : ' from text'), async () => {
        const result = await prepareImport(project, kind, 'Boat', ref);
        const tool = phase1Tools.find(entry => entry.name === 'openmotion_import_assets');
        assert.ok(tool);
        assert.equal(result.name, tool.name);
        validateInput(tool.inputSchema, result.arguments);
        assert.equal(result.arguments.requestId, 'job_123');
        assert.equal(result.arguments.items[0]?.source.kind, 'url');
        assert.ok(!JSON.stringify(result).includes('fixture-key'));
        const replay = await prepareImport(project, '--resume', 'job_123');
        assert.deepEqual(replay, result);
      });
    }
  }
  assert.deepEqual(calls.map(url => url.split('/').at(-2)), ['p-image', 'p-video', 'p-image-edit', 'p-video']);
  await t.test('never retries a paid submission after a network error', async () => {
    fail = true;
    await assert.rejects(prepareImport(project, 'image', 'Boat'), /Connection lost/);
    assert.equal(calls.length, 5);
  });
});
