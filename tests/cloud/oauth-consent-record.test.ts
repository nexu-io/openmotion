import test from 'node:test';
import assert from 'node:assert/strict';
import { oauthConsentRecordMatches } from '../../src/auth/routes.ts';

const expected = {
  userId: '00000000-0000-4000-8000-000000000002',
  workspaceId: '00000000-0000-4000-8000-000000000001',
  clientId: 'client-abc',
};

test('a consent record only matches the user, workspace and client it was issued for', () => {
  assert.equal(oauthConsentRecordMatches({ ...expected }, expected), true);
});

test('a consent record issued for another workspace is rejected', () => {
  // The consent screen names one workspace, so approving it must not mint a code for another one
  // the session happens to be pointed at when the form is submitted.
  assert.equal(
    oauthConsentRecordMatches({ ...expected, workspaceId: '00000000-0000-4000-8000-0000000000ff' }, expected),
    false,
  );
});

test('a consent record for another user or client is rejected', () => {
  assert.equal(oauthConsentRecordMatches({ ...expected, userId: 'someone-else' }, expected), false);
  assert.equal(oauthConsentRecordMatches({ ...expected, clientId: 'other-client' }, expected), false);
});

test('a malformed consent record is rejected instead of throwing', () => {
  for (const record of [null, undefined, 'not-an-object', [], {}, { userId: expected.userId }, 42]) {
    assert.equal(oauthConsentRecordMatches(record, expected), false, `record ${JSON.stringify(record)}`);
  }
});

test('an explicit workspace selection relaxes only the workspace comparison', () => {
  const otherWorkspace = { ...expected, workspaceId: '00000000-0000-4000-8000-0000000000fe' };
  assert.equal(oauthConsentRecordMatches(otherWorkspace, { ...expected, requireWorkspaceMatch: false }), true);
  assert.equal(
    oauthConsentRecordMatches({ ...otherWorkspace, clientId: 'other-client' }, { ...expected, requireWorkspaceMatch: false }),
    false,
  );
  assert.equal(
    oauthConsentRecordMatches({ ...otherWorkspace, userId: 'someone-else' }, { ...expected, requireWorkspaceMatch: false }),
    false,
  );
});

test('a record without a workspace field is rejected rather than treated as unbound', () => {
  const { workspaceId: _omitted, ...legacy } = expected;
  assert.equal(oauthConsentRecordMatches(legacy, expected), false);
});