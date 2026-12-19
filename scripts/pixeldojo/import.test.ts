import assert from 'node:assert/strict';
import { test } from 'node:test';
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { prepareImport } from './import.ts';

test('builds import payloads with one submission per asset', async (t) => {
  const original = process.env.PIXELDOJO_API_KEY;
  process.env.PIXELDOJO_API_KEY = 'fixture';
  t.after(() => {
    if (original === undefined) delete process.env.PIXELDOJO_API_KEY;
    else process.env.PIXELDOJO_API_KEY = original;
  });
  const calls: string[] = [];
  t.mock.method(globalThis, 'fetch', async (url: string, options: RequestInit) => {
    assert.equal(options.redirect, 'error');
    if (url.endsWith('/upload')) return Response.json({ url: 'https://example.org/reference.jpg' });
    if (options.method === 'GET') {
      assert.equal(url, 'https://pixeldojo.ai/api/v1/jobs/job_123');
      return Response.json({ jobId: 'job_123', status: 'completed', output: calls.at(-1)?.endsWith('p-video/run')
        ? { video: 'https://example.org/movie.mp4' } : { images: ['https://example.org/image.jpg'] } });
    }
    calls.push(url);
    const video = url.endsWith('p-video/run');
    const params = JSON.parse(String(options.body));
    if (calls.length > 2) assert.equal(video ? params.image : params.images[0], 'https://example.org/reference.jpg');
    return Response.json({ jobId: 'job_123', status: 'pending' });
  });
  await assert.rejects(prepareImport('bad', 'image', 'Boat'));
  const dir = await mkdtemp(join(tmpdir(), 'pixeldojo-'));
  t.after(() => rm(dir, { recursive: true, force: true }));
  const file = join(dir, 'sample.png');
  await writeFile(file, 'sample');
  for (const ref of [undefined, file]) {
    for (const kind of ['image', 'video']) {
      const result = await prepareImport('project', kind, 'Boat', ref);
      assert.equal(result.name, 'openmotion_import_assets');
      assert.equal(result.arguments.requestId, 'job_123');
      assert.equal(result.arguments.items[0]?.source.kind, 'url');
    }
  }
  assert.deepEqual(calls.map(url => url.split('/').at(-2)), ['p-image', 'p-video', 'p-image-edit', 'p-video']);
});
