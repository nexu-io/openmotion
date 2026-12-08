// @vitest-environment happy-dom
(globalThis as Record<string, unknown>).IS_REACT_ACT_ENVIRONMENT = true;
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { LocalAgentBridgeStatus } from '../../../../shared/local-agent-chat';
import { I18nProvider } from '../../i18n/I18n';
import { AgentSidebarPanel } from './AgentSidebarPanel';
import {
  LOCAL_AGENT_DEFAULTS_STORAGE_KEY,
  readPersistedLocalAgentDefaults,
  useAgentPanelStore,
} from './agentPanelStore';
import { LocalAgentDefaultsCard } from './LocalAgentDefaultsCard';
import * as client from './localAgentClient';

const SAMPLE_STATUS: LocalAgentBridgeStatus = {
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
      defaultModel: 'codex/gpt-6.1-sol',
      models: [
        { id: 'codex/gpt-6.2-sol', label: 'GPT-6.2-Sol · Codex' },
        { id: 'codex/gpt-6.1-sol', label: 'GPT-6.1-Sol · Codex' },
      ],
    },
    {
      id: 'workbuddy',
      label: 'WorkBuddy',
      bin: 'workbuddy',
      installed: true,
      models: [{ id: 'balanced-model', label: 'Balanced' }],
      authorization: 'connected',
    },
  ],
};

function resetStore() {
  useAgentPanelStore.setState({
    status: null,
    loadingStatus: false,
    statusError: null,
    defaultProvider: null,
    defaultModelByProvider: {},
    providerExplicitlySelected: false,
    provider: 'claude',
    modelByProvider: {},
    mode: 'auto',
    includeContext: true,
    pendingPrompt: null,
    byProject: {},
  });
}

describe('LocalAgentDefaultsCard & persisted default preferences', () => {
  let host: HTMLDivElement;
  let root: Root | null = null;

  beforeEach(() => {
    host = document.createElement('div');
    document.body.appendChild(host);
    localStorage.clear();
    sessionStorage.clear();
    resetStore();
    vi.spyOn(client, 'fetchWorkBuddySignIn').mockResolvedValue(null);
  });

  afterEach(() => {
    act(() => root?.unmount());
    root = null;
    host.remove();
    localStorage.clear();
    sessionStorage.clear();
    vi.restoreAllMocks();
  });

  it('persists default Agent and default model from Settings and syncs AgentSidebarPanel immediately', async () => {
    vi.spyOn(client, 'fetchLocalAgentStatus').mockResolvedValue(SAMPLE_STATUS);
    vi.spyOn(client, 'fetchLocalAgentHistory').mockResolvedValue({
      projectId: 'p1',
      messages: [],
      threads: {},
      activeRun: null,
    });

    await act(async () => {
      root = createRoot(host);
      root.render(
        <I18nProvider initialLocale="en">
          <LocalAgentDefaultsCard context="general" />
          <AgentSidebarPanel projectId="p1" />
        </I18nProvider>,
      );
    });

    const card = host.querySelector('[data-testid="local-agent-defaults-card"]');
    expect(card).not.toBeNull();

    // Open Choose Agent select and pick Codex CLI.
    const agentTrigger = card!.querySelector<HTMLButtonElement>('button[aria-label="Choose Agent"]')!;
    expect(agentTrigger.textContent).toContain('Claude Code');
    await act(async () => {
      agentTrigger.click();
    });
    const codexOption = [...document.querySelectorAll<HTMLElement>('[role="option"]')].find((el) =>
      el.textContent?.includes('Codex CLI'),
    )!;
    expect(codexOption).toBeTruthy();
    await act(async () => {
      codexOption.click();
    });

    expect(readPersistedLocalAgentDefaults().defaultProvider).toBe('codex');
    expect(useAgentPanelStore.getState().provider).toBe('codex');

    // Open Agent model select and pick GPT-6.2-Sol · Codex.
    const modelTrigger = card!.querySelector<HTMLButtonElement>('button[aria-label="Agent model"]')!;
    await act(async () => {
      modelTrigger.click();
    });
    const modelOption = [...document.querySelectorAll<HTMLElement>('[role="option"]')].find((el) =>
      el.textContent?.includes('GPT-6.2-Sol'),
    )!;
    expect(modelOption).toBeTruthy();
    await act(async () => {
      modelOption.click();
    });

    expect(readPersistedLocalAgentDefaults()).toEqual({
      defaultProvider: 'codex',
      defaultModelByProvider: { codex: 'codex/gpt-6.2-sol' },
    });

    // Verify AgentSidebarPanel immediately reflects both the default Agent and its default model inside the bottom selector pill.
    const sidebar = host.querySelector('[data-testid="agent-sidebar-panel"]')!;
    const selectorTrigger = sidebar.querySelector('button[aria-label="Select local Agent and model"]');
    expect(selectorTrigger?.textContent).toContain('Codex CLI');
    expect(selectorTrigger?.textContent).toContain('GPT-6.2-Sol');
  });

  it('restores persisted default Agent & model on fresh loadStatus even when backend default differs', async () => {
    localStorage.setItem(
      LOCAL_AGENT_DEFAULTS_STORAGE_KEY,
      JSON.stringify({
        defaultProvider: 'codex',
        defaultModelByProvider: {
          claude: 'opus',
          codex: 'codex/gpt-6.2-sol',
        },
      }),
    );

    vi.spyOn(client, 'fetchLocalAgentStatus').mockResolvedValue(SAMPLE_STATUS);

    useAgentPanelStore.getState().syncDefaultsFromStorage();
    await useAgentPanelStore.getState().loadStatus(true);

    const state = useAgentPanelStore.getState();
    expect(state.defaultProvider).toBe('codex');
    expect(state.provider).toBe('codex');
    expect(state.modelByProvider.codex).toBe('codex/gpt-6.2-sol');
    expect(state.modelByProvider.claude).toBe('opus');

    // Temporary switch in UI changes active session provider without overwriting saved Settings default.
    useAgentPanelStore.getState().setProvider('claude');
    expect(useAgentPanelStore.getState().provider).toBe('claude');
    expect(useAgentPanelStore.getState().modelByProvider.claude).toBe('opus');
    expect(readPersistedLocalAgentDefaults().defaultProvider).toBe('codex');
  });

  it('selects WorkBuddy, restores its saved model, and sends the turn to that provider', async () => {
    vi.spyOn(client, 'fetchLocalAgentStatus').mockResolvedValue(SAMPLE_STATUS);
    vi.spyOn(client, 'fetchLocalAgentHistory').mockResolvedValue({ projectId: 'p1', messages: [], threads: {}, activeRun: null });
    const stream = vi.spyOn(client, 'streamLocalAgentTurn').mockResolvedValue(undefined);
    await act(async () => {
      root = createRoot(host);
      root.render(<I18nProvider initialLocale="en"><LocalAgentDefaultsCard /><AgentSidebarPanel projectId="p1" /></I18nProvider>);
    });
    const card = host.querySelector('[data-testid="local-agent-defaults-card"]')!;
    await act(async () => { card.querySelector<HTMLButtonElement>('button[aria-label="Choose Agent"]')!.click(); });
    const option = [...document.querySelectorAll<HTMLElement>('[role="option"]')].find((el) => el.textContent?.includes('WorkBuddy'))!;
    expect(option).toBeTruthy();
    await act(async () => { option.click(); });
    await act(async () => { card.querySelector<HTMLButtonElement>('button[aria-label="Agent model"]')!.click(); });
    const model = [...document.querySelectorAll<HTMLElement>('[role="option"]')].find((el) => el.textContent?.includes('Balanced'))!;
    await act(async () => { model.click(); });
    expect(readPersistedLocalAgentDefaults()).toEqual({ defaultProvider: 'workbuddy', defaultModelByProvider: { workbuddy: 'balanced-model' } });
    const sidebar = host.querySelector('[data-testid="agent-sidebar-panel"]')!;
    expect(sidebar.querySelector('button[aria-label="Select local Agent and model"]')?.textContent).toContain('WorkBuddy');
    await act(async () => {
      resetStore();
      useAgentPanelStore.getState().syncDefaultsFromStorage();
      await useAgentPanelStore.getState().loadStatus(true);
    });
    expect(useAgentPanelStore.getState().provider).toBe('workbuddy');
    expect(useAgentPanelStore.getState().modelByProvider.workbuddy).toBe('balanced-model');
    await act(async () => { await useAgentPanelStore.getState().sendMessage({ projectId: 'p1', prompt: 'Update title' }); });
    expect(stream.mock.calls[0]?.[1]).toMatchObject({ provider: 'workbuddy', model: 'balanced-model', prompt: 'Update title' });
  });

  it('renders nothing when local Agent bridge is disabled', async () => {
    vi.spyOn(client, 'fetchLocalAgentStatus').mockResolvedValue({
      enabled: false,
      defaultProvider: 'claude',
      providers: [],
      reason: 'Disabled',
    });

    await act(async () => {
      root = createRoot(host);
      root.render(
        <I18nProvider initialLocale="en">
          <LocalAgentDefaultsCard context="models" />
        </I18nProvider>,
      );
    });

    expect(host.querySelector('[data-testid="local-agent-defaults-card"]')).toBeNull();
  });

  it('keeps an uninstalled WorkBuddy selectable and shows its setup guide with models disabled', async () => {
    vi.spyOn(client, 'fetchLocalAgentStatus').mockResolvedValue({
      ...SAMPLE_STATUS,
      providers: SAMPLE_STATUS.providers.map((item) => item.id === 'workbuddy' ? { ...item, installed: false, authorization: 'required' } : item),
    });
    await act(async () => {
      root = createRoot(host);
      root.render(<I18nProvider initialLocale="en"><LocalAgentDefaultsCard /></I18nProvider>);
    });
    await act(async () => host.querySelector<HTMLButtonElement>('button[aria-label="Choose Agent"]')!.click());
    const option = [...document.querySelectorAll<HTMLElement>('[role="option"]')].find((el) => el.textContent?.includes('WorkBuddy'))!;
    expect(option.getAttribute('aria-disabled')).not.toBe('true');
    await act(async () => option.click());
    expect(host.querySelector('[data-testid="workbuddy-connection"]')?.textContent).toContain('Install WorkBuddy');
    expect(host.querySelector<HTMLButtonElement>('button[aria-label="Agent model"]')!.disabled).toBe(true);
  });
});
