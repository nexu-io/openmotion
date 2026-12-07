// @vitest-environment jsdom
(globalThis as Record<string, unknown>).IS_REACT_ACT_ENVIRONMENT = true;
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { AgentSidebarPanel } from './AgentSidebarPanel';
import { useAgentPanelStore } from './agentPanelStore';
import * as client from './localAgentClient';

vi.mock('../../i18n/I18n', () => ({
  useI18n: () => ({
    t: (key: string, params?: Record<string, string | number>) => {
      if (!params) return key;
      return key.replace(/\{(\w+)\}/g, (_, name) => String(params[name] ?? ''));
    },
    locale: 'en',
  }),
}));

describe('AgentSidebarPanel', () => {
  let host: HTMLDivElement;
  let root: Root | null = null;

  beforeEach(() => {
    host = document.createElement('div');
    document.body.appendChild(host);
    sessionStorage.clear();
    useAgentPanelStore.setState({
      status: null,
      loadingStatus: false,
      statusError: null,
      provider: 'claude',
      modelByProvider: {},
      mode: 'auto',
      includeContext: true,
      pendingPrompt: null,
      byProject: {},
    });
  });

  afterEach(() => {
    act(() => root?.unmount());
    root = null;
    host.remove();
    vi.restoreAllMocks();
  });

  it('shows disabled bridge guidance when LOCAL_AGENT_BRIDGE_ENABLED=false', async () => {
    vi.spyOn(client, 'fetchLocalAgentStatus').mockResolvedValue({
      enabled: false,
      defaultProvider: 'claude',
      providers: [],
      reason: 'Bridge disabled.',
    });

    await act(async () => {
      root = createRoot(host);
      root.render(<AgentSidebarPanel projectId="p1" />);
    });

    expect(host.textContent).toContain('Local Agent bridge is off');
    expect(host.textContent).toContain('LOCAL_AGENT_BRIDGE_ENABLED=true npm start');
  });

  it('streams assistant text and MCP tool steps when bridge is enabled', async () => {
    vi.spyOn(client, 'fetchLocalAgentStatus').mockResolvedValue({
      enabled: true,
      defaultProvider: 'claude',
      providers: [
        {
          id: 'claude',
          label: 'Claude Code',
          bin: 'claude',
          installed: true,
          version: '2.1.303',
          defaultModel: 'sonnet[1m]',
          models: [
            { id: 'sonnet', label: 'Sonnet' },
            { id: 'opus', label: 'Opus' },
          ],
        },
        {
          id: 'codex',
          label: 'Codex CLI',
          bin: 'codex',
          installed: true,
          version: '0.153.3',
          defaultModel: 'gpt-6.1-sol',
          models: [{ id: 'gpt-6.2-sol', label: 'GPT-6.2-Sol' }],
        },
      ],
    });
    vi.spyOn(client, 'fetchLocalAgentHistory').mockResolvedValue({
      projectId: 'p1',
      sessionId: 's1',
      messages: [],
      threads: {},
      activeRun: null,
    });
    const streamSpy = vi
      .spyOn(client, 'streamLocalAgentTurn')
      .mockImplementation(async (_projectId, _req, onEvent) => {
        onEvent({ type: 'run_started', runId: 'r1', sessionId: 's1', provider: 'claude' });
        onEvent({
          type: 'tool_call',
          runId: 'r1',
          callId: 'tc1',
          name: 'openmotion_get_project',
          inputPreview: '{"projectId":"p1"}',
        });
        onEvent({
          type: 'tool_result',
          runId: 'r1',
          callId: 'tc1',
          name: 'openmotion_get_project',
          ok: true,
          summary: 'Loaded project',
        });
        onEvent({ type: 'text_delta', runId: 'r1', delta: 'Updated intro title.' });
        onEvent({
          type: 'run_completed',
          runId: 'r1',
          cliSessionId: 'cli-1',
          messageId: 'm-1',
          text: 'Updated intro title.',
        });
      });

    const onRefreshProject = vi.fn();
    useAgentPanelStore.getState().setModel('claude', 'opus');

    await act(async () => {
      root = createRoot(host);
      root.render(
        <AgentSidebarPanel
          projectId="p1"
          compositionPath="index.html"
          onRefreshProject={onRefreshProject}
        />,
      );
    });

    const comboboxes = host.querySelectorAll('[role="combobox"]');
    expect(comboboxes.length).toBe(2);

    const starterBtn = host.querySelector<HTMLButtonElement>('.om-agent-starter-btn');
    expect(starterBtn).not.toBeNull();

    await act(async () => {
      starterBtn!.click();
    });

    expect(streamSpy).toHaveBeenCalledWith(
      'p1',
      expect.objectContaining({ provider: 'claude', model: 'opus' }),
      expect.any(Function),
      expect.any(AbortSignal),
    );
    expect(host.textContent).toContain('openmotion_get_project');
    expect(host.textContent).toContain('Updated intro title.');
    expect(onRefreshProject).toHaveBeenCalledTimes(1);
    expect(host.textContent).toContain('Linked');
  });

  it('auto-sends a queued pending prompt only when mounted for the matching projectId', async () => {
    vi.spyOn(client, 'fetchLocalAgentStatus').mockResolvedValue({
      enabled: true,
      defaultProvider: 'claude',
      providers: [
        { id: 'claude', label: 'Claude Code', bin: 'claude', installed: true, models: [] },
      ],
    });
    vi.spyOn(client, 'fetchLocalAgentHistory').mockResolvedValue({
      projectId: 'p-new',
      sessionId: 's-new',
      messages: [],
      threads: {},
      activeRun: null,
    });
    const streamSpy = vi
      .spyOn(client, 'streamLocalAgentTurn')
      .mockImplementation(async (_projectId, _req, onEvent) => {
        onEvent({ type: 'run_started', runId: 'r2', sessionId: 's-new', provider: 'claude' });
        onEvent({ type: 'run_completed', runId: 'r2', messageId: 'm2', text: 'Done.' });
      });

    useAgentPanelStore.getState().queuePendingPrompt({
      projectId: 'p-new',
      prompt: 'Build a launch film',
      mode: 'director',
    });

    await act(async () => {
      root = createRoot(host);
      root.render(<AgentSidebarPanel projectId="p-other" />);
    });
    expect(streamSpy).not.toHaveBeenCalled();

    await act(async () => {
      root!.render(<AgentSidebarPanel projectId="p-new" />);
    });

    expect(streamSpy).toHaveBeenCalledWith(
      'p-new',
      expect.objectContaining({
        provider: 'claude',
        mode: 'director',
        prompt: 'Build a launch film',
      }),
      expect.any(Function),
      expect.any(AbortSignal),
    );
    expect(useAgentPanelStore.getState().pendingPrompt).toBeNull();
  });
});
