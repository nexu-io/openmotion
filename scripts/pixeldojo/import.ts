import { createHash } from 'node:crypto';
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
  onSubmitted?: (id: string) => void, name?: string) {
  const resume = kind === '--resume';
  if (!/^[a-f0-9]{8}(-[a-f0-9]{4}){3}-[a-f0-9]{12}$/.test(projectId)
    || !prompt?.trim() || (resume ? !/^job_[a-zA-Z0-9_-]+$/.test(prompt) || reference : !['image', 'video'].includes(kind))) {
    throw new Error('Expected a project UUID and either a generation request or --resume JOB_ID');
  }
  const label = name?.trim();
  if (name !== undefined && (!label || label.length > 196 || /[\x00-\x1f\x7f/\\]/u.test(label))) {
    throw new Error('Use --name with a short asset title (1–196 characters, no paths)');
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
  // Import receipts are workspace-wide but their payloads are project-specific.
  const requestId = 'pixeldojo-' + createHash('sha256').update(projectId + ':' + jobId).digest('hex');
  const title = label ?? (result.video ? 'PixelDojo video' : 'PixelDojo image');
  const args: ImportAssetsCloudInput = {
    action: 'import', projectId, requestId,
    items: [{ itemId: jobId, name: title + (result.video ? '.mp4' : '.jpg'), source: { kind: 'url', url: result.url } }],
  };
  return { name: 'openmotion_import_assets', arguments: args };
}

if (import.meta.main) {
  try {
    const [project, kind, prompt, ...rest] = process.argv.slice(2);
    const reference = rest[0] === '--name' ? undefined : rest.shift();
    if (rest.length && (rest.length !== 2 || rest[0] !== '--name')) {
      throw new Error('Expected an optional reference followed by --name "Asset title"');
    }
    const name = rest[1];
    const payload = await prepareImport(project, kind, prompt, reference, (id) => {
      const suffix = name ? ' with the same --name value' : '';
      console.error('Submitted ' + id + '. To resume use --resume ' + id + suffix);
    }, name);
    console.log(JSON.stringify(payload));
  } catch (error) {
    if (error instanceof Error) console.error(error.message);
    console.error('Check arguments, reference, key and PixelDojo activity before retrying. See scripts/pixeldojo/README.md.');
    process.exitCode = 1;
  }
}
