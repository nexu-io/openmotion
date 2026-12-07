import { Button } from 'open-design-ui/button';
import { IconButton } from 'open-design-ui/icon-button';
import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ChangeEvent,
  type ClipboardEvent,
  type DragEvent,
} from 'react';
import {
  type AgentWorkflowMode,
  type LocalAgentChatMessage,
  type LocalAgentEditorContext,
  type LocalAgentProviderStatus,
} from '../../../../shared/local-agent-chat';
import { useI18n } from '../../i18n/I18n';
import {
  ArrowClockwise,
  Plus,
  RemixIcon,
  Sparkle,
  Square,
} from '../../icons/RemixIcons';
import { liveTime } from '../../player';
import { resolveMediaPreviewUrl } from '../../player/components/thumbnailUtils';
import { useAssetPreviewStore } from '../../utils/assetPreviewStore';
import { Menu, MenuItem, MenuRadioGroup, MenuRadioItem, MenuSubmenu } from '../ui/Menu';
import { Tooltip } from '../ui/Tooltip';
import {
  AGENT_ATTACHMENT_ACCEPT,
  MAX_AGENT_ATTACHMENTS,
  agentAttachmentIcon,
  appendUniqueAttachments,
  composePromptWithAttachments,
  formatAttachmentSize,
  parseMessageAttachments,
  revokeAttachmentPreviews,
  uploadAttachmentsToProject,
  type MessageAttachmentRef,
  type PendingAgentAttachment,
} from './agentAttachments';
import { AgentActivityPanel } from './AgentActivityPanel';
import { AgentMarkdown } from './AgentMarkdown';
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

function MessageAttachmentCard({
  item,
  projectId,
}: {
  item: MessageAttachmentRef;
  projectId: string | null;
}) {
  const { t } = useI18n();
  const [mediaFailed, setMediaFailed] = useState(false);
  const mediaUrl = projectId ? resolveMediaPreviewUrl(item.path, projectId) : null;
  const previewable = Boolean(projectId && (item.kind === 'image' || item.kind === 'video' || item.kind === 'audio'));

  const handleOpenPreview = () => {
    if (!projectId || !previewable) return;
    useAssetPreviewStore.getState().setPreviewAsset(item.path, projectId);
  };

  if (item.kind === 'image') {
    return (
      <Button
        type="button"
        variant="plain"
        className="om-agent-msg-media-card"
        data-kind="image"
        disabled={!previewable}
        aria-label={`${t('Preview')} ${item.name}`}
        title={item.name}
        onClick={handleOpenPreview}
      >
        {mediaUrl && !mediaFailed ? (
          <img
            className="om-agent-msg-media-img"
            src={mediaUrl}
            alt={item.name}
            loading="lazy"
            draggable={false}
            onError={() => setMediaFailed(true)}
          />
        ) : (
          <span className="om-agent-msg-media-fallback">
            <RemixIcon name="image-line" size={18} aria-hidden />
            <span className="om-agent-msg-media-caption">{item.name}</span>
          </span>
        )}
      </Button>
    );
  }

  if (item.kind === 'video') {
    return (
      <Button
        type="button"
        variant="plain"
        className="om-agent-msg-media-card"
        data-kind="video"
        disabled={!previewable}
        aria-label={`${t('Preview')} ${item.name}`}
        title={item.name}
        onClick={handleOpenPreview}
      >
        {mediaUrl && !mediaFailed ? (
          <video
            className="om-agent-msg-media-video"
            src={mediaUrl}
            muted
            playsInline
            preload="metadata"
            onError={() => setMediaFailed(true)}
          />
        ) : (
          <span className="om-agent-msg-media-fallback">
            <RemixIcon name="film-line" size={18} aria-hidden />
          </span>
        )}
        <span className="om-agent-msg-video-badge" aria-hidden="true">
          <RemixIcon name="play-fill" size={12} />
        </span>
        <span className="om-agent-msg-media-label">{item.name}</span>
      </Button>
    );
  }

  if (item.kind === 'audio') {
    return (
      <Button
        type="button"
        variant="plain"
        className="om-agent-msg-audio-card"
        data-kind="audio"
        disabled={!previewable}
        aria-label={`${t('Preview')} ${item.name}`}
        title={item.name}
        onClick={handleOpenPreview}
      >
        <span className="om-agent-msg-audio-icon" aria-hidden="true">
          <RemixIcon name="music-2-line" size={14} />
        </span>
        <span className="om-agent-msg-audio-name">{item.name}</span>
        <span className="om-agent-msg-audio-play" aria-hidden="true">
          <RemixIcon name="play-fill" size={11} />
        </span>
      </Button>
    );
  }

  return (
    <span className="om-agent-msg-file-chip" title={item.path}>
      <RemixIcon name={agentAttachmentIcon(item.kind)} size={13} aria-hidden />
      <span className="om-agent-msg-file-name">{item.name}</span>
    </span>
  );
}

function MessageItem({
  message,
  projectId,
  isStreaming,
}: {
  message: LocalAgentChatMessage;
  projectId: string | null;
  isStreaming: boolean;
}) {
  const { locale, t } = useI18n();
  const isZh = locale.toLowerCase().startsWith('zh');

  const parsedUser = useMemo(
    () => (message.role === 'user' ? parseMessageAttachments(message.content) : null),
    [message.role, message.content],
  );
  const displayText = parsedUser ? parsedUser.text : message.content;
  const userAttachments = parsedUser?.attachments ?? [];
  const hasAnswerText = displayText.trim().length > 0;
  const hasActivity =
    message.role === 'assistant' &&
    (Boolean(message.thinking?.trim()) || Boolean(message.toolSteps && message.toolSteps.length > 0));

  return (
    <div className="om-agent-msg" data-role={message.role}>
      {message.role === 'assistant' && hasActivity && (
        <AgentActivityPanel
          thinking={message.thinking}
          toolSteps={message.toolSteps}
          isStreaming={isStreaming}
          hasAnswerText={hasAnswerText}
        />
      )}

      {userAttachments.length > 0 && (
        <div className="om-agent-msg-attachments" role="list" aria-label={t('Add attachment')}>
          {userAttachments.map((item) => (
            <div key={item.path} role="listitem">
              <MessageAttachmentCard item={item} projectId={projectId} />
            </div>
          ))}
        </div>
      )}

      {message.role === 'user' && displayText && (
        <div className="om-agent-bubble">{displayText}</div>
      )}

      {message.role === 'assistant' && hasAnswerText && (
        <div className="om-agent-bubble">
          <AgentMarkdown content={displayText} />
        </div>
      )}

      {message.role === 'assistant' && !hasAnswerText && isStreaming && !hasActivity && (
        <div className="om-agent-streaming-hint">
          <RemixIcon name="loader-4-line" size={13} className="om-agent-step-spinner" aria-hidden />
          <span>{isZh ? '正在思考…' : t('Thinking…')}</span>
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
  const [attachments, setAttachments] = useState<PendingAgentAttachment[]>([]);
  const [dragActive, setDragActive] = useState(false);
  const [uploading, setUploading] = useState(false);
  const listRef = useRef<HTMLDivElement | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const autoScrollRef = useRef(true);
  const attachmentsRef = useRef<PendingAgentAttachment[]>([]);
  attachmentsRef.current = attachments;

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

  useEffect(() => {
    return () => revokeAttachmentPreviews(attachmentsRef.current);
  }, []);

  const messages = projectState?.messages ?? [];
  const running = Boolean(projectState?.running);
  const activeThreadId = projectState?.threads?.[provider];
  const busy = running || uploading;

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

  const activeProviderStatus = useMemo(
    () => providerList.find((item) => item.id === provider) ?? providerList[0] ?? null,
    [providerList, provider],
  );

  const activeModelBadge = useMemo(() => {
    if (!activeProviderStatus) return '';
    const selectedId = modelByProvider[activeProviderStatus.id]?.trim();
    if (!selectedId) return '';
    return activeProviderStatus.models.find((m) => m.id === selectedId)?.label ?? selectedId;
  }, [activeProviderStatus, modelByProvider]);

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

  const addFiles = useCallback(
    (incoming: readonly File[]) => {
      if (incoming.length === 0) return;
      let hitLimit = false;
      setAttachments((previous) => {
        const result = appendUniqueAttachments(previous, incoming);
        hitLimit = result.hitLimit;
        return result.next;
      });
      if (hitLimit) {
        showToast?.(t('Up to {count} attachments per prompt.', { count: MAX_AGENT_ATTACHMENTS }));
      }
    },
    [showToast, t],
  );

  const removeAttachment = useCallback((id: string) => {
    setAttachments((previous) => {
      const target = previous.find((item) => item.id === id);
      if (target) revokeAttachmentPreviews([target]);
      return previous.filter((item) => item.id !== id);
    });
  }, []);

  const clearAttachments = useCallback(() => {
    setAttachments((previous) => {
      revokeAttachmentPreviews(previous);
      return [];
    });
  }, []);

  const handleFileChange = (event: ChangeEvent<HTMLInputElement>) => {
    const picked = event.target.files ? Array.from(event.target.files) : [];
    addFiles(picked);
    event.target.value = '';
  };

  const handlePaste = (event: ClipboardEvent<HTMLTextAreaElement>) => {
    const pastedFiles = Array.from(event.clipboardData?.files ?? []);
    if (pastedFiles.length > 0) {
      addFiles(pastedFiles);
    }
  };

  const handleDragOver = (event: DragEvent<HTMLDivElement>) => {
    if (!event.dataTransfer?.types?.includes('Files')) return;
    event.preventDefault();
    if (!dragActive) setDragActive(true);
  };

  const handleDragLeave = (event: DragEvent<HTMLDivElement>) => {
    if (!event.currentTarget.contains(event.relatedTarget as Node | null)) {
      setDragActive(false);
    }
  };

  const handleDrop = (event: DragEvent<HTMLDivElement>) => {
    event.preventDefault();
    setDragActive(false);
    const dropped = Array.from(event.dataTransfer?.files ?? []);
    if (dropped.length > 0) {
      addFiles(dropped);
    }
  };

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
    async (
      overridePrompt?: string,
      overrideMode?: AgentWorkflowMode,
      overrideAttachmentPaths?: readonly string[],
    ) => {
      if (!projectId || running || uploading) return;
      const baseText = (overridePrompt ?? draft).trim();
      const pendingFiles = overridePrompt ? [] : [...attachmentsRef.current];
      if (!baseText && pendingFiles.length === 0) return;

      let finalPrompt = baseText;
      let uploadedPaths: readonly string[] = overrideAttachmentPaths ?? [];
      if (pendingFiles.length > 0) {
        setUploading(true);
        try {
          const result = await uploadAttachmentsToProject(
            projectId,
            pendingFiles.map((item) => item.file),
          );
          if (result.failedCount > 0) {
            showToast?.(t('Some attachments could not be uploaded.'));
          }
          if (result.uploadedPaths.length > 0) {
            onRefreshProject?.();
          }
          if (!baseText && result.uploadedPaths.length === 0) {
            return;
          }
          uploadedPaths = result.uploadedPaths;
          finalPrompt = composePromptWithAttachments(
            baseText,
            result.uploadedPaths,
            t('Create a motion video using the attached files.'),
          );
        } finally {
          setUploading(false);
        }
      }

      if (overrideMode) setMode(overrideMode);
      if (!overridePrompt) {
        setDraft('');
        clearAttachments();
      }
      autoScrollRef.current = true;
      await sendMessage({
        projectId,
        prompt: finalPrompt,
        editorContext: buildEditorContext(),
        ...(uploadedPaths.length > 0 ? { attachmentPaths: uploadedPaths } : {}),
        onToolsCompleted: () => {
          onRefreshProject?.();
        },
      });
    },
    [
      projectId,
      running,
      uploading,
      draft,
      setMode,
      sendMessage,
      buildEditorContext,
      onRefreshProject,
      showToast,
      t,
      clearAttachments,
    ],
  );

  useEffect(() => {
    if (!projectId || running || uploading) return;
    if (!status && !statusError) return;
    const queued = consumePendingPrompt(projectId);
    if (!queued) return;
    if (queued.mode) setMode(queued.mode);
    if (status?.enabled && activeProviderStatus?.installed) {
      void handleSend(queued.prompt, queued.mode, queued.attachmentPaths);
    } else {
      setDraft(queued.prompt);
    }
  }, [
    projectId,
    running,
    uploading,
    status,
    statusError,
    pendingPrompt,
    activeProviderStatus?.installed,
    consumePendingPrompt,
    setMode,
    handleSend,
  ]);

  const handleResetThread = useCallback(async () => {
    if (!projectId || busy) return;
    try {
      await resetThread(projectId);
      showToast?.(t('Started a new CLI context for the next message'));
    } catch (error) {
      showToast?.(error instanceof Error ? error.message : t('Failed to reset conversation context'));
    }
  }, [projectId, busy, resetThread, showToast, t]);

  const handleRefreshStatus = useCallback(async () => {
    const next = await loadStatus(true);
    if (next) {
      showToast?.(t('Refreshed local Agent status'));
    }
  }, [loadStatus, showToast, t]);

  const inputDisabled = !projectId || !status?.enabled || !activeProviderStatus?.installed || busy;
  const canSend = !inputDisabled && (draft.trim().length > 0 || attachments.length > 0);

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
      <div className="om-agent-topbar">
        <div className="om-agent-mode-bar" role="group" aria-label={t('Workflow mode')}>
          {MODE_OPTIONS.map((opt) => (
            <Button
              key={opt.id}
              type="button"
              variant="plain"
              className="om-agent-mode-chip"
              data-active={mode === opt.id}
              disabled={busy}
              onClick={() => setMode(opt.id)}
            >
              {t(opt.label)}
            </Button>
          ))}
        </div>

        <div className="om-agent-toolbar-actions">
          {status?.enabled && activeProviderStatus?.installed && (
            <span className="om-agent-thread-pill" title={activeThreadId || undefined}>
              {activeThreadId ? t('Linked') : t('New')}
            </span>
          )}
          <Tooltip label={t('Refresh local Agent status')}>
            <IconButton
              type="button"
              size="sm"
              variant="ghost"
              aria-label={t('Refresh local Agent status')}
              disabled={loadingStatus}
              icon={<ArrowClockwise size={14} aria-hidden />}
              onClick={() => void handleRefreshStatus()}
            />
          </Tooltip>
          <Tooltip label={t('New CLI thread')}>
            <IconButton
              type="button"
              size="sm"
              variant="ghost"
              aria-label={t('New CLI thread')}
              disabled={!projectId || busy || !activeThreadId}
              icon={<Plus size={14} aria-hidden />}
              onClick={() => void handleResetThread()}
            />
          </Tooltip>
        </div>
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
                  disabled={inputDisabled}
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
              projectId={projectId}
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

        <div
          className="om-agent-input-box"
          data-drag-active={dragActive || undefined}
          onDragOver={handleDragOver}
          onDragLeave={handleDragLeave}
          onDrop={handleDrop}
        >
          <input
            ref={fileInputRef}
            type="file"
            className="sr-only"
            multiple
            accept={AGENT_ATTACHMENT_ACCEPT}
            aria-label={t('Add attachment')}
            onChange={handleFileChange}
          />

          {attachments.length > 0 && (
            <div className="om-agent-attachment-list" role="list" aria-label={t('Add attachment')}>
              {attachments.map((item) => (
                <div key={item.id} className="om-agent-attachment-item" role="listitem">
                  {item.previewUrl ? (
                    <img
                      className="om-agent-attachment-thumb"
                      src={item.previewUrl}
                      alt={item.file.name}
                      draggable={false}
                    />
                  ) : (
                    <span className="om-agent-attachment-icon" aria-hidden="true">
                      <RemixIcon name={agentAttachmentIcon(item.kind)} size={13} />
                    </span>
                  )}
                  <span className="om-agent-attachment-meta">
                    <span className="om-agent-attachment-name" title={item.file.name}>
                      {item.file.name}
                    </span>
                    <span className="om-agent-attachment-size">{formatAttachmentSize(item.file.size)}</span>
                  </span>
                  <IconButton
                    type="button"
                    variant="plain"
                    className="om-agent-attachment-remove"
                    disabled={busy}
                    aria-label={t('Remove attachment')}
                    title={t('Remove attachment')}
                    icon={<RemixIcon name="close-line" size={12} />}
                    onClick={() => removeAttachment(item.id)}
                  />
                </div>
              ))}
            </div>
          )}

          <textarea
            className="om-agent-textarea"
            value={draft}
            placeholder={
              dragActive
                ? t('Drop files to attach')
                : status?.enabled
                  ? t('Ask your local Agent to plan, edit, or remix this video…')
                  : t('Enable LOCAL_AGENT_BRIDGE_ENABLED=true on the local backend…')
            }
            disabled={inputDisabled}
            rows={2}
            onChange={(e) => setDraft(e.target.value)}
            onPaste={handlePaste}
            onKeyDown={(e) => {
              if (e.key === 'Enter' && !e.shiftKey) {
                e.preventDefault();
                if (e.nativeEvent.isComposing || e.keyCode === 229) return;
                if (canSend) void handleSend();
              }
            }}
          />

          <div className="om-agent-composer-actions">
            <div className="om-agent-composer-tools">
              <Tooltip label={t('Add attachment')}>
                <IconButton
                  type="button"
                  size="sm"
                  variant="ghost"
                  className="om-agent-attach-btn"
                  aria-label={t('Add attachment')}
                  disabled={inputDisabled || attachments.length >= MAX_AGENT_ATTACHMENTS}
                  icon={<RemixIcon name="add-line" size={15} />}
                  onClick={() => fileInputRef.current?.click()}
                />
              </Tooltip>

              {activeProviderStatus && (
                <Menu
                  aria-label={t('Local Agent')}
                  className="om-selection-panel om-menu-panel om-agent-selector-menu"
                  align="start"
                  side="top"
                  trigger={
                    <Button
                      type="button"
                      variant="plain"
                      className="om-agent-selector-pill"
                      disabled={busy}
                      aria-label={t('Select local Agent and model')}
                    >
                      <span
                        className="om-agent-status-dot"
                        data-ready={activeProviderStatus.installed}
                        aria-hidden="true"
                      />
                      <span className="om-agent-selector-name">{activeProviderStatus.label}</span>
                      {activeModelBadge && (
                        <span className="om-agent-selector-model" title={activeModelBadge}>
                          {activeModelBadge}
                        </span>
                      )}
                      <RemixIcon name="arrow-down-s-line" size={13} />
                    </Button>
                  }
                >
                  {providerList.map((item) => {
                    if (!item.installed) {
                      return (
                        <MenuItem key={item.id} disabled>
                          <span className="om-menu-label">
                            <span className="om-agent-status-dot" data-ready={false} aria-hidden="true" />
                            <span>{item.label}</span>
                          </span>
                          <span className="om-menu-detail">{t('Not installed')}</span>
                        </MenuItem>
                      );
                    }
                    const isCurrentAgent = item.id === activeProviderStatus.id;
                    const selectedModel = modelByProvider[item.id]?.trim() || DEFAULT_MODEL_SENTINEL;
                    const detailLabel = isCurrentAgent
                      ? (item.models.find((m) => m.id === selectedModel)?.label ??
                        (selectedModel === DEFAULT_MODEL_SENTINEL
                          ? (item.defaultModel ?? t('Default'))
                          : selectedModel))
                      : undefined;
                    return (
                      <MenuSubmenu
                        key={item.id}
                        aria-label={item.label}
                        className="om-selection-panel om-menu-panel om-agent-model-submenu"
                        label={
                          <span className="om-menu-label">
                            <span className="om-agent-status-dot" data-ready={true} aria-hidden="true" />
                            <span>{item.label}</span>
                          </span>
                        }
                        detail={detailLabel}
                      >
                        <MenuRadioGroup
                          value={isCurrentAgent ? selectedModel : ''}
                          onValueChange={(nextValue) => {
                            setProvider(item.id);
                            setModel(
                              item.id,
                              nextValue === DEFAULT_MODEL_SENTINEL ? '' : String(nextValue),
                            );
                          }}
                        >
                          <MenuRadioItem value={DEFAULT_MODEL_SENTINEL} closeOnClick>
                            {item.defaultModel
                              ? `${t('Default')} (${item.defaultModel})`
                              : t('Default model')}
                          </MenuRadioItem>
                          {item.models.map((model) => (
                            <MenuRadioItem key={model.id} value={model.id} closeOnClick>
                              {model.label}
                            </MenuRadioItem>
                          ))}
                          {selectedModel !== DEFAULT_MODEL_SENTINEL &&
                            !item.models.some((model) => model.id === selectedModel) && (
                              <MenuRadioItem value={selectedModel} closeOnClick>
                                {selectedModel}
                              </MenuRadioItem>
                            )}
                        </MenuRadioGroup>
                      </MenuSubmenu>
                    );
                  })}
                </Menu>
              )}
            </div>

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
              <IconButton
                type="button"
                variant="plain"
                className="om-agent-send-btn"
                disabled={!canSend}
                aria-busy={uploading || undefined}
                aria-label={uploading ? t('Uploading attachments…') : t('Send')}
                title={uploading ? t('Uploading attachments…') : t('Send')}
                icon={<RemixIcon name={uploading ? 'loader-4-line' : 'arrow-up-line'} size={15} />}
                onClick={() => void handleSend()}
              />
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
