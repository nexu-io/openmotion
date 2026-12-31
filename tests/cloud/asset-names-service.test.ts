import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import type { AuthContext } from '../../src/contracts/auth.ts';
import { CloudError, isCloudError } from '../../src/contracts/errors.ts';
import type { Database } from '../../src/db/client.ts';
import { AssetNamesService } from '../../src/services/asset-names-service.ts';
import type { CommitProjectFilesInput, ProjectFilesService } from '../../src/services/project-files-service.ts';
import { fileContentVersion } from '../../src/studio/etag.ts';

const PROJECT_ID = '33333333-3333-4333-8333-333333333333';
const MANIFEST = 'motion-assets.json';
const HERO = 'assets/hero.png';
const LOGO = 'assets/logo.png';

const auth: AuthContext = {
  workspaceId: '11111111-1111-4111-8111-111111111111',
  userId: 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',
  role: 'owner',
  scopes: ['workspace:admin'],
  authMode: 'dev',
  authMethod: 'session_cookie',
};

function manifest(...assets: Array<{ path: string; name: string }>): string {
  return JSON.stringify({ assets });
}

/** Text files with the commit preconditions of ProjectFilesService. */
function createHarness(initialManifest?: string) {
  const texts = new Map<string, string>();
  if (initialManifest !== undefined) texts.set(MANIFEST, initialManifest);
  const revision = 'current-revision';
  let beforeCommit: (() => Promise<unknown>) | null = null;
  let commits = 0;

  const project = { id: PROJECT_ID, workspaceId: auth.workspaceId, trashed: false, assetNameAllocations: {} };
  const db = {
    select: () => ({ from: () => ({ where: async () => [project] }) }),
    update: () => ({ set: (values: object) => ({ where: async () => void Object.assign(project, values) }) }),
  } as unknown as Database;

  const files = {
    listFiles: async () => [HERO, LOGO, ...texts.keys()].map((path) => ({ path })),
    readTextFile: async (_ctx: AuthContext, _projectId: string, path: string) => {
      const content = texts.get(path);
      return content === undefined ? null : { content, version: fileContentVersion(content) };
    },
    commitChanges: async (_ctx: AuthContext, input: CommitProjectFilesInput) => {
      const interleaved = beforeCommit;
      beforeCommit = null;
      await interleaved?.();
      commits += 1;
      if (input.expectedRevision !== undefined && input.expectedRevision !== revision) {
        throw new CloudError('VERSION_CONFLICT', 'Project revision mismatch.', { status: 409, applied: false });
      }
      for (const { path, ifMatch, ifNoneMatch } of input.filePreconditions ?? []) {
        const content = texts.get(path);
        const matches = ifNoneMatch === '*' ? content === undefined
          : content !== undefined && fileContentVersion(content) === ifMatch;
        if (!matches) {
          throw new CloudError('VERSION_CONFLICT', `File "${path}" has changed since last read.`, {
            status: 409, applied: false, details: { code: 'VERSION_MISMATCH', path },
          });
        }
      }
      for (const op of input.ops) {
        assert.equal(op.op, 'upsert_text');
        if (op.op === 'upsert_text') texts.set(op.path, op.content);
      }
      return { revision, versionId: null };
    },
  } as unknown as ProjectFilesService;

  const service = new AssetNamesService({ db, files });
  return {
    service,
    rename: (path: string, name: string) =>
      service.updateAssetNames(auth, PROJECT_ID, { assetNames: [{ path, name }] }),
    /** Runs `write` after the next commit has read its files and before it saves them. */
    interleave: (write: () => Promise<unknown>) => { beforeCommit = write; },
    names: async () => (await service.readAssetNames(auth, PROJECT_ID)).assetNames,
    readJson: (path: string) => JSON.parse(texts.get(path) ?? 'null'),
    commits: () => commits,
  };
}

describe('AssetNamesService with overlapping writes', () => {
  it('keeps both names when two assets are renamed at once', async () => {
    const h = createHarness();
    h.interleave(() => h.rename(LOGO, 'Company Logo'));

    const renamed = await h.rename(HERO, 'Hero Banner');

    assert.equal(renamed.assetNames[LOGO], 'Company Logo');
    const names = await h.names();
    assert.equal(names[HERO], 'Hero Banner');
    assert.equal(names[LOGO], 'Company Logo');
  });

  it('keeps a rename saved while the naming language is updated', async () => {
    const h = createHarness(manifest({ path: LOGO, name: 'Old Logo' }));
    h.interleave(() => h.rename(LOGO, 'Company Logo'));

    await h.service.updateAssetNames(auth, PROJECT_ID, { namingLanguage: 'fr' });

    assert.equal((await h.names())[LOGO], 'Company Logo');
    assert.equal(h.readJson('motion-project.json').namingLanguage, 'fr');
  });

  it('keeps a rename saved while a deleted asset is cleaned up', async () => {
    const h = createHarness(manifest({ path: HERO, name: 'Hero Banner' }, { path: LOGO, name: 'Old Logo' }));
    h.interleave(() => h.rename(LOGO, 'Company Logo'));

    await h.service.cleanupDeletedPaths(auth, PROJECT_ID, [HERO]);

    const { assets } = h.readJson(MANIFEST);
    assert.deepEqual(assets.map((asset: { path: string; name: string }) => [asset.path, asset.name]), [[LOGO, 'Company Logo']]);
  });

  it('reports a stale expectedRevision without retrying', async () => {
    const h = createHarness();

    await assert.rejects(
      h.service.updateAssetNames(auth, PROJECT_ID, {
        assetNames: [{ path: HERO, name: 'Hero Banner' }],
        expectedRevision: 'stale-revision',
      }),
      (error: unknown) => isCloudError(error) && error.code === 'VERSION_CONFLICT',
    );
    assert.equal(h.commits(), 1);
  });
});
