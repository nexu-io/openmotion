import test from 'node:test';
import assert from 'node:assert/strict';
import { buildBridgeSrcDoc } from '../studio/src/design/previewBridge.ts';

test('the preview bridge only accepts messages from the embedding parent window', () => {
  const doc = buildBridgeSrcDoc(
    '<!doctype html><html><head></head><body></body></html>',
    'https://assets.example/project/',
    'token-123',
    true,
  );
  assert.match(doc, /data-om-design-bridge/);
  assert.match(doc, /if \(e\.source !== window\.parent\) return;/);
  // The bridge is injected before the closing body tag and keeps its base href.
  assert.match(doc, /<base href="https:\/\/assets\.example\/project\/" \/>/);
});
