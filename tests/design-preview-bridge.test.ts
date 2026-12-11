import test from 'node:test';
import assert from 'node:assert/strict';
import { buildBridgeSrcDoc } from '../studio/src/design/previewBridge.ts';

function runBridge(token: string, pick: boolean) {
  const doc = buildBridgeSrcDoc(
    '<!doctype html><html><head></head><body></body></html>',
    'https://assets.example/project/',
    token,
    pick,
  );
  const script = /<script data-om-design-bridge>([\s\S]*?)<\/script>/.exec(doc)?.[1];
  assert.ok(script, 'the bridge script should be injected');

  const parent = { frame: 'parent' };
  const state = { queryAll: 0 };
  const box = {
    isConnected: false,
    style: { cssText: '', display: undefined as string | undefined },
    setAttribute() {},
  };
  const document = {
    readyState: 'complete',
    body: { appendChild() { box.isConnected = true; } },
    createElement: () => box,
    addEventListener() {},
    querySelectorAll() { state.queryAll += 1; return [] as unknown[]; },
  };
  const listeners: Record<string, ((event: unknown) => void)[]> = {};
  const window = {
    parent,
    addEventListener(type: string, handler: (event: unknown) => void) {
      (listeners[type] ||= []).push(handler);
    },
  };

  new Function('document', 'window', script)(document, window);
  return { doc, listeners, state, box, parent };
}

test('the bridge applies messages from the parent frame and ignores every other sender', () => {
  const { doc, listeners, state, box, parent } = runBridge('token-123', true);
  assert.match(doc, /<base href="https:\/\/assets\.example\/project\/" \/>/);

  const onMessage = listeners.message?.[0];
  assert.ok(onMessage, 'the bridge should listen for messages');

  onMessage({ source: { frame: 'foreign' }, data: { type: 'om:design-mode', token: 'token-123', pick: false } });
  assert.equal(box.style.display, undefined, 'a foreign sender must not toggle pick mode');
  onMessage({ source: { frame: 'foreign' }, data: { type: 'od:slide', action: 'next' } });
  assert.equal(state.queryAll, 0, 'a foreign sender must not drive deck navigation');

  onMessage({ source: parent, data: { type: 'om:design-mode', token: 'token-123', pick: false } });
  assert.equal(box.style.display, 'none', 'the parent can toggle pick mode');
  onMessage({ source: parent, data: { type: 'od:slide', action: 'next' } });
  assert.equal(state.queryAll, 1, 'the parent can drive deck navigation');
});