// @vitest-environment jsdom
(globalThis as Record<string, unknown>).IS_REACT_ACT_ENVIRONMENT = true;
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { setVideoStudioOnlyOverride } from '../../../shared/product-profile';
import { useAgentPanelStore } from '../components/agent/agentPanelStore';
import * as localAgentClient from '../components/agent/localAgentClient';
import { useDockLayoutStore } from '../components/dock/dockLayoutStore';
import { I18nProvider } from '../i18n/I18n';
import * as studioApiFetchModule from '../utils/studioApiFetch';
import { MotionPromptHero } from './MotionPromptHero';
import { WorkspaceChromeContext, type WorkspaceChrome } from './WorkspaceChromeContext';

function makeChrome(overrides: {
  guestMode?: boolean;
  startGuestSignIn?: ReturnType<typeof vi.fn>;
  create?: ReturnType<typeof vi.fn>;
  switchingDisabled?: boolean;
} = {}): WorkspaceChrome {
  return {
    workspace: {
      projects: [],
      activeProjectId: null,
      trashedProjects: [],
      sessions: [],
      session: undefined,
      status: { projectId: 'p0', projectTitle: 'Sample', revision: 'r1', exportJob: null },
      authRequired: false,
      catalogLoaded: true,
      busy: false,
      actingRef: { current: false },
      navigationError: null,
      connectionError: '',
      error: '',
      errorSource: 'connection',
      checkingConnection: false,
      retryConnection: vi.fn(),
      open: vi.fn(),
      followActiveProject: vi.fn(),
      create: overrides.create ?? vi.fn().mockResolvedValue(true),
      home: vi.fn(),
      rename: vi.fn(),
      startSession: vi.fn(),
      openSession: vi.fn(),
      createArtifact: vi.fn(),
      renameSession: vi.fn(),
      clearError: vi.fn(),
    },
    switchingDisabled: overrides.switchingDisabled ?? false,
    guestMode: overrides.guestMode ?? false,
    startGuestSignIn: overrides.startGuestSignIn,
    saveState: '',
    openLibrary: vi.fn(),
    openConnections: vi.fn(),
    openModelSettings: vi.fn(),
    openHome: vi.fn(),
    openAssets: vi.fn(),
    assetsOpen: false,
    openSkills: vi.fn(),
    skillsOpen: false,
    toggleSidebar: vi.fn(),
    sidebarOpen: false,
    navigationCollapsed: true,
    registerEditor: vi.fn(),
    beforeViewChange: async () => {},
  } as unknown as WorkspaceChrome;
}

describe('MotionPromptHero', () => {
  let host: HTMLDivElement;
  let root: Root | null = null;

  beforeEach(() => {
    host = document.createElement('div');
    document.body.appendChild(host);
    sessionStorage.clear();
    setVideoStudioOnlyOverride(null);
    useAgentPanelStore.setState({
      status: {
        enabled: true,
        defaultProvider: 'claude',
        providers: [
          {
            id: 'claude',
            label: 'Claude Code',
            bin: 'claude',
            installed: true,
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
            defaultModel: 'gpt-6.1-sol',
            models: [{ id: 'gpt-6.2-sol', label: 'GPT-6.2-Sol' }],
          },
        ],
      },
      loadingStatus: false,
      statusError: null,
      provider: 'claude',
      modelByProvider: {},
      mode: 'auto',
      includeContext: true,
      pendingPrompt: null,
      columnOpen: false,
      byProject: {},
    });
    useDockLayoutStore.setState({
      controller: null,
      pendingActivation: null,
    });
    vi.spyOn(localAgentClient, 'fetchLocalAgentStatus').mockResolvedValue(
      useAgentPanelStore.getState().status!,
    );
  });

  afterEach(() => {
    act(() => root?.unmount());
    root = null;
    host.remove();
    sessionStorage.clear();
    setVideoStudioOnlyOverride(null);
    vi.restoreAllMocks();
  });

  it('fills the prompt from a suggestion chip, creates a project, queues pending prompt, and activates agent dock', async () => {
    const create = vi.fn(async (_instruction?: string, _requestId?: string, extra?: { title?: string; onCreated?: (id: string) => void | Promise<void> }) => {
      await extra?.onCreated?.('proj-new');
      return true;
    });
    const onOpenEditor = vi.fn();

    await act(async () => {
      root = createRoot(host);
      root.render(
        <I18nProvider initialLocale="zh-CN">
          <WorkspaceChromeContext.Provider value={makeChrome({ create })}>
            <MotionPromptHero editorDisabled={false} onOpenEditor={onOpenEditor} />
          </WorkspaceChromeContext.Provider>
        </I18nProvider>,
      );
    });

    const chip = Array.from(host.querySelectorAll<HTMLButtonElement>('.om-motion-prompt-chip')).find(
      (btn) => btn.textContent?.includes('制作产品发布宣传片'),
    );
    expect(chip).toBeDefined();

    await act(async () => {
      chip!.click();
    });

    const textarea = host.querySelector<HTMLTextAreaElement>('.om-motion-composer-textarea')!;
    expect(textarea.value).toContain('15 秒');

    const submit = host.querySelector<HTMLButtonElement>('.om-motion-prompt-submit')!;
    expect(submit.disabled).toBe(false);

    await act(async () => {
      submit.click();
    });

    expect(create).toHaveBeenCalledTimes(1);
    expect(create.mock.calls[0]?.[0]).toBeUndefined();
    expect(create.mock.calls[0]?.[2]?.title).toContain('15 秒');
    expect(useAgentPanelStore.getState().pendingPrompt).toEqual(
      expect.objectContaining({
        projectId: 'proj-new',
        mode: 'auto',
      }),
    );
    expect(useAgentPanelStore.getState().columnOpen).toBe(true);
  });

  it('hides Open Motion Editor in video-studio-only mode', async () => {
    setVideoStudioOnlyOverride(true);

    await act(async () => {
      root = createRoot(host);
      root.render(
        <I18nProvider initialLocale="zh-CN">
          <WorkspaceChromeContext.Provider value={makeChrome()}>
            <MotionPromptHero editorDisabled={false} onOpenEditor={vi.fn()} />
          </WorkspaceChromeContext.Provider>
        </I18nProvider>,
      );
    });

    const buttons = Array.from(host.querySelectorAll('button')).map((btn) => btn.textContent?.trim() ?? '');
    expect(buttons.some((label) => label.includes('打开 Motion 编辑器'))).toBe(false);
    expect(buttons.some((label) => label.includes('添加附件'))).toBe(true);
    expect(buttons.some((label) => label.includes('Claude Code'))).toBe(true);
  });

  it('switches Agent and selects a model via cascading dropdown menu', async () => {
    await act(async () => {
      root = createRoot(host);
      root.render(
        <I18nProvider initialLocale="zh-CN">
          <WorkspaceChromeContext.Provider value={makeChrome()}>
            <MotionPromptHero editorDisabled={false} onOpenEditor={vi.fn()} />
          </WorkspaceChromeContext.Provider>
        </I18nProvider>,
      );
    });

    const trigger = host.querySelector<HTMLButtonElement>('.om-motion-agent-trigger')!;
    expect(trigger.textContent).toContain('Claude Code');

    await act(async () => {
      trigger.click();
    });

    const codexSubmenuTrigger = Array.from(document.querySelectorAll<HTMLElement>('[role="menuitem"]')).find(
      (item) => item.textContent?.includes('Codex CLI'),
    );
    expect(codexSubmenuTrigger).toBeDefined();

    await act(async () => {
      codexSubmenuTrigger!.click();
    });

    const modelOption = Array.from(document.querySelectorAll<HTMLElement>('[role="menuitemradio"]')).find(
      (item) => item.textContent?.includes('GPT-6.2-Sol'),
    );
    expect(modelOption).toBeDefined();

    await act(async () => {
      modelOption!.click();
    });

    expect(useAgentPanelStore.getState().provider).toBe('codex');
    expect(useAgentPanelStore.getState().modelByProvider.codex).toBe('gpt-6.2-sol');
    expect(trigger.textContent).toContain('Codex CLI');
    expect(trigger.textContent).toContain('GPT-6.2-Sol');
  });

  it('uploads attached files to the newly created project and includes their paths in the queued Agent prompt', async () => {
    const uploadSpy = vi
      .spyOn(studioApiFetchModule, 'studioApiFetch')
      .mockResolvedValue(
        new Response(JSON.stringify({ files: ['assets/brand-logo.svg'] }), {
          status: 200,
          headers: { 'Content-Type': 'application/json' },
        }),
      );
    const create = vi.fn(async (_instruction?: string, _requestId?: string, extra?: { title?: string; onCreated?: (id: string) => void | Promise<void> }) => {
      await extra?.onCreated?.('proj-attach');
      return true;
    });

    await act(async () => {
      root = createRoot(host);
      root.render(
        <I18nProvider initialLocale="zh-CN">
          <WorkspaceChromeContext.Provider value={makeChrome({ create })}>
            <MotionPromptHero editorDisabled={false} onOpenEditor={vi.fn()} />
          </WorkspaceChromeContext.Provider>
        </I18nProvider>,
      );
    });

    const fileInput = host.querySelector<HTMLInputElement>('input[type="file"]')!;
    const logoFile = new File(['<svg></svg>'], 'brand-logo.svg', { type: 'image/svg+xml' });
    Object.defineProperty(fileInput, 'files', { value: [logoFile], configurable: true });

    await act(async () => {
      fileInput.dispatchEvent(new Event('change', { bubbles: true }));
    });

    expect(host.querySelector('.om-motion-attachment-name')?.textContent).toBe('brand-logo.svg');

    const submit = host.querySelector<HTMLButtonElement>('.om-motion-prompt-submit')!;
    expect(submit.disabled).toBe(false);

    await act(async () => {
      submit.click();
    });

    expect(uploadSpy).toHaveBeenCalledWith(
      '/api/projects/proj-attach/upload?dir=assets',
      expect.objectContaining({ method: 'POST', body: expect.any(FormData) }),
    );
    expect(useAgentPanelStore.getState().pendingPrompt).toEqual(
      expect.objectContaining({
        projectId: 'proj-attach',
        prompt: expect.stringContaining('assets/brand-logo.svg'),
      }),
    );
  });

  it('does not submit on Enter while IME composition is active (isComposing or keyCode 229)', async () => {
    const create = vi.fn().mockResolvedValue(true);

    await act(async () => {
      root = createRoot(host);
      root.render(
        <I18nProvider initialLocale="zh-CN">
          <WorkspaceChromeContext.Provider value={makeChrome({ create })}>
            <MotionPromptHero editorDisabled={false} onOpenEditor={vi.fn()} />
          </WorkspaceChromeContext.Provider>
        </I18nProvider>,
      );
    });

    const chip = host.querySelector<HTMLButtonElement>('.om-motion-prompt-chip')!;
    await act(async () => {
      chip.click();
    });

    const textarea = host.querySelector<HTMLTextAreaElement>('.om-motion-composer-textarea')!;

    await act(async () => {
      textarea.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', isComposing: true, bubbles: true, cancelable: true }));
    });
    expect(create).not.toHaveBeenCalled();

    const safariImeEvent = new KeyboardEvent('keydown', { key: 'Enter', bubbles: true, cancelable: true });
    Object.defineProperty(safariImeEvent, 'keyCode', { value: 229 });
    await act(async () => {
      textarea.dispatchEvent(safariImeEvent);
    });
    expect(create).not.toHaveBeenCalled();
  });

  it('routes guest prompt submission to startGuestSignIn with instruction', async () => {
    const startGuestSignIn = vi.fn();

    await act(async () => {
      root = createRoot(host);
      root.render(
        <I18nProvider initialLocale="en">
          <WorkspaceChromeContext.Provider value={makeChrome({ guestMode: true, startGuestSignIn })}>
            <MotionPromptHero editorDisabled={false} onOpenEditor={vi.fn()} />
          </WorkspaceChromeContext.Provider>
        </I18nProvider>,
      );
    });

    const chip = host.querySelector<HTMLButtonElement>('.om-motion-prompt-chip')!;
    await act(async () => {
      chip.click();
    });

    const submit = host.querySelector<HTMLButtonElement>('.om-motion-prompt-submit')!;
    await act(async () => {
      submit.click();
    });

    expect(startGuestSignIn).toHaveBeenCalledWith(
      expect.objectContaining({
        action: 'create_project',
        instruction: expect.stringContaining('15-second'),
      }),
    );
  });
});
