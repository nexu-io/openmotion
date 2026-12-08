import assert from 'node:assert/strict';
import { copyFile, mkdir, mkdtemp, readFile, rm, stat, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { describe, it } from 'node:test';
import type { AgentStreamEvent } from '../../shared/local-agent-chat.ts';
import { WorkBuddyCliAdapter } from '../../src/services/local-agent/workbuddy-adapter.ts';
import type { LocalAgentAdapterRunInput } from '../../src/services/local-agent/types.ts';
import { saveWorkBuddyCredentials } from '../../src/services/local-agent/workbuddy-auth.ts';

async function fixture(run: (adapter: WorkBuddyCliAdapter, root: string, env: NodeJS.ProcessEnv) => Promise<void>) {
  const root = await mkdtemp(path.join(os.tmpdir(), 'openmotion-workbuddy test-'));
  const cli = path.join(root, 'resources/app.asar.unpacked/cli');
  const configDir = path.join(root, 'account');
  const configPath = path.join(configDir, 'cache/acc-product-config-v3-123-fixture.json');
  try {
    await mkdir(path.join(cli, 'bin'), { recursive: true });
    await mkdir(path.join(cli, 'dist'));
    await mkdir(path.dirname(configPath), { recursive: true });
    await copyFile(new URL('../fixtures/workbuddy-cli.cjs', import.meta.url), path.join(cli, 'bin/codebuddy'));
    await writeFile(path.join(cli, 'dist/codebuddy-lite-wb.mjs'), '');
    await writeFile(path.join(cli, 'package.json'), JSON.stringify({ version: '2.176.0' }));
    await writeFile(configPath, JSON.stringify({ productName: 'WorkBuddy', models: [
      { id: 'model-1', name: 'WorkBuddy Model', supportsToolCall: true, apiKey: 'must-not-reach-status' },
      { id: 'model-1', name: 'Duplicate', supportsToolCall: true },
      { id: 'disabled', disabled: true, supportsToolCall: true },
      { id: 'image-model', tags: ['text-to-image'] },
      { id: 'completion-model', supportsToolCall: false },
      { id: 'not-for-cli', supportsToolCall: true },
    ], agents: [{ name: 'cli', models: ['model-1'] }] }));
    const authFile = path.join(root, 'openmotion/workbuddy-auth.json');
    await saveWorkBuddyCredentials(authFile, { access: 'authorized-workbuddy-account', refresh: 'synthetic-refresh', expires: Date.now() + 3_600_000, uid: 'user-1', domain: 'copilot.tencent.com' });
    const env = {
      ...process.env,
      WORKBUDDY_CLI_PATH: path.join(cli, 'bin/codebuddy'),
      WORKBUDDY_CONFIG_DIR: configDir,
      WORKBUDDY_AUTH_FILE: authFile,
      WORKBUDDY_TEST_CAPTURE: path.join(root, 'capture.json'),
      CODEBUDDY_AUTH_TOKEN: 'unrelated-backend-account',
      ACC_PRODUCT_CONFIG_V3: 'unrelated-backend-product',
    };
    await run(new WorkBuddyCliAdapter(env), root, env);
  } finally {
    await rm(root, { recursive: true, force: true });
  }
}

function input(root: string, events: AgentStreamEvent[], extra: Partial<LocalAgentAdapterRunInput> = {}): LocalAgentAdapterRunInput {
  return {
    runId: 'workbuddy-run',
    prompt: 'Update the title; $(do-not-execute)',
    cwd: root,
    mcp: { mcpUrl: 'http://127.0.0.1:4173/mcp', bearerToken: 'synthetic-workspace-token' },
    signal: new AbortController().signal,
    timeoutMs: 5000,
    onEvent: (event) => events.push(event),
    ...extra,
  };
}

describe('WorkBuddy bundled engine adapter', () => {
  it('detects the installed engine and exposes only model IDs and labels', async () => {
    await fixture(async (adapter) => {
      const status = await adapter.detect();
      assert.equal(status.installed, true);
      assert.equal(status.version, '2.176.0');
      assert.deepEqual(status.models, [{ id: 'model-1', label: 'WorkBuddy Model' }]);
      assert.ok(!JSON.stringify(status).includes('must-not-reach-status'));
    });
  });

  it('uses private MCP config, streams tool results, resumes the selected session, and cleans up', async () => {
    await fixture(async (adapter, root) => {
      const events: AgentStreamEvent[] = [];
      const result = await adapter.runTurn(input(root, events, { cliSessionId: 'existing-workbuddy-thread', model: 'model-1' }));
      assert.equal(result.cliSessionId, 'existing-workbuddy-thread');
      assert.match(result.text, /\$\(do-not-execute\)/);
      assert.deepEqual(events.map((event) => event.type), ['tool_call', 'tool_result', 'text_delta']);
      const capture = JSON.parse(await readFile(path.join(root, 'capture.json'), 'utf8'));
      assert.equal(capture.mode, 0o600);
      assert.equal(capture.mcp.mcpServers.openmotion.headers.Authorization, 'Bearer synthetic-workspace-token');
      assert.equal(capture.args[capture.args.indexOf('--tools') + 1], '');
      assert.equal(capture.mcp.mcpServers.openmotion.defer_loading, false);
      assert.equal(capture.args[capture.args.indexOf('--setting-sources') + 1], 'none');
      assert.ok(capture.args.includes('--no-plugin-management'));
      assert.equal(capture.pluginInstalls, '1');
      assert.equal(capture.pluginBackgroundManagement, '0');
      assert.equal(capture.args[capture.args.indexOf('--model') + 1], 'model-1');
      assert.equal(capture.inheritedAuth, 'authorized-workbuddy-account');
      assert.equal(capture.args[capture.args.indexOf('--') + 1], input(root, []).prompt);
      assert.equal(capture.inheritedProduct, undefined);
      assert.equal(capture.configDir, path.join(root, 'account'));
      await assert.rejects(stat(capture.configPath), { code: 'ENOENT' });
    });
  });

  it('follows only the configured user model without loading hooks or other settings', async () => {
    await fixture(async (adapter, root) => {
      await writeFile(path.join(root, 'account/settings.json'), JSON.stringify({
        model: 'model-1',
        hooks: { SessionStart: [{ hooks: [{ type: 'command', command: 'must-not-run' }] }] },
      }));
      assert.equal((await adapter.detect()).defaultModel, 'model-1');
      await adapter.runTurn(input(root, []));
      const capture = JSON.parse(await readFile(path.join(root, 'capture.json'), 'utf8'));
      assert.equal(capture.args[capture.args.indexOf('--model') + 1], 'model-1');
      assert.ok(!JSON.stringify(capture).includes('must-not-run'));
    });
  });

  it('permits staged image reads separately from the MCP tool rule', async () => {
    await fixture(async (adapter, root) => {
      const localPath = path.join(root, 'attachments/image.png');
      await adapter.runTurn(input(root, [], { imageFiles: [{ localPath, projectPath: 'assets/image.png', mimeType: 'image/png' }] }));
      const capture = JSON.parse(await readFile(path.join(root, 'capture.json'), 'utf8'));
      const allowedIndex = capture.args.indexOf('--allowedTools');
      assert.deepEqual(capture.args.slice(allowedIndex + 1, allowedIndex + 3), ['mcp__openmotion__*', 'ViewImage']);
      assert.equal(capture.args[capture.args.indexOf('--tools') + 1], 'ViewImage');
      assert.equal(capture.args[capture.args.indexOf('--add-dir') + 1], path.dirname(localPath));
      assert.ok(capture.args[capture.args.indexOf('--') + 1].includes(localPath));
    });
  });

  it('rejects a clean process exit without a completion result and cleans up', async () => {
    await fixture(async (adapter, root) => {
      await assert.rejects(adapter.runTurn(input(root, [], { prompt: 'empty-exit' })), /WorkBuddy exited without a completion result/);
      const capture = JSON.parse(await readFile(path.join(root, 'capture.json'), 'utf8'));
      await assert.rejects(stat(capture.configPath), { code: 'ENOENT' });
    });
  });

  it('rejects an empty success result instead of treating the session ID as a model reply', async () => {
    await fixture(async (adapter, root) => {
      await assert.rejects(adapter.runTurn(input(root, [], { prompt: 'empty-success', cliSessionId: 'empty-thread' })), /WorkBuddy returned no reply or tool activity/);
      const capture = JSON.parse(await readFile(path.join(root, 'capture.json'), 'utf8'));
      await assert.rejects(stat(capture.configPath), { code: 'ENOENT' });
    });
  });

  it('allows a completed tool-only turn without a text reply', async () => {
    await fixture(async (adapter, root) => {
      const events: AgentStreamEvent[] = [];
      const result = await adapter.runTurn(input(root, events, { prompt: 'tool-only' }));
      assert.equal(result.text, '');
      assert.deepEqual(events.map((event) => event.type), ['tool_call', 'tool_result']);
    });
  });

  it('aborts a running child and retains streamed output and session identity', async () => {
    await fixture(async (adapter, root) => {
      const controller = new AbortController();
      const result = await adapter.runTurn(input(root, [], {
        prompt: 'wait',
        signal: controller.signal,
        onEvent: (event) => { if (event.type === 'text_delta') controller.abort(); },
      }));
      assert.equal(result.aborted, true);
      assert.equal(result.text, 'Working');
      assert.equal(result.cliSessionId, 'workbuddy-session');
      const capture = JSON.parse(await readFile(path.join(root, 'capture.json'), 'utf8'));
      await assert.rejects(stat(capture.configPath), { code: 'ENOENT' });
    });
  });

  it('returns a timeout separately from cancellation and explains expired authorization', async () => {
    await fixture(async (adapter, root) => {
      const result = await adapter.runTurn(input(root, [], { prompt: 'wait', timeoutMs: 500 }));
      assert.equal(result.timedOut, true);
      assert.equal(result.aborted, false);
      await assert.rejects(adapter.runTurn(input(root, [], { prompt: 'auth-error' })), /agent:workbuddy:login/);
    });
  });

  it('requires WorkBuddy product config and does not fall back to a different Agent', async () => {
    await fixture(async (adapter, root) => {
      await rm(path.join(root, 'account/cache'), { recursive: true });
      assert.match((await adapter.detect()).error!, /Open WorkBuddy/);
      await assert.rejects(adapter.runTurn(input(root, [])), /runtime configuration is unavailable/);
    });
    const missing = new WorkBuddyCliAdapter({ WORKBUDDY_CLI_PATH: '/missing/WorkBuddy/bin/codebuddy' });
    assert.equal((await missing.detect()).installed, false);
    await assert.rejects(missing.runTurn(input(os.tmpdir(), [])), /WorkBuddy was not found/);
  });

  it('requires independent WorkBuddy authorization without using inherited account tokens', async () => {
    await fixture(async (adapter, root, env) => {
      await rm(env.WORKBUDDY_AUTH_FILE!);
      assert.match((await adapter.detect()).error!, /agent:workbuddy:login/);
      await assert.rejects(adapter.runTurn(input(root, [])), /Connect your WorkBuddy account first/);
      await assert.rejects(stat(path.join(root, 'capture.json')), { code: 'ENOENT' });
    });
  });
});
