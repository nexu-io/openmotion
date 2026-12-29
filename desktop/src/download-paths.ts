import path from 'node:path';

const FALLBACK_FILENAME = 'download';
// eslint-disable-next-line no-control-regex
const CONTROL_CHARACTERS = /[\u0000-\u001f\u007f]/g;

/**
 * Builds the save dialog's default path from a remote filename.
 *
 * `Content-Disposition` is chosen by the server, so the name is untrusted: `path.join` would
 * collapse a `..` inside it and move the dialog to another directory. Keep only the basename,
 * drop control characters (a NUL truncates the path on some platforms) and fall back to a
 * neutral name when nothing usable remains.
 */
export function defaultDownloadPath(preferredDir: string, rawFilename: string | null | undefined): string {
  const withoutControls = String(rawFilename ?? '').replace(CONTROL_CHARACTERS, '').trim();
  const normalizedSeparators = withoutControls.replace(/\\/g, '/');
  const basename = path.posix.basename(normalizedSeparators).trim();
  const filename =
    !basename || basename === '.' || basename === '..' ? FALLBACK_FILENAME : basename;
  return path.join(preferredDir, filename);
}