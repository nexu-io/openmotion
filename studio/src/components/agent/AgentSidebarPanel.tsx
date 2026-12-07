import { Button } from 'open-design-ui/button';
import { IconButton } from 'open-design-ui/icon-button';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  isLocalAgentProviderId,
  type AgentWorkflowMode,
  type LocalAgentChatMessage,
  type LocalAgentEditorContext,
  type LocalAgentProviderStatus,
} from '../../../../shared/local-agent-chat';
import { useI18n } from '../../i18n/I18n';
import {
  ArrowClockwise,
  CaretDown,
  CaretRight,
  Lightning,
  Plus,
  Sparkle,
  Square,
} from '../../icons/RemixIcons';
import { liveTime } from '../../player';
import { Select, type SelectOption } from '../ui/Select';
import { useAgentPanelStore } from './agentPanelStore';
import './AgentSidebarPanel.css';

const DEFAULT_MODEL_SENTINEL = '__default__';

export interface AgentSidebarPanelProps {
  readonly projectId: string | null;
  readonly compositionPath?: string | null;
  readonly selectedElementIds?: readonly string[];
  readonly selectedSummary?: string;
  readonly onRefreshProject?: () => void;
  readonly showToast?: (message: string) => void;
}

const MODE_OPTIONS: ReadonlyArray<{ id: AgentWorkflowMode; label: string }> = [
  { id: 'auto', label: 'Auto' },
  { id: 'director', label: 'Director' },
  { id: 'edit', label: 'Edit' },
  { id: 'template', label: 'Templates' },
];

const STARTER_PROMPTS: ReadonlyArray<{
  mode: AgentWorkflowMode;
  tag: string;
  text: string;
}> = [
  {
    mode: 'edit',
    tag: 'Edit',
    text: 'Inspect this project and tighten the opening title animation and pacing.',
  },
  {
    mode: 'director',
    tag: 'Director',
    text: 'Plan a 12-second product reveal motion video with a shot-by-shot action script first.',
  },
  {
    mode: 'template',
    tag: 'Templates',
    text: 'Recommend 3 editable templates from the catalog suited for a SaaS product launch.',
  },
];

function MessageItem({
  message,
  isStreaming,
}: {
  message: LocalAgentChatMessage;
  isStreaming: boolean;
}) {
  const { t } = useI18n();
  const [thinkingOpen, setThinkingOpen] = useState(false);

  return (
    <div className="om-agent-msg" data-role={message.role}>
      {message.role === 'assistant' && message.thinking && message.thinking.trim().length > 0 && (
        <div className="om-agent-thinking">
          <Button
            type="button"
            variant="plain"
            className="om-agent-thinking-toggle"
            onClick={() => setThinkingOpen((open) => !open)}
          >
            {thinkingOpen ? <CaretDown size={12} aria-hidden /> : <CaretRight size={12} aria-hidden />}
            <span>{t('Reasoning')}</span>
          </Button>
          {thinkingOpen && <div className="om-agent-thinking-body">{message.thinking}</div>}
        </div>
      )}

      {message.role === 'assistant' && message.toolSteps && message.toolSteps.length > 0 && (
        <div className="om-agent-tools" aria-label={t('Tool calls')}>
          {message.toolSteps.map((step) => (
            <div key={step.callId} className="om-agent-tool-item">
              <div className="om-agent-tool-row">
                <span className="om-agent-tool-dot" data-status={step.status} aria-hidden />
                <Lightning size={11} aria-hidden />
                <span>{step.name}</span>
              </div>
              {step.inputPreview && <div className="om-agent-tool-detail">{step.inputPreview}</div>}
              {step.summary && <div className="om-agent-tool-detail">{step.summary}</div>}
            </div>
          ))}
        </div>
      )}

      {(message.content || (message.role === 'assistant' && isStreaming)) && (
        <div className="om-agent-bubble">
          {message.content || (isStreaming ? t('Thinking…') : '')}
        </div>
      )}

      {message.aborted && <div className="om-agent-msg-status">{t('Stopped')}</div>}
      {message.error && <div className="om-agent-msg-error">{message.error}</div>}
    </div>
  );
}

export function AgentSidebarPanel({
  projectId,
  compositionPath,
  selectedElementIds,
  selectedSummary,
  onRefreshProject,
  showToast,
}: AgentSidebarPanelProps) {
  const { t } = useI18n();
  const [draft, setDraft] = useState('');
  const listRef = useRef<HTMLDivElement | null>(null);
  const autoScrollRef = useRef(true);

  const status = useAgentPanelStore((s) => s.status);
  const loadingStatus = useAgentPanelStore((s) => s.loadingStatus);
  const statusError = useAgentPanelStore((s) => s.statusError);
  const provider = useAgentPanelStore((s) => s.provider);
  const modelByProvider = useAgentPanelStore((s) => s.modelByProvider);
  const mode = useAgentPanelStore((s) => s.mode);
  const includeContext = useAgentPanelStore((s) => s.includeContext);
  const pendingPrompt = useAgentPanelStore((s) => s.pendingPrompt);
  const projectState = useAgentPanelStore((s) => (projectId ? s.byProject[projectId] : undefined));

  const loadStatus = useAgentPanelStore((s) => s.loadStatus);
  const loadProjectHistory = useAgentPanelStore((s) => s.loadProjectHistory);
  const setProvider = useAgentPanelStore((s) => s.setProvider);
  const setModel = useAgentPanelStore((s) => s.setModel);
  const setMode = useAgentPanelStore((s) => s.setMode);
  const setIncludeContext = useAgentPanelStore((s) => s.setIncludeContext);
  const consumePendingPrompt = useAgentPanelStore((s) => s.consumePendingPrompt);
  const sendMessage = useAgentPanelStore((s) => s.sendMessage);
  const abortProjectRun = useAgentPanelStore((s) => s.abortProjectRun);
  const resetThread = useAgentPanelStore((s) => s.resetThread);

  useEffect(() => {
    void loadStatus();
  }, [loadStatus]);

  useEffect(() => {
    if (projectId && status?.enabled) {
      void loadProjectHistory(projectId);
    }
  }, [projectId, status?.enabled, loadProjectHistory]);

  const messages = projectState?.messages ?? [];
  const running = Boolean(projectState?.running);
  const activeThreadId = projectState?.threads?.[provider];

  const activeProviderStatus = useMemo(
    () => status?.providers.find((item) => item.id === provider),
    [status, provider],
  );

  const handleScroll = useCallback(() => {
    const el = listRef.current;
    if (!el) return;
    const distanceFromBottom = el.scrollHeight - el.scrollTop - el.clientHeight;
    autoScrollRef.current = distanceFromBottom < 48;
  }, []);

  useEffect(() => {
    if (!autoScrollRef.current) return;
    const el = listRef.current;
    if (el) {
      el.scrollTop = el.scrollHeight;
    }
  }, [messages, running]);

  const buildEditorContext = useCallback((): LocalAgentEditorContext => {
    const tSec = liveTime.latest();
    return {
      ...(compositionPath ? { compositionPath } : {}),
      ...(Number.isFinite(tSec) ? { currentTime: Number(tSec.toFixed(2)) } : {}),
      ...(selectedElementIds && selectedElementIds.length > 0 ? { selectedElementIds } : {}),
      ...(selectedSummary ? { selectedSummary } : {}),
    };
  }, [compositionPath, selectedElementIds, selectedSummary]);

  const handleSend = useCallback(
    async (overridePrompt?: string, overrideMode?: AgentWorkflowMode) => {
      if (!projectId || running) return;
      const text = (overridePrompt ?? draft).trim();
      if (!text) return;
      if (overrideMode) setMode(overrideMode);
      if (!overridePrompt) setDraft('');
      autoScrollRef.current = true;
      await sendMessage({
        projectId,
        prompt: text,
        editorContext: buildEditorContext(),
        onToolsCompleted: () => {
          onRefreshProject?.();
        },
      });
    },
    [projectId, running, draft, setMode, sendMessage, buildEditorContext, onRefreshProject],
  );

  useEffect(() => {
    if (!projectId || running) return;
    // Wait until status is known (or failed to load) before deciding whether to auto-send or pre-fill.
    if (!status && !statusError) return;
    const queued = consumePendingPrompt(projectId);
    if (!queued) return;
    if (queued.mode) setMode(queued.mode);
    if (status?.enabled && activeProviderStatus?.installed) {
      void handleSend(queued.prompt, queued.mode);
    } else {
      setDraft(queued.prompt);
    }
  }, [
    projectId,
    running,
    status,
    statusError,
    pendingPrompt,
    activeProviderStatus?.installed,
    consumePendingPrompt,
    setMode,
    handleSend,
  ]);

  const handleResetThread = useCallback(async () => {
    if (!projectId || running) return;
    try {
      await resetThread(projectId);
      showToast?.(t('Started a new CLI context for the next message'));
    } catch (error) {
      showToast?.(error instanceof Error ? error.message : t('Failed to reset conversation context'));
    }
  }, [projectId, running, resetThread, showToast, t]);

  const handleRefreshStatus = useCallback(async () => {
    const next = await loadStatus(true);
    if (next) {
      showToast?.(t('Refreshed local Agent status'));
    }
  }, [loadStatus, showToast, t]);

  const providerList: readonly LocalAgentProviderStatus[] = useMemo(
    () =>
      status?.providers.length
        ? status.providers
        : [
            { id: 'claude', label: 'Claude Code', bin: 'claude', installed: false, models: [] },
            { id: 'codex', label: 'Codex CLI', bin: 'codex', installed: false, models: [] },
          ],
    [status],
  );

  const providerOptions: SelectOption[] = useMemo(
    () =>
      providerList.map((item) => ({
        value: item.id,
        label: item.label,
        icon: <span className="om-agent-status-dot" data-ready={item.installed} aria-hidden />,
        description: item.installed ? item.version || t('Installed') : t('Not installed'),
      })),
    [providerList, t],
  );

  const selectedModelValue = modelByProvider[provider]?.trim() || DEFAULT_MODEL_SENTINEL;

  const modelOptions: SelectOption[] = useMemo(() => {
    const defaultLabel = activeProviderStatus?.defaultModel
      ? `${t('Default')} (${activeProviderStatus.defaultModel})`
      : t('Default model');
    const items: SelectOption[] = [
      {
        value: DEFAULT_MODEL_SENTINEL,
        label: defaultLabel,
        description: t('Use CLI default model'),
      },
    ];
    for (const model of activeProviderStatus?.models ?? []) {
      items.push({
        value: model.id,
        label: model.label,
        ...(model.description ? { description: model.description } : {}),
      });
    }
    if (
      selectedModelValue !== DEFAULT_MODEL_SENTINEL &&
      !items.some((item) => item.value === selectedModelValue)
    ) {
      items.push({
        value: selectedModelValue,
        label: selectedModelValue,
      });
    }
    return items;
  }, [activeProviderStatus, selectedModelValue, t]);

  const canSend =
    Boolean(projectId) &&
    Boolean(status?.enabled) &&
    Boolean(activeProviderStatus?.installed) &&
    !running &&
    draft.trim().length > 0;

  const contextLabel = useMemo(() => {
    const parts: string[] = [];
    if (compositionPath) parts.push(compositionPath);
    if (selectedElementIds && selectedElementIds.length > 0) {
      parts.push(
        selectedElementIds.length === 1
          ? `1 ${t('selected')}`
          : `${selectedElementIds.length} ${t('selected')}`,
      );
    }
    return parts.length > 0 ? parts.join(' · ') : t('Attach editor context');
  }, [compositionPath, selectedElementIds, t]);

  return (
    <div className="om-agent-panel" data-testid="agent-sidebar-panel">
      <div className="om-agent-toolbar">
        <div className="om-agent-select-wrap">
          <Select
            label={t('Local Agent')}
            value={provider}
            options={providerOptions}
            disabled={running}
            className="om-agent-select-trigger"
            onCommit={(next) => {
              if (isLocalAgentProviderId(next)) {
                setProvider(next);
              }
            }}
          />
        </div>

        <div className="om-agent-toolbar-actions">
          <IconButton
            type="button"
            size="sm"
            variant="ghost"
            aria-label={t('Refresh local Agent status')}
            disabled={loadingStatus}
            icon={<ArrowClockwise size={14} aria-hidden />}
            onClick={() => void handleRefreshStatus()}
          />
          <IconButton
            type="button"
            size="sm"
            variant="ghost"
            aria-label={t('New CLI thread')}
            disabled={!projectId || running || !activeThreadId}
            icon={<Plus size={14} aria-hidden />}
            onClick={() => void handleResetThread()}
          />
        </div>
      </div>

      {status?.enabled && activeProviderStatus?.installed && (
        <div className="om-agent-model-row">
          <div className="om-agent-select-wrap">
            <Select
              label={t('Model')}
              value={selectedModelValue}
              options={modelOptions}
              disabled={running}
              className="om-agent-select-trigger"
              onCommit={(next) => {
                setModel(provider, next === DEFAULT_MODEL_SENTINEL ? '' : next);
              }}
            />
          </div>
          <span className="om-agent-thread-pill" title={activeThreadId || undefined}>
            {activeThreadId ? t('Linked') : t('New')}
          </span>
        </div>
      )}

      <div className="om-agent-mode-bar" role="group" aria-label={t('Workflow mode')}>
        {MODE_OPTIONS.map((opt) => (
          <Button
            key={opt.id}
            type="button"
            variant="plain"
            className="om-agent-mode-chip"
            data-active={mode === opt.id}
            disabled={running}
            onClick={() => setMode(opt.id)}
          >
            {t(opt.label)}
          </Button>
        ))}
      </div>

      <div ref={listRef} className="om-agent-messages" onScroll={handleScroll}>
        {statusError ? (
          <div className="om-agent-empty">
            <h3 className="om-agent-empty-title">{t('Could not reach local Agent bridge')}</h3>
            <p className="om-agent-empty-desc">{statusError}</p>
          </div>
        ) : status && !status.enabled ? (
          <div className="om-agent-empty">
            <h3 className="om-agent-empty-title">
              <Sparkle size={15} aria-hidden />
              <span>{t('Local Agent bridge is off')}</span>
            </h3>
            <p className="om-agent-empty-desc">
              {status.reason ||
                t('Enable LOCAL_AGENT_BRIDGE_ENABLED=true on the local backend to chat with Claude Code or Codex directly inside Studio.')}
            </p>
            <code className="om-agent-empty-code">LOCAL_AGENT_BRIDGE_ENABLED=true npm start</code>
          </div>
        ) : status?.enabled && activeProviderStatus && !activeProviderStatus.installed ? (
          <div className="om-agent-empty">
            <h3 className="om-agent-empty-title">
              <span>{t('{value0} is not installed', { value0: activeProviderStatus.label })}</span>
            </h3>
            <p className="om-agent-empty-desc">
              {t('Install and sign in to `{value0}` in your terminal, or switch to another installed local Agent above.', {
                value0: activeProviderStatus.bin,
              })}
            </p>
          </div>
        ) : messages.length === 0 ? (
          <div className="om-agent-empty">
            <h3 className="om-agent-empty-title">
              <Sparkle size={15} aria-hidden />
              <span>{t('Create & edit with your local Agent')}</span>
            </h3>
            <p className="om-agent-empty-desc">
              {t('Uses your local CLI login and edits this project live through OpenMotion MCP.')}
            </p>
            <div className="om-agent-starters">
              {STARTER_PROMPTS.map((starter) => (
                <Button
                  key={starter.tag}
                  type="button"
                  variant="plain"
                  className="om-agent-starter-btn"
                  disabled={!projectId || !status?.enabled || !activeProviderStatus?.installed || running}
                  onClick={() => void handleSend(starter.text, starter.mode)}
                >
                  <span className="om-agent-starter-tag">{t(starter.tag)}</span>
                  <span>{starter.text}</span>
                </Button>
              ))}
            </div>
          </div>
        ) : (
          messages.map((message, index) => (
            <MessageItem
              key={message.id}
              message={message}
              isStreaming={running && index === messages.length - 1 && message.role === 'assistant'}
            />
          ))
        )}
      </div>

      <div className="om-agent-composer">
        <div className="om-agent-context-row">
          <Button
            type="button"
            variant="plain"
            className="om-agent-context-toggle"
            data-active={includeContext}
            onClick={() => setIncludeContext(!includeContext)}
          >
            <span>{includeContext ? '●' : '○'}</span>
            <span>{contextLabel}</span>
          </Button>
        </div>

        <div className="om-agent-input-box">
          <textarea
            className="om-agent-textarea"
            value={draft}
            placeholder={
              status?.enabled
                ? t('Ask your local Agent to plan, edit, or remix this video…')
                : t('Enable LOCAL_AGENT_BRIDGE_ENABLED=true on the local backend…')
            }
            disabled={!projectId || !status?.enabled || !activeProviderStatus?.installed || running}
            rows={2}
            onChange={(e) => setDraft(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing) {
                e.preventDefault();
                if (canSend) void handleSend();
              }
            }}
          />

          <div className="om-agent-composer-actions">
            <span className="om-agent-hint">
              {running ? t('Running via OpenMotion MCP…') : t('Enter to send · Shift+Enter newline')}
            </span>

            {running ? (
              <Button
                type="button"
                size="sm"
                variant="danger"
                icon={<Square size={12} aria-hidden />}
                onClick={() => projectId && void abortProjectRun(projectId)}
              >
                {t('Stop')}
              </Button>
            ) : (
              <Button
                type="button"
                size="sm"
                variant="primary"
                disabled={!canSend}
                onClick={() => void handleSend()}
              >
                {t('Send')}
              </Button>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
