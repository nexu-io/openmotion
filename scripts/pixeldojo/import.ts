import { open } from 'node:fs/promises';
import type { ImportAssetsCloudInput } from '../../shared/phase1-tools.ts';
import { PixelDojo } from './client.ts';

async function readReference(path: string) {
  const file = await open(path, 'r');
  try {
    const stat = await file.stat();
    if (!stat.isFile() || stat.size > 50 * 1024 ** 2) throw new Error('Expected a file up to 50 MB');
    const bytes = await file.readFile();
    const format = bytes.toString('hex', 0, 8) === '89504e470d0a1a0a' ? 'png'
      : bytes.toString('hex', 0, 3) === 'ffd8ff' ? 'jpeg'
      : bytes.toString('ascii', 0, 4) === 'RIFF' && bytes.toString('ascii', 8, 12) === 'WEBP' ? 'webp' : null;
    if (!format) throw new Error('Select a PNG, JPEG or WebP reference');
    return new File([bytes], 'reference.' + format, { type: 'image/' + format });
  } finally {
    await file.close();
  }
}

export async function prepareImport(projectId: string, kind: string, prompt: string, reference?: string,
  onSubmitted?: (id: string) => void) {
  const resume = kind === '--resume';
  if (!/^[a-f0-9]{8}(-[a-f0-9]{4}){3}-[a-f0-9]{12}$/.test(projectId)
    || !prompt?.trim() || (resume ? !/^job_[a-zA-Z0-9_-]+$/.test(prompt) || reference : !['image', 'video'].includes(kind))) {
    throw new Error('Expected a project UUID and either a generation request or --resume JOB_ID');
  }
  const api = new PixelDojo(process.env.PIXELDOJO_API_KEY ?? '');
  const video = kind === 'video';
  const model = video ? 'p-video' : reference ? 'p-image-edit' : 'p-image';
  const params: Record<string, unknown> = { prompt, aspect_ratio: '16:9' };
  if (video) Object.assign(params, { duration: 5, resolution: '720p' });
  if (reference) {
    const image = await api.upload(await readReference(reference));
    if (video) params.image = image;
    else params.images = [image];
  }
  const jobId = resume ? prompt : await api.submit(model, params);
  if (!resume) onSubmitted?.(jobId);
  const result = await api.wait(jobId);
  const args: ImportAssetsCloudInput = {
    action: 'import', projectId, requestId: jobId,
    items: [{ itemId: jobId, name: jobId + (result.video ? '.mp4' : '.jpg'), source: { kind: 'url', url: result.url } }],
  };
  return { name: 'openmotion_import_assets', arguments: args };
}

if (import.meta.main) {
  const [, , project, kind, prompt, reference, ...extra] = process.argv;
  try {
    if (extra.length) throw new Error('Unexpected arguments');
    const payload = await prepareImport(project, kind, prompt, reference,
      (id) => console.error('Submitted ' + id + '. To resume use --resume ' + id));
    console.log(JSON.stringify(payload));
  } catch {
    console.error('Check arguments, reference, key and PixelDojo activity before retrying. See scripts/pixeldojo/README.md.');
    process.exitCode = 1;
  }
}
