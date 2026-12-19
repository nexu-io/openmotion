import test from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { probe, openPreview, buildLaunchEnv, launch } from '../preview.ts';
import { forwardRpc, resetMcpBridgeState } from '../mcp.ts';

async function withServer(
  handler: http.RequestListener,
  fn: (port: number, url: string) => Promise<void>,
): Promise<void> {
  const server = http.createServer(handler);
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  const address = server.address();
  if (!address || typeof address === 'string') {
    server.close();
    throw new Error('Failed to bind test server');
  }
  try {
    await fn(address.port, `http://127.0.0.1:${address.port}`);
  } finally {
    await new Promise<void>((resolve) => server.close(() => resolve()));
  }
}

test('probe rejects unrelated occupied port with non-OpenMotion service name', async () => {
  await withServer((_req, res) => {
    res.writeHead(200, { 'Content-Type': 'application/json' });
    res.end(JSON.stringify({ ok: true, service: 'unrelated-app' }));
  }, async (port) => {
    const result = await probe(port);
    assert.equal(result.kind, 'busy');
  });
});

// Same shapes as src/entrypoints/api.ts: only /api/health/live carries `service`.
function healthServer(ready: boolean): http.RequestListener {
  return (req, res) => {
    const json = (status: number, body: unknown) => {
      res.writeHead(status, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify(body));
    };
    if (req.url === '/api/health/live') {
      json(200, { ok: true, status: 'live', service: 'api', version: '1.0.0', ts: 1 });
    } else if (req.url === '/api/health/ready' || req.url === '/api/health') {
      json(ready ? 200 : 503, {
        ok: ready,
        status: ready ? 'ready' : 'not_ready',
        version: '1.0.0',
        checks: { postgres: ready, redis: true, storage: true },
      });
    } else {
      json(404, {});
    }
  };
}

test('probe recognizes a ready OpenMotion service', async () => {
  await withServer(healthServer(true), async (port) => {
    const result = await probe(port);
    assert.equal(result.kind, 'motion');
    assert.equal(result.health.ready, true);
  });
});

test('probe gates readiness on /api/health/ready rather than /api/health/live', async () => {
  await withServer(healthServer(false), async (port) => {
    const result = await probe(port);
    assert.equal(result.kind, 'motion');
    assert.equal(result.health.ready, false);
  });
});

test('probe does not trust an unrelated service without a live identity', async () => {
  await withServer((req, res) => {
    const isReady = req.url === '/api/health/ready';
    res.writeHead(isReady ? 200 : 404, { 'Content-Type': 'application/json' });
    res.end(JSON.stringify({ ok: isReady, status: 'ready', version: '1.0.0', checks: {} }));
  }, async (port) => {
    assert.equal((await probe(port)).kind, 'busy');
  });
});

test('openPreview throws and stops child when service never becomes ready', async () => {
  let stopped = false;
  await assert.rejects(
    () =>
      openPreview(
        { directory: process.cwd() },
        {
          probe: async () => ({ kind: 'free' }),
          launch: async () => ({
            pid: 99999,
            alive: () => true,
            error: () => 'db unavailable',
            stop: () => {
              stopped = true;
            },
          }),
          wait: async () => {},
          attempts: 2,
        },
      ),
    /failed to become ready.*db unavailable/,
  );
  assert.equal(stopped, true);
});

test('forwardRpc preserves request id on null-id server errors and drops notification errors', async () => {
  resetMcpBridgeState();
  await withServer((req, res) => {
    let body = '';
    req.on('data', (chunk) => {
      body += chunk;
    });
    req.on('end', () => {
      res.writeHead(404, { 'Content-Type': 'application/json' });
      res.end(
        JSON.stringify({
          jsonrpc: '2.0',
          id: null,
          error: { code: -32001, message: 'Session not found' },
        }),
      );
    });
  }, async (_port, url) => {
    process.env.OPENMOTION_MCP_URL = `${url}/mcp`;
    try {
      const reply = await forwardRpc({ jsonrpc: '2.0', id: 42, method: 'tools/list' });
      assert.equal(reply?.id, 42);
      assert.equal(reply?.error?.code, -32001);

      const notifReply = await forwardRpc({ jsonrpc: '2.0', method: 'notifications/initialized' });
      assert.equal(notifReply, null);
    } finally {
      delete process.env.OPENMOTION_MCP_URL;
      resetMcpBridgeState();
    }
  });
});

test('forwardRpc clears stale session on 404, re-initializes, and retries once', async () => {
  resetMcpBridgeState();
  let sessionCounter = 0;
  let calls: Array<{ method?: string; sessionId?: string }> = [];

  await withServer((req, res) => {
    let body = '';
    req.on('data', (chunk) => {
      body += chunk;
    });
    req.on('end', () => {
      const msg = JSON.parse(body);
      const sid = req.headers['mcp-session-id'] as string | undefined;
      calls.push({ method: msg.method, sessionId: sid });

      if (msg.method === 'initialize') {
        sessionCounter += 1;
        res.writeHead(200, {
          'Content-Type': 'application/json',
          'Mcp-Session-Id': `sess-${sessionCounter}`,
        });
        res.end(JSON.stringify({ jsonrpc: '2.0', id: msg.id, result: { ok: true } }));
        return;
      }

      if (sid === 'sess-1') {
        res.writeHead(404, { 'Content-Type': 'application/json' });
        res.end(
          JSON.stringify({
            jsonrpc: '2.0',
            id: null,
            error: { code: -32001, message: 'Session not found' },
          }),
        );
        return;
      }

      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ jsonrpc: '2.0', id: msg.id, result: { tools: [] } }));
    });
  }, async (_port, url) => {
    process.env.OPENMOTION_MCP_URL = `${url}/mcp`;
    try {
      await forwardRpc({ jsonrpc: '2.0', id: 1, method: 'initialize' });
      const res = await forwardRpc({ jsonrpc: '2.0', id: 2, method: 'tools/list' });
      assert.deepEqual(res?.result, { tools: [] });
      assert.equal(calls.length, 4);
      assert.equal(calls[1].sessionId, 'sess-1');
      assert.equal(calls[3].sessionId, 'sess-2');
    } finally {
      delete process.env.OPENMOTION_MCP_URL;
      resetMcpBridgeState();
    }
  });
});

test('forwardRpc parses SSE text/event-stream responses', async () => {
  resetMcpBridgeState();
  await withServer((_req, res) => {
    res.writeHead(200, { 'Content-Type': 'text/event-stream' });
    res.end('event: message\ndata: {"jsonrpc":"2.0","id":7,"result":{"sse":true}}\n\n');
  }, async (_port, url) => {
    process.env.OPENMOTION_MCP_URL = `${url}/mcp`;
    try {
      const reply = await forwardRpc({ jsonrpc: '2.0', id: 7, method: 'ping' });
      assert.equal(reply?.id, 7);
      assert.deepEqual(reply?.result, { sse: true });
    } finally {
      delete process.env.OPENMOTION_MCP_URL;
      resetMcpBridgeState();
    }
  });
});

test('DSH plugin forwards OPENMOTION_TOKEN in mcpClient env', async () => {
  const source = await readFile(
    new URL('../integrations/dsh/plugin/src/index.ts', import.meta.url),
    'utf8',
  );
  assert.match(source, /OPENMOTION_TOKEN/);
});

test('buildLaunchEnv defaults MODEL_GATEWAY_MODE to mock without credentials and honors overrides', () => {
  const defaultEnv = buildLaunchEnv(4173, '/tmp/motion-data', true, {});
  assert.equal(defaultEnv.BIND_HOST, '127.0.0.1');
  assert.equal(defaultEnv.MODEL_GATEWAY_MODE, 'mock');

  const tokenEnv = buildLaunchEnv(4173, '/tmp/motion-data', true, {
    OPENDESIGN_INTERNAL_API_TOKEN: 'internal-tok',
  });
  assert.equal(tokenEnv.MODEL_GATEWAY_MODE, undefined);

  const overrideEnv = buildLaunchEnv(4173, '/tmp/motion-data', true, {
    MODEL_GATEWAY_MODE: 'opendesign',
  });
  assert.equal(overrideEnv.MODEL_GATEWAY_MODE, 'opendesign');
});

test('launch captures child startup failure output for openPreview diagnostics', async () => {
  const prevMode = process.env.MODEL_GATEWAY_MODE;
  const prevToken = process.env.OPENDESIGN_INTERNAL_API_TOKEN;
  const prevS2s = process.env.OPENDESIGN_S2S_API_KEY;
  process.env.MODEL_GATEWAY_MODE = 'opendesign';
  delete process.env.OPENDESIGN_INTERNAL_API_TOKEN;
  delete process.env.OPENDESIGN_S2S_API_KEY;

  try {
    await assert.rejects(
      () =>
        openPreview(
          { directory: process.cwd() },
          {
            probe: async () => ({ kind: 'free' }),
            launch: (port, directory) => launch(port, directory, undefined, false),
            wait: () => new Promise((resolve) => setTimeout(resolve, 100)),
            attempts: 100,
          },
        ),
      /failed to become ready.*INVALID_CONFIG/s,
    );
  } finally {
    if (prevMode === undefined) delete process.env.MODEL_GATEWAY_MODE;
    else process.env.MODEL_GATEWAY_MODE = prevMode;
    if (prevToken === undefined) delete process.env.OPENDESIGN_INTERNAL_API_TOKEN;
    else process.env.OPENDESIGN_INTERNAL_API_TOKEN = prevToken;
    if (prevS2s === undefined) delete process.env.OPENDESIGN_S2S_API_KEY;
    else process.env.OPENDESIGN_S2S_API_KEY = prevS2s;
  }
});
