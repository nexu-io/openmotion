import { Button } from 'open-design-ui/button';
import { IconButton } from 'open-design-ui/icon-button';
import {
  useCallback,
  useEffect,
  useId,
  useMemo,
  useRef,
  useState,
  type ChangeEvent,
  type ClipboardEvent,
  type DragEvent,
  type FormEvent,
  type KeyboardEvent,
} from 'react';
import { isVideoStudioOnlyMode } from '../../../shared/product-profile';
import {
  AGENT_ATTACHMENT_ACCEPT,
  MAX_AGENT_ATTACHMENTS,
  agentAttachmentIcon,
  appendUniqueAttachments,
  composePromptWithAttachments,
  formatAttachmentSize,
  revokeAttachmentPreviews,
  uploadAttachmentsToProject,
  type PendingAgentAttachment,
} from '../components/agent/agentAttachments';
import { useAgentPanelStore } from '../components/agent/agentPanelStore';
import { StudioToastViewport } from '../components/StudioToastViewport';
import { Menu, MenuItem, MenuRadioGroup, MenuRadioItem, MenuSubmenu } from '../components/ui/Menu';
import { useToast } from '../hooks/useToast';
import { useI18n } from '../i18n/I18n';
import { RemixIcon } from '../icons/RemixIcons';
import { reportCreativeClick } from './exploreTracking';
import { useWorkspaceChrome } from './WorkspaceChromeContext';
import './motionPromptHero.css';

const DEFAULT_MODEL_SENTINEL = '__default__';

interface PromptSuggestion {
  readonly id: string;
  readonly label: string;
  readonly prompt: string;
}

const PROMPT_SUGGESTIONS: readonly PromptSuggestion[] = [
  {
    id: 'launch-video',
    label: 'Make my launch video',
    prompt: 'Create a 15-second product launch motion video with bold kinetic typography and crisp transitions.',
  },
  {
    id: 'animate-logo',
    label: 'Animate my logo',
    prompt: 'Create a clean 6-second logo reveal animation with smooth geometric motion and subtle glow.',
  },
  {
    id: 'changelog-video',
    label: 'Turn my changelog into a video',
    prompt: 'Turn a product changelog into a fast-paced 20-second feature highlight video with clear feature cards.',
  },
  {
    id: 'animated-chart',
    label: 'Make an animated chart',
    prompt: 'Create an animated data storytelling clip with smooth bar and line chart reveals and key metric callouts.',
  },
  {
    id: 'explain-product',
    label: 'Explain my product in 30 seconds',
    prompt: 'Create a 30-second product explainer video covering the problem, three core capabilities, and a closing CTA.',
  },
  {
    id: 'recreate-viral',
    label: 'Recreate a viral video',
    prompt: 'Design a high-energy social motion graphic video with punchy rhythm, bold captions, and dynamic scene cuts.',
  },
];

function deriveProjectTitle(prompt: string, attachments: readonly PendingAgentAttachment[]): string {
  const normalized = prompt.replace(/\s+/g, ' ').trim();
  if (normalized) {
    const firstSentence = normalized.split(/[。！？.!?\n]/, 1)[0]?.trim() || normalized;
    const maxLen = 48;
    return firstSentence.length > maxLen ? `${firstSentence.slice(0, maxLen).trimEnd()}…` : firstSentence;
  }
  const firstFile = attachments[0]?.file.name;
  if (!firstFile) return '';
  const stem = firstFile.replace(/\.[^.]+$/, '').trim() || firstFile;
  return stem.length > 48 ? `${stem.slice(0, 48).trimEnd()}…` : stem;
}

export interface MotionPromptHeroProps {
  readonly editorDisabled: boolean;
  readonly onOpenEditor: () => void;
  readonly onStartScenario?: () => void;
}

export function MotionPromptHero({
  editorDisabled,
  onOpenEditor,
  onStartScenario,
}: MotionPromptHeroProps) {
  const { t } = useI18n();
  const { workspace, switchingDisabled, guestMode, startGuestSignIn } = useWorkspaceChrome();
  const toast = useToast();
  const videoStudioOnly = isVideoStudioOnlyMode();
  const [prompt, setPrompt] = useState('');
  const [attachments, setAttachments] = useState<PendingAgentAttachment[]>([]);
  const [dragActive, setDragActive] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [submitPhase, setSubmitPhase] = useState<'idle' | 'creating' | 'uploading'>('idle');
  const inputId = useId();
  const textareaRef = useRef<HTMLTextAreaElement>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);
  const attachmentsRef = useRef<PendingAgentAttachment[]>([]);
  attachmentsRef.current = attachments;

  const agentStatus = useAgentPanelStore((s) => s.status);
  const agentStatusError = useAgentPanelStore((s) => s.statusError);
  const agentProvider = useAgentPanelStore((s) => s.provider);
  const modelByProvider = useAgentPanelStore((s) => s.modelByProvider);
  const loadAgentStatus = useAgentPanelStore((s) => s.loadStatus);
  const setAgentProvider = useAgentPanelStore((s) => s.setProvider);
  const setAgentModel = useAgentPanelStore((s) => s.setModel);

  useEffect(() => {
    if (guestMode || agentStatus !== null || agentStatusError !== null) return;
    void loadAgentStatus().catch(() => {});
  }, [guestMode, agentStatus, agentStatusError, loadAgentStatus]);

  useEffect(() => {
    return () => revokeAttachmentPreviews(attachmentsRef.current);
  }, []);

  const providerList = useMemo(
    () => (agentStatus?.enabled ? agentStatus.providers : []),
    [agentStatus],
  );
  const installedProviders = useMemo(
    () => providerList.filter((item) => item.installed),
    [providerList],
  );
  const activeProvider = useMemo(
    () =>
      installedProviders.find((item) => item.id === agentProvider) ??
      installedProviders[0] ??
      providerList[0] ??
      null,
    [installedProviders, providerList, agentProvider],
  );

  const activeModelBadge = useMemo(() => {
    if (!activeProvider) return '';
    const selectedId = modelByProvider[activeProvider.id]?.trim();
    if (!selectedId) return '';
    return activeProvider.models.find((m) => m.id === selectedId)?.label ?? selectedId;
  }, [activeProvider, modelByProvider]);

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
        toast.showToast(t('Up to {count} attachments per prompt.', { count: MAX_AGENT_ATTACHMENTS }), 'info', 'feedback');
      }
    },
    [t, toast],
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

  const handleDragOver = (event: DragEvent<HTMLFormElement>) => {
    if (!event.dataTransfer?.types?.includes('Files')) return;
    event.preventDefault();
    if (!dragActive) setDragActive(true);
  };

  const handleDragLeave = (event: DragEvent<HTMLFormElement>) => {
    if (!event.currentTarget.contains(event.relatedTarget as Node | null)) {
      setDragActive(false);
    }
  };

  const handleDrop = (event: DragEvent<HTMLFormElement>) => {
    event.preventDefault();
    setDragActive(false);
    const dropped = Array.from(event.dataTransfer?.files ?? []);
    if (dropped.length > 0) {
      addFiles(dropped);
    }
  };

  const trimmed = prompt.trim();
  const hasContent = trimmed.length > 0 || attachments.length > 0;
  const createDisabled = submitting || (!guestMode && (switchingDisabled || workspace.busy));
  const canSubmit = hasContent && !createDisabled;

  const handleSelectSuggestion = (suggestion: PromptSuggestion) => {
    const localized = t(suggestion.prompt);
    setPrompt(localized);
    reportCreativeClick('creative_studio', 'studio_bar', 'try_prompt', {
      studio: 'motion',
      template: suggestion.id,
    });
    requestAnimationFrame(() => {
      const el = textareaRef.current;
      if (!el) return;
      el.focus();
      el.setSelectionRange(localized.length, localized.length);
    });
  };

  const handleSubmit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (!canSubmit) return;
    const fallbackPrompt = t('Create a motion video using the attached files.');
    const initialInstruction = trimmed || fallbackPrompt;
    if (guestMode && startGuestSignIn) {
      startGuestSignIn({ action: 'create_project', instruction: initialInstruction });
      return;
    }

    const currentAttachments = [...attachments];
    setSubmitting(true);
    setSubmitPhase('creating');
    reportCreativeClick('creative_studio', 'studio_bar', 'new_creation', { studio: 'motion' });
    try {
      const created = await workspace.create(undefined, undefined, {
        title: deriveProjectTitle(trimmed, currentAttachments),
        onCreated: async (createdProjectId) => {
          let uploadedPaths: string[] = [];
          if (currentAttachments.length > 0) {
            setSubmitPhase('uploading');
            const result = await uploadAttachmentsToProject(
              createdProjectId,
              currentAttachments.map((item) => item.file),
            );
            uploadedPaths = result.uploadedPaths;
            if (result.failedCount > 0) {
              toast.showToast(t('Some attachments could not be uploaded.'), 'error', 'feedback');
            }
          }
          const finalPrompt = composePromptWithAttachments(trimmed, uploadedPaths, fallbackPrompt);
          useAgentPanelStore.getState().queuePendingPrompt({
            projectId: createdProjectId,
            prompt: finalPrompt,
            mode: 'auto',
            ...(uploadedPaths.length > 0 ? { attachmentPaths: uploadedPaths } : {}),
          });
          useAgentPanelStore.getState().setColumnOpen(true);
        },
      });
      if (created) {
        setPrompt('');
        clearAttachments();
      }
    } finally {
      setSubmitting(false);
      setSubmitPhase('idle');
    }
  };

  const handleKeyDown = (event: KeyboardEvent<HTMLTextAreaElement>) => {
    if (event.key === 'Enter' && !event.shiftKey) {
      event.preventDefault();
      // Guard IME composition across Chromium/Firefox (isComposing) and Safari (keyCode 229).
      if (event.nativeEvent.isComposing || event.keyCode === 229) {
        return;
      }
      if (canSubmit) {
        event.currentTarget.form?.requestSubmit();
      }
    }
  };

  const submitLabel =
    submitPhase === 'uploading'
      ? t('Uploading attachments…')
      : submitting
        ? t('Preparing project…')
        : t('Create video');

  return (
    <header className="om-motion-prompt-hero" data-testid="motion-prompt-hero">
      <div className="om-motion-prompt-heading">
        <h1 className="om-motion-prompt-title">
          <span>{t('Make videos with your AI agent.')}</span>
          <span className="om-motion-prompt-accent">{t('Describe an idea, refine on the timeline.')}</span>
        </h1>
      </div>

      <form
        className="om-motion-composer-card"
        data-drag-active={dragActive || undefined}
        onDragOver={handleDragOver}
        onDragLeave={handleDragLeave}
        onDrop={handleDrop}
        onSubmit={(event) => void handleSubmit(event)}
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
          <div className="om-motion-attachment-list" role="list" aria-label={t('Add attachment')}>
            {attachments.map((item) => (
              <div key={item.id} className="om-motion-attachment-item" role="listitem">
                {item.previewUrl ? (
                  <img
                    className="om-motion-attachment-thumb"
                    src={item.previewUrl}
                    alt={item.file.name}
                    draggable={false}
                  />
                ) : (
                  <span className="om-motion-attachment-icon" aria-hidden="true">
                    <RemixIcon name={agentAttachmentIcon(item.kind)} size={14} />
                  </span>
                )}
                <span className="om-motion-attachment-meta">
                  <span className="om-motion-attachment-name" title={item.file.name}>
                    {item.file.name}
                  </span>
                  <span className="om-motion-attachment-size">{formatAttachmentSize(item.file.size)}</span>
                </span>
                <IconButton
                  type="button"
                  variant="plain"
                  className="om-motion-attachment-remove"
                  disabled={submitting}
                  aria-label={t('Remove attachment')}
                  title={t('Remove attachment')}
                  icon={<RemixIcon name="close-line" size={12} />}
                  onClick={() => removeAttachment(item.id)}
                />
              </div>
            ))}
          </div>
        )}

        <label htmlFor={inputId} className="sr-only">
          {t('Describe the video you want to create')}
        </label>
        <textarea
          ref={textareaRef}
          id={inputId}
          className="om-motion-composer-textarea"
          value={prompt}
          maxLength={8000}
          rows={3}
          disabled={submitting}
          placeholder={dragActive ? t('Drop files to attach') : t('Describe the video you want to create…')}
          onChange={(event) => setPrompt(event.target.value)}
          onPaste={handlePaste}
          onKeyDown={handleKeyDown}
        />

        <div className="om-motion-composer-footer">
          <div className="om-motion-composer-tools">
            <Button
              type="button"
              variant="plain"
              className="om-motion-composer-pill"
              disabled={submitting || attachments.length >= MAX_AGENT_ATTACHMENTS}
              onClick={() => fileInputRef.current?.click()}
            >
              <RemixIcon name="add-line" size={14} />
              <span>{t('Add attachment')}</span>
            </Button>

            {activeProvider && providerList.length > 0 && (
              <Menu
                aria-label={t('Local Agent')}
                className="om-selection-panel om-menu-panel om-motion-agent-menu"
                align="start"
                side="bottom"
                trigger={
                  <Button
                    type="button"
                    variant="plain"
                    className="om-motion-composer-pill om-motion-agent-trigger"
                    disabled={submitting}
                    aria-label={t('Select local Agent and model')}
                  >
                    <span
                      className="om-motion-agent-dot"
                      data-ready={activeProvider.installed}
                      aria-hidden="true"
                    />
                    <span>{activeProvider.label}</span>
                    {activeModelBadge && (
                      <span className="om-motion-agent-model-tag">{activeModelBadge}</span>
                    )}
                    <RemixIcon name="arrow-down-s-line" size={14} />
                  </Button>
                }
              >
                {providerList.map((item) => {
                  if (!item.installed) {
                    return (
                      <MenuItem key={item.id} disabled>
                        <span className="om-menu-label">
                          <span className="om-motion-agent-dot" data-ready={false} aria-hidden="true" />
                          <span>{item.label}</span>
                        </span>
                        <span className="om-menu-detail">{t('Not installed')}</span>
                      </MenuItem>
                    );
                  }
                  const isCurrentAgent = item.id === activeProvider.id;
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
                      className="om-selection-panel om-menu-panel om-motion-model-submenu"
                      label={
                        <span className="om-menu-label">
                          <span className="om-motion-agent-dot" data-ready={true} aria-hidden="true" />
                          <span>{item.label}</span>
                        </span>
                      }
                      detail={detailLabel}
                    >
                      <MenuRadioGroup
                        value={isCurrentAgent ? selectedModel : ''}
                        onValueChange={(nextValue) => {
                          setAgentProvider(item.id);
                          setAgentModel(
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

            {!videoStudioOnly && (
              <Button
                type="button"
                variant="plain"
                className="om-motion-composer-pill"
                disabled={editorDisabled}
                onClick={() => {
                  reportCreativeClick('creative_studio', 'studio_bar', 'open_editor', { studio: 'motion' });
                  onOpenEditor();
                }}
              >
                <span>{t('Open Motion Editor')}</span>
                <RemixIcon name="arrow-right-line" size={14} />
              </Button>
            )}

            {onStartScenario && (
              <Button
                type="button"
                variant="plain"
                className="om-motion-composer-pill"
                onClick={() => {
                  reportCreativeClick('creative_studio', 'studio_bar', 'select_scene', {
                    studio: 'motion',
                    navTarget: 'workflows',
                  });
                  onStartScenario();
                }}
              >
                <span>{t('Start workflow')}</span>
                <RemixIcon name="arrow-right-line" size={14} />
              </Button>
            )}
          </div>

          <IconButton
            type="submit"
            variant="plain"
            className="om-motion-prompt-submit"
            disabled={!canSubmit}
            aria-busy={submitting || undefined}
            aria-label={submitLabel}
            title={submitLabel}
            icon={<RemixIcon name={submitting ? 'loader-4-line' : 'arrow-up-line'} size={18} />}
          />
        </div>
      </form>

      <div className="om-motion-prompt-chips" role="group" aria-label={t('Example prompts')}>
        {PROMPT_SUGGESTIONS.map((item) => (
          <Button
            key={item.id}
            type="button"
            variant="plain"
            className="om-motion-prompt-chip"
            disabled={submitting}
            onClick={() => handleSelectSuggestion(item)}
          >
            {t(item.label)}
          </Button>
        ))}
      </div>

      <StudioToastViewport {...toast} />
    </header>
  );
}
