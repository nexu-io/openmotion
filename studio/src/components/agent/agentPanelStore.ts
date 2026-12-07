import { create } from 'zustand';
import type {
  AgentStreamEvent,
  AgentWorkflowMode,
  LocalAgentBridgeStatus,
  LocalAgentChatMessage,
  LocalAgentEditorContext,
  LocalAgentProviderId,
  LocalAgentToolStep,
} from '../../../../shared/local-agent-chat';
import {
  abortLocalAgentRun,
  fetchLocalAgentHistory,
  fetchLocalAgentStatus,
  resetLocalAgentThread,
  streamLocalAgentTurn,
} from './localAgentClient';

export interface ProjectAgentState {
  readonly loaded: boolean;
  readonly loadingHistory: boolean;
  readonly messages: readonly LocalAgentChatMessage[];
  readonly threads: Partial<Record<LocalAgentProviderId, string>>;
  readonly running: boolean;
  readonly activeRunId: string | null;
  readonly error: string | null;
}

const EMPTY_PROJECT_STATE: ProjectAgentState = {
  loaded: false,
  loadingHistory: false,
  messages: [],
  threads: {},
  running: false,
  activeRunId: null,
  error: null,
};

export interface PendingAgentPrompt {
  readonly projectId: string;
  readonly prompt: string;
  readonly mode?: AgentWorkflowMode;
  readonly createdAt: number;
}

const PENDING_PROMPT_STORAGE_KEY = 'openmotion.pending-agent-prompt.v1';
const PENDING_PROMPT_TTL_MS = 120_000;

function persistPendingPrompt(entry: PendingAgentPrompt | null): void {
  try {
    if (!entry) {
      sessionStorage.removeItem(PENDING_PROMPT_STORAGE_KEY);
    } else {
      sessionStorage.setItem(PENDING_PROMPT_STORAGE_KEY, JSON.stringify(entry));
    }
  } catch {
    // sessionStorage may be unavailable in restricted contexts
  }
}

function readPersistedPendingPrompt(): PendingAgentPrompt | null {
  try {
    const raw = sessionStorage.getItem(PENDING_PROMPT_STORAGE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<PendingAgentPrompt>;
    if (
      typeof parsed.projectId !== 'string' ||
      !parsed.projectId ||
      typeof parsed.prompt !== 'string' ||
      !parsed.prompt.trim() ||
      typeof parsed.createdAt !== 'number'
    ) {
      sessionStorage.removeItem(PENDING_PROMPT_STORAGE_KEY);
      return null;
    }
    if (Date.now() - parsed.createdAt > PENDING_PROMPT_TTL_MS) {
      sessionStorage.removeItem(PENDING_PROMPT_STORAGE_KEY);
      return null;
    }
    return {
      projectId: parsed.projectId,
      prompt: parsed.prompt,
      ...(parsed.mode ? { mode: parsed.mode } : {}),
      createdAt: parsed.createdAt,
    };
  } catch {
    return null;
  }
}

interface AgentPanelStoreState {
  status: LocalAgentBridgeStatus | null;
  loadingStatus: boolean;
  statusError: string | null;
  provider: LocalAgentProviderId;
  modelByProvider: Partial<Record<LocalAgentProviderId, string>>;
  mode: AgentWorkflowMode;
  includeContext: boolean;
  pendingPrompt: PendingAgentPrompt | null;
  byProject: Record<string, ProjectAgentState>;

  loadStatus: (forceRefresh?: boolean) => Promise<LocalAgentBridgeStatus | null>;
  loadProjectHistory: (projectId: string) => Promise<void>;
  setProvider: (provider: LocalAgentProviderId) => void;
  setModel: (provider: LocalAgentProviderId, model: string) => void;
  setMode: (mode: AgentWorkflowMode) => void;
  setIncludeContext: (include: boolean) => void;
  queuePendingPrompt: (entry: { projectId: string; prompt: string; mode?: AgentWorkflowMode }) => void;
  consumePendingPrompt: (projectId: string) => PendingAgentPrompt | null;
  sendMessage: (params: {
    projectId: string;
    prompt: string;
    editorContext?: LocalAgentEditorContext;
    onToolsCompleted?: () => void;
  }) => Promise<void>;
  abortProjectRun: (projectId: string) => Promise<void>;
  resetThread: (projectId: string) => Promise<void>;
}

const activeControllers = new Map<string, AbortController>();

function makeClientId(prefix: string): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return `${prefix}_${crypto.randomUUID()}`;
  }
  return `${prefix}_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;
}

function getProjectSlice(byProject: Record<string, ProjectAgentState>, projectId: string): ProjectAgentState {
  return byProject[projectId] ?? EMPTY_PROJECT_STATE;
}

export const useAgentPanelStore = create<AgentPanelStoreState>((set, get) => ({
  status: null,
  loadingStatus: false,
  statusError: null,
  provider: 'claude',
  modelByProvider: {},
  mode: 'auto',
  includeContext: true,
  pendingPrompt: null,
  byProject: {},

  async loadStatus(forceRefresh = false) {
    if (get().loadingStatus && !forceRefresh) return get().status;
    set({ loadingStatus: true, statusError: null });
    try {
      const rawStatus = await fetchLocalAgentStatus(forceRefresh);
      const providers = Array.isArray(rawStatus?.providers) ? rawStatus.providers : [];
      const currentProvider = get().provider;
      const currentInstalled = providers.some((p) => p.id === currentProvider && p.installed);
      const nextProvider = currentInstalled ? currentProvider : (rawStatus?.defaultProvider ?? currentProvider);
      const status: LocalAgentBridgeStatus = {
        enabled: Boolean(rawStatus?.enabled),
        defaultProvider: rawStatus?.defaultProvider ?? nextProvider,
        providers,
        ...(rawStatus?.reason ? { reason: rawStatus.reason } : {}),
      };
      set({
        status,
        loadingStatus: false,
        statusError: null,
        provider: nextProvider,
      });
      return status;
    } catch (error) {
      set({
        loadingStatus: false,
        statusError: error instanceof Error ? error.message : String(error),
      });
      return null;
    }
  },

  async loadProjectHistory(projectId: string) {
    if (!projectId) return;
    const status = get().status ?? (await get().loadStatus());
    if (!status?.enabled) return;

    const current = getProjectSlice(get().byProject, projectId);
    if (current.running || current.loadingHistory) return;

    set((state) => ({
      byProject: {
        ...state.byProject,
        [projectId]: { ...getProjectSlice(state.byProject, projectId), loadingHistory: true, error: null },
      },
    }));

    try {
      const history = await fetchLocalAgentHistory(projectId);
      set((state) => {
        const latest = getProjectSlice(state.byProject, projectId);
        // Do not clobber an active local stream if the user sent a turn while loading.
        if (latest.running) return state;
        return {
          byProject: {
            ...state.byProject,
            [projectId]: {
              loaded: true,
              loadingHistory: false,
              messages: history.messages,
              threads: history.threads,
              running: Boolean(history.activeRun),
              activeRunId: history.activeRun?.runId ?? null,
              error: null,
            },
          },
        };
      });
    } catch (error) {
      set((state) => ({
        byProject: {
          ...state.byProject,
          [projectId]: {
            ...getProjectSlice(state.byProject, projectId),
            loaded: true,
            loadingHistory: false,
            error: error instanceof Error ? error.message : String(error),
          },
        },
      }));
    }
  },

  setProvider(provider) {
    set({ provider });
  },

  setModel(provider, model) {
    set((state) => ({
      modelByProvider: {
        ...state.modelByProvider,
        [provider]: model,
      },
    }));
  },

  setMode(mode) {
    set({ mode });
  },

  setIncludeContext(includeContext) {
    set({ includeContext });
  },

  queuePendingPrompt({ projectId, prompt, mode }) {
    const trimmed = prompt.trim();
    if (!projectId || !trimmed) return;
    const entry: PendingAgentPrompt = {
      projectId,
      prompt: trimmed,
      ...(mode ? { mode } : {}),
      createdAt: Date.now(),
    };
    persistPendingPrompt(entry);
    set({ pendingPrompt: entry });
  },

  consumePendingPrompt(projectId) {
    if (!projectId) return null;
    const candidate = get().pendingPrompt ?? readPersistedPendingPrompt();
    if (!candidate) return null;
    if (Date.now() - candidate.createdAt > PENDING_PROMPT_TTL_MS) {
      persistPendingPrompt(null);
      if (get().pendingPrompt) set({ pendingPrompt: null });
      return null;
    }
    if (candidate.projectId !== projectId) return null;
    persistPendingPrompt(null);
    set({ pendingPrompt: null });
    return candidate;
  },

  async sendMessage({ projectId, prompt, editorContext, onToolsCompleted }) {
    const trimmed = prompt.trim();
    if (!projectId || !trimmed) return;
    const slice = getProjectSlice(get().byProject, projectId);
    if (slice.running) return;

    const { provider, modelByProvider, mode, includeContext } = get();
    const selectedModel = modelByProvider[provider]?.trim() || undefined;
    const userMsgId = makeClientId('user');
    const assistantMsgId = makeClientId('assistant');
    const nowIso = new Date().toISOString();

    const userMsg: LocalAgentChatMessage = {
      id: userMsgId,
      role: 'user',
      content: trimmed,
      createdAt: nowIso,
      provider,
      mode,
    };

    const assistantDraft: LocalAgentChatMessage = {
      id: assistantMsgId,
      role: 'assistant',
      content: '',
      createdAt: nowIso,
      provider,
      mode,
      thinking: '',
      toolSteps: [],
    };

    const controller = new AbortController();
    activeControllers.set(projectId, controller);

    set((state) => {
      const prev = getProjectSlice(state.byProject, projectId);
      return {
        byProject: {
          ...state.byProject,
          [projectId]: {
            ...prev,
            loaded: true,
            running: true,
            activeRunId: null,
            error: null,
            messages: [...prev.messages, userMsg, assistantDraft],
          },
        },
      };
    });

    let sawToolCalls = false;
    let sawTerminalEvent = false;

    const updateAssistant = (updater: (msg: LocalAgentChatMessage) => LocalAgentChatMessage) => {
      set((state) => {
        const prev = getProjectSlice(state.byProject, projectId);
        const nextMessages = prev.messages.map((msg) => (msg.id === assistantMsgId ? updater(msg) : msg));
        return {
          byProject: {
            ...state.byProject,
            [projectId]: {
              ...prev,
              messages: nextMessages,
            },
          },
        };
      });
    };

    const handleEvent = (event: AgentStreamEvent) => {
      switch (event.type) {
        case 'run_started':
          set((state) => {
            const prev = getProjectSlice(state.byProject, projectId);
            return {
              byProject: {
                ...state.byProject,
                [projectId]: {
                  ...prev,
                  activeRunId: event.runId,
                  threads: event.cliSessionId
                    ? { ...prev.threads, [event.provider]: event.cliSessionId }
                    : prev.threads,
                },
              },
            };
          });
          break;

        case 'text_delta':
          updateAssistant((msg) => ({
            ...msg,
            content: msg.content + event.delta,
          }));
          break;

        case 'thinking_delta':
          updateAssistant((msg) => ({
            ...msg,
            thinking: (msg.thinking ?? '') + event.delta,
          }));
          break;

        case 'tool_call':
          sawToolCalls = true;
          updateAssistant((msg) => {
            const existing = msg.toolSteps ?? [];
            const already = existing.find((step) => step.callId === event.callId);
            if (already) {
              if (!event.inputPreview || already.inputPreview === event.inputPreview) return msg;
              return {
                ...msg,
                toolSteps: existing.map((step) =>
                  step.callId === event.callId ? { ...step, inputPreview: event.inputPreview } : step,
                ),
              };
            }
            const nextStep: LocalAgentToolStep = {
              callId: event.callId,
              name: event.name,
              status: 'running',
              inputPreview: event.inputPreview,
              startedAt: Date.now(),
            };
            return { ...msg, toolSteps: [...existing, nextStep] };
          });
          break;

        case 'tool_result':
          updateAssistant((msg) => {
            const existing = msg.toolSteps ?? [];
            const found = existing.some((step) => step.callId === event.callId);
            const nextSteps: LocalAgentToolStep[] = found
              ? existing.map((step) =>
                  step.callId === event.callId
                    ? {
                        ...step,
                        status: event.ok ? 'done' : 'error',
                        summary: event.summary,
                        finishedAt: Date.now(),
                      }
                    : step,
                )
              : [
                  ...existing,
                  {
                    callId: event.callId,
                    name: event.name,
                    status: event.ok ? 'done' : 'error',
                    summary: event.summary,
                    startedAt: Date.now(),
                    finishedAt: Date.now(),
                  },
                ];
            return { ...msg, toolSteps: nextSteps };
          });
          break;

        case 'run_completed':
          sawTerminalEvent = true;
          set((state) => {
            const prev = getProjectSlice(state.byProject, projectId);
            const nextMessages = prev.messages.map((msg) =>
              msg.id === assistantMsgId
                ? {
                    ...msg,
                    id: event.messageId || msg.id,
                    content: msg.content || event.text,
                  }
                : msg,
            );
            return {
              byProject: {
                ...state.byProject,
                [projectId]: {
                  ...prev,
                  running: false,
                  activeRunId: null,
                  messages: nextMessages,
                  threads: event.cliSessionId
                    ? { ...prev.threads, [provider]: event.cliSessionId }
                    : prev.threads,
                },
              },
            };
          });
          if (sawToolCalls) {
            onToolsCompleted?.();
          }
          break;

        case 'run_aborted':
          sawTerminalEvent = true;
          updateAssistant((msg) => ({ ...msg, aborted: true }));
          set((state) => {
            const prev = getProjectSlice(state.byProject, projectId);
            return {
              byProject: {
                ...state.byProject,
                [projectId]: { ...prev, running: false, activeRunId: null },
              },
            };
          });
          break;

        case 'run_failed':
          sawTerminalEvent = true;
          updateAssistant((msg) => ({ ...msg, error: event.error }));
          set((state) => {
            const prev = getProjectSlice(state.byProject, projectId);
            return {
              byProject: {
                ...state.byProject,
                [projectId]: { ...prev, running: false, activeRunId: null, error: event.error },
              },
            };
          });
          break;

        case 'stage_update':
        case 'artifact_card':
          // Phase 2 (Form B) structured UI hooks — safely ignored in Phase 1.
          break;
      }
    };

    try {
      await streamLocalAgentTurn(
        projectId,
        {
          provider,
          mode,
          prompt: trimmed,
          ...(selectedModel ? { model: selectedModel } : {}),
          ...(includeContext && editorContext ? { editorContext } : {}),
        },
        handleEvent,
        controller.signal,
      );
      if (!sawTerminalEvent) {
        set((state) => {
          const prev = getProjectSlice(state.byProject, projectId);
          return {
            byProject: {
              ...state.byProject,
              [projectId]: { ...prev, running: false, activeRunId: null },
            },
          };
        });
      }
    } catch (error) {
      const aborted = controller.signal.aborted || (error instanceof DOMException && error.name === 'AbortError');
      if (aborted) {
        updateAssistant((msg) => ({ ...msg, aborted: true }));
        set((state) => {
          const prev = getProjectSlice(state.byProject, projectId);
          return {
            byProject: {
              ...state.byProject,
              [projectId]: { ...prev, running: false, activeRunId: null },
            },
          };
        });
      } else {
        const message = error instanceof Error ? error.message : String(error);
        updateAssistant((msg) => ({ ...msg, error: message }));
        set((state) => {
          const prev = getProjectSlice(state.byProject, projectId);
          return {
            byProject: {
              ...state.byProject,
              [projectId]: { ...prev, running: false, activeRunId: null, error: message },
            },
          };
        });
      }
    } finally {
      activeControllers.delete(projectId);
    }
  },

  async abortProjectRun(projectId: string) {
    const slice = getProjectSlice(get().byProject, projectId);
    const controller = activeControllers.get(projectId);
    if (slice.activeRunId) {
      await abortLocalAgentRun(slice.activeRunId).catch(() => {});
    }
    controller?.abort();
  },

  async resetThread(projectId: string) {
    if (!projectId) return;
    const provider = get().provider;
    const result = await resetLocalAgentThread(projectId, provider);
    set((state) => {
      const prev = getProjectSlice(state.byProject, projectId);
      return {
        byProject: {
          ...state.byProject,
          [projectId]: {
            ...prev,
            threads: result.threads,
          },
        },
      };
    });
  },
}));
