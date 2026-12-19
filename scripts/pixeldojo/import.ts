import { readFile } from 'node:fs/promises';
import { extname } from 'node:path';
import type { ImportAssetsCloudInput } from '../../shared/phase1-tools.ts';
import { PixelDojo } from './client.ts';

export async function prepareImport(projectId: string, kind: string, prompt: string, reference?: string) {
  if (!/^(project|[a-f0-9]{8}(-[a-f0-9]{4}){3}-[a-f0-9]{12})$/.test(projectId)
    || !['image', 'video'].includes(kind) || !prompt?.trim()) {
    throw new Error('Expected projectId, image or video, prompt and optional image path');
  }
  const api = new PixelDojo(process.env.PIXELDOJO_API_KEY ?? '');
  const video = kind === 'video';
  const model = video ? 'p-video' : reference ? 'p-image-edit' : 'p-image';
  const params: Record<string, unknown> = { prompt, aspect_ratio: '16:9' };
  if (video) Object.assign(params, { duration: 5, resolution: '720p' });
  if (reference) {
    const format = /\.(png|jpe?g|webp)$/i.exec(reference)?.[1]?.toLowerCase();
    if (!format) throw new Error('Select a PNG, JPEG or WebP reference');
    const file = new File([await readFile(reference)], 'reference' + extname(reference), {
      type: 'image/' + (format === 'jpg' ? 'jpeg' : format),
    });
    const image = await api.upload(file);
    if (video) params.image = image;
    else params.images = [image];
  }
  let jobId = '';
  const url = await api.run(model, params, { register: async (id) => { jobId = id; } });
  const args: ImportAssetsCloudInput = {
    action: 'import', projectId, requestId: jobId,
    items: [{ itemId: jobId, name: jobId + (video ? '.mp4' : '.jpg'), source: { kind: 'url', url } }],
  };
  return { name: 'openmotion_import_assets', arguments: args };
}

if (import.meta.main) {
  const [, , project, kind, prompt, reference] = process.argv;
  try {
    console.log(JSON.stringify(await prepareImport(project!, kind!, prompt!, reference)));
  } catch {
    console.error('Check project ID, prompt, reference, key and PixelDojo activity before retrying.');
    process.exitCode = 1;
  }
}
