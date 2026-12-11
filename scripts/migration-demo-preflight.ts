// Bundle this isolated, offline fixture checker with esbuild for the old demo.
// It accepts only frozen bytes on stdin; never reads project paths or calls a server.
import { readFileSync } from 'node:fs';
import { preflightMigrationArchive, MIGRATION_DEMO_MAX_BYTES } from '../src/services/migration-demo-preflight.ts';

async function main() {
  const raw = readFileSync(0);
  // Include the bounded base64 representation and a small title/manifest.
  if (raw.length > Math.ceil(MIGRATION_DEMO_MAX_BYTES * 4 / 3) + 4096) {
    return { outcome: 'stay_on_old', reason: 'ARCHIVE_SIZE' };
  }
  const value: unknown = JSON.parse(raw.toString('utf8'));
  if (!value || typeof value !== 'object') throw new Error('invalid input');
  const { title, bytes, archiveSha256, archiveBase64, sourceKind } = value as Record<string, unknown>;
  if (typeof title !== 'string' || typeof bytes !== 'number' || typeof archiveSha256 !== 'string' ||
      typeof archiveBase64 !== 'string' || !['motion', 'unsupported', 'unknown'].includes(String(sourceKind))) throw new Error('invalid input');
  return preflightMigrationArchive({ title, bytes, archiveSha256, archive: Buffer.from(archiveBase64, 'base64'),
    sourceKind: sourceKind as 'motion' | 'unsupported' | 'unknown' });
}

void main().then(result => console.log(JSON.stringify(result))).catch(() => {
  console.log(JSON.stringify({ outcome: 'stay_on_old', reason: 'PREFLIGHT_UNAVAILABLE' }));
});
