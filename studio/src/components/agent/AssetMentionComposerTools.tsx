import { Button } from 'open-design-ui/button';
import { IconButton } from 'open-design-ui/icon-button';
import {
  useCallback,
  useEffect,
  useRef,
  useState,
  type CSSProperties,
  type KeyboardEvent,
  type RefObject,
} from 'react';
import { createPortal } from 'react-dom';
import {
  assetMediaUrl,
  assetVersion,
  type LibraryAsset,
} from '../../../../shared/asset-library';
import { useI18n } from '../../i18n/I18n';
import { RemixIcon } from '../../icons/RemixIcons';
import { assetRequest } from '../../motion/assetClient';
import { AssetHoverVideo } from '../../motion/AssetHoverVideo';
import { VideoFrameThumbnail } from '../ui/VideoFrameThumbnail';
import {
  agentAttachmentIcon,
  classifyLibraryModality,
  formatAttachmentSize,
  libraryAttachmentKey,
  renameLibraryAsset,
  type ActiveAssetMention,
  type PendingAgentAttachment,
  type PendingLibraryAttachment,
} from './agentAttachments';
import './AssetMentionComposerTools.css';

export interface CaretAnchorRect {
  readonly left: number;
  readonly top: number;
  readonly bottom: number;
}

const POPOVER_WIDTH = 356;
const PREVIEW_WIDTH = 268;
const PREVIEW_GAP = 8;
const VIEWPORT_MARGIN = 8;
const ESTIMATED_POPOVER_HEIGHT = 280;

export interface AssetMentionState {
  readonly mention: ActiveAssetMention | null;
  readonly anchorElRef: RefObject<HTMLElement | null>;
  readonly anchorRect: CaretAnchorRect | null;
  readonly assets: readonly LibraryAsset[];
  readonly loading: boolean;
  readonly activeIndex: number;
  readonly setActiveIndex: (index: number) => void;
  readonly setMentionContext: (mention: ActiveAssetMention | null, anchorRect: CaretAnchorRect | null) => void;
  readonly dismiss: () => void;
  readonly selectAsset: (asset: LibraryAsset) => void;
  readonly applyRenamedAsset: (assetId: string, nextName: string) => void;
  readonly handleKeyDown: (event: KeyboardEvent<HTMLElement>) => boolean;
}

export function useAssetMentionState({
  anchorElRef,
  disabled,
  onSelectAsset,
  onAssetRenamed,
}: {
  anchorElRef: RefObject<HTMLElement | null>;
  disabled: boolean;
  onSelectAsset: (asset: LibraryAsset, mention: ActiveAssetMention) => void;
  onAssetRenamed?: (assetId: string, nextName: string) => void;
}): AssetMentionState {
  const [mention, setMention] = useState<ActiveAssetMention | null>(null);
  const [dismissedKey, setDismissedKey] = useState<string | null>(null);
  const [anchorRect, setAnchorRect] = useState<CaretAnchorRect | null>(null);
  const [assets, setAssets] = useState<LibraryAsset[]>([]);
  const [loading, setLoading] = useState(false);
  const [activeIndex, setActiveIndex] = useState(0);
  const requestIdRef = useRef(0);

  const setMentionContext = useCallback(
    (detected: ActiveAssetMention | null, rect: CaretAnchorRect | null) => {
      if (disabled || !detected) {
        setMention(null);
        setAnchorRect(null);
        if (!detected) setDismissedKey(null);
        return;
      }
      const key = `${detected.start}:${detected.query}`;
      if (dismissedKey && dismissedKey === key) {
        setMention(null);
        setAnchorRect(null);
        return;
      }
      if (dismissedKey && dismissedKey !== key) {
        setDismissedKey(null);
      }
      setMention((prev) =>
        prev && prev.start === detected.start && prev.end === detected.end && prev.query === detected.query
          ? prev
          : detected,
      );
      setAnchorRect(rect);
    },
    [disabled, dismissedKey],
  );

  useEffect(() => {
    if (disabled) {
      setMention(null);
      setAnchorRect(null);
    }
  }, [disabled]);

  useEffect(() => {
    if (!mention) return;
    const seq = ++requestIdRef.current;
    const query = mention.query.trim();
    let cancelled = false;
    setLoading(true);
    const delay = query.length > 0 ? 100 : 0;
    const timer = window.setTimeout(() => {
      void assetRequest<{ assets?: LibraryAsset[] }>({
        action: 'list',
        ...(query ? { query } : {}),
        limit: 8,
        offset: 0,
        sort: 'newest',
        trash: false,
      })
        .then((res) => {
          if (cancelled || requestIdRef.current !== seq) return;
          const next = Array.isArray(res?.assets) ? res.assets : [];
          setAssets(next);
          setActiveIndex(0);
        })
        .catch(() => {
          if (cancelled || requestIdRef.current !== seq) return;
          setAssets([]);
        })
        .finally(() => {
          if (!cancelled && requestIdRef.current === seq) {
            setLoading(false);
          }
        });
    }, delay);
    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
  }, [mention?.query, mention !== null]);

  const dismiss = useCallback(() => {
    setDismissedKey(mention ? `${mention.start}:${mention.query}` : null);
    setMention(null);
    setAnchorRect(null);
  }, [mention]);

  const selectAsset = useCallback(
    (asset: LibraryAsset) => {
      if (!mention) return;
      const current = mention;
      setMention(null);
      setAnchorRect(null);
      setDismissedKey(null);
      onSelectAsset(asset, current);
    },
    [mention, onSelectAsset],
  );

  const applyRenamedAsset = useCallback(
    (assetId: string, nextName: string) => {
      setAssets((prev) =>
        prev.map((item) => (item.id === assetId ? { ...item, name: nextName } : item)),
      );
      onAssetRenamed?.(assetId, nextName);
    },
    [onAssetRenamed],
  );

  const handleKeyDown = useCallback(
    (event: KeyboardEvent<HTMLElement>): boolean => {
      if (!mention) return false;
      if (event.nativeEvent.isComposing || event.keyCode === 229) return false;

      if (event.key === 'Escape') {
        event.preventDefault();
        event.stopPropagation();
        dismiss();
        return true;
      }

      if (event.key === 'ArrowDown') {
        if (assets.length > 0) {
          event.preventDefault();
          setActiveIndex((prev) => (prev + 1) % assets.length);
          return true;
        }
        return false;
      }

      if (event.key === 'ArrowUp') {
        if (assets.length > 0) {
          event.preventDefault();
          setActiveIndex((prev) => (prev - 1 + assets.length) % assets.length);
          return true;
        }
        return false;
      }

      if ((event.key === 'Enter' && !event.shiftKey) || event.key === 'Tab') {
        const picked = assets[activeIndex] ?? assets[0];
        if (picked) {
          event.preventDefault();
          event.stopPropagation();
          selectAsset(picked);
          return true;
        }
      }

      return false;
    },
    [mention, assets, activeIndex, dismiss, selectAsset],
  );

  return {
    mention,
    anchorElRef,
    anchorRect,
    assets,
    loading,
    activeIndex,
    setActiveIndex,
    setMentionContext,
    dismiss,
    selectAsset,
    applyRenamedAsset,
    handleKeyDown,
  };
}

function modalityLabel(modality: LibraryAsset['modality'] | PendingLibraryAttachment['kind'], isZh: boolean): string {
  if (modality === 'image') return isZh ? '图片' : 'Image';
  if (modality === 'video') return isZh ? '视频' : 'Video';
  if (modality === 'audio') return isZh ? '音频' : 'Audio';
  return isZh ? '文件' : 'File';
}

function formatDurationSeconds(duration: number | undefined): string | null {
  if (typeof duration !== 'number' || !Number.isFinite(duration) || duration <= 0) return null;
  if (duration < 60) return `${duration.toFixed(1)}s`;
  const mins = Math.floor(duration / 60);
  const secs = Math.round(duration % 60);
  return `${mins}:${String(secs).padStart(2, '0')}`;
}

export function MentionPreviewCard({
  assetId,
  versionId,
  name,
  kind,
  width,
  height,
  duration,
  bytes,
  isZh,
  onRename,
  onRemove,
  onEditingChange,
}: {
  assetId: string;
  versionId: string;
  name: string;
  kind: PendingLibraryAttachment['kind'];
  width?: number;
  height?: number;
  duration?: number;
  bytes?: number | null;
  isZh: boolean;
  onRename?: (nextName: string) => Promise<void> | void;
  onRemove?: () => void;
  onEditingChange?: (editing: boolean) => void;
}) {
  const { t } = useI18n();
  const [editing, setEditing] = useState(false);
  const [draftName, setDraftName] = useState(name);
  const [saving, setSaving] = useState(false);
  const mediaUrl = assetMediaUrl(assetId, versionId);

  useEffect(() => {
    setDraftName(name);
    setEditing(false);
    onEditingChange?.(false);
  }, [assetId, versionId, name]);

  const startEdit = () => {
    setDraftName(name);
    setEditing(true);
    onEditingChange?.(true);
  };

  const cancelEdit = () => {
    setEditing(false);
    setDraftName(name);
    onEditingChange?.(false);
  };

  const commitEdit = async () => {
    const trimmed = draftName.trim();
    if (!trimmed || trimmed === name || !onRename) {
      cancelEdit();
      return;
    }
    setSaving(true);
    try {
      await onRename(trimmed);
      setEditing(false);
      onEditingChange?.(false);
    } finally {
      setSaving(false);
    }
  };

  const details = [
    modalityLabel(kind, isZh),
    width && height ? `${width}×${height}` : null,
    formatDurationSeconds(duration),
    typeof bytes === 'number' ? formatAttachmentSize(bytes) : null,
  ]
    .filter(Boolean)
    .join(' · ');

  return (
    <div
      className="om-mention-preview-card"
      data-testid="asset-mention-preview"
      data-kind={kind}
    >
      <div className="om-mention-preview-media">
        {kind === 'image' ? (
          <img src={mediaUrl} alt={name} draggable={false} />
        ) : kind === 'video' ? (
          <>
            <VideoFrameThumbnail src={mediaUrl} />
            <AssetHoverVideo src={mediaUrl} className="om-mention-preview-video" />
          </>
        ) : (
          <div className="om-mention-preview-audio">
            <RemixIcon name="music-2-line" size={32} aria-hidden />
            <audio
              controls
              preload="metadata"
              src={mediaUrl}
              onMouseDown={(event) => event.stopPropagation()}
            />
          </div>
        )}
      </div>
      <div className="om-mention-preview-meta">
        {editing ? (
          <div className="om-mention-rename-row">
            <input
              type="text"
              className="om-mention-rename-input"
              aria-label={t('Rename')}
              value={draftName}
              maxLength={200}
              autoFocus
              disabled={saving}
              onMouseDown={(event) => event.stopPropagation()}
              onChange={(event) => setDraftName(event.target.value)}
              onKeyDown={(event) => {
                event.stopPropagation();
                if (event.nativeEvent.isComposing || event.keyCode === 229) return;
                if (event.key === 'Enter') {
                  event.preventDefault();
                  void commitEdit();
                } else if (event.key === 'Escape') {
                  event.preventDefault();
                  cancelEdit();
                }
              }}
            />
            <IconButton
              type="button"
              size="sm"
              variant="ghost"
              disabled={saving || !draftName.trim()}
              aria-label={t('Save')}
              icon={<RemixIcon name="check-line" size={13} />}
              onClick={() => void commitEdit()}
            />
            <IconButton
              type="button"
              size="sm"
              variant="plain"
              disabled={saving}
              aria-label={t('Cancel')}
              icon={<RemixIcon name="close-line" size={13} />}
              onClick={cancelEdit}
            />
          </div>
        ) : (
          <div className="om-mention-preview-head">
            <div className="om-mention-preview-name" title={name}>
              {name}
            </div>
            {(onRename || onRemove) && (
              <div className="om-mention-preview-actions">
                {onRename && (
                  <IconButton
                    type="button"
                    size="sm"
                    variant="plain"
                    aria-label={isZh ? '重命名素材' : t('Rename')}
                    title={isZh ? '重命名素材' : t('Rename')}
                    icon={<RemixIcon name="edit-line" size={13} />}
                    onClick={startEdit}
                  />
                )}
                {onRemove && (
                  <IconButton
                    type="button"
                    size="sm"
                    variant="plain"
                    aria-label={t('Remove attachment')}
                    title={t('Remove attachment')}
                    icon={<RemixIcon name="delete-bin-line" size={13} />}
                    onClick={onRemove}
                  />
                )}
              </div>
            )}
          </div>
        )}
        {details && <div className="om-mention-preview-details">{details}</div>}
      </div>
    </div>
  );
}

export function AssetMentionPopover({
  state,
  placement,
  attachedVersionKeys,
  onBrowseAll,
}: {
  state: AssetMentionState;
  placement: 'above' | 'below';
  attachedVersionKeys: ReadonlySet<string>;
  onBrowseAll: () => void;
}) {
  const { t, locale } = useI18n();
  const isZh = locale.toLowerCase().startsWith('zh');
  const layerRef = useRef<HTMLDivElement | null>(null);
  const [hoveredAssetId, setHoveredAssetId] = useState<string | null>(null);
  const [renamingAssetId, setRenamingAssetId] = useState<string | null>(null);
  const [renameDraft, setRenameDraft] = useState('');
  const [renamingBusy, setRenamingBusy] = useState(false);

  useEffect(() => {
    if (!state.mention) {
      setHoveredAssetId(null);
      setRenamingAssetId(null);
      return;
    }
    const onPointerDown = (event: MouseEvent) => {
      const target = event.target as Node | null;
      if (!target) return;
      if (layerRef.current?.contains(target)) return;
      if (state.anchorElRef.current?.contains(target)) return;
      state.dismiss();
    };
    document.addEventListener('mousedown', onPointerDown);
    return () => document.removeEventListener('mousedown', onPointerDown);
  }, [state.mention, state.dismiss, state.anchorElRef]);

  if (!state.mention) return null;

  const commitRowRename = async (asset: LibraryAsset, nextNameRaw: string) => {
    const trimmed = nextNameRaw.trim();
    if (!trimmed || trimmed === asset.name) {
      setRenamingAssetId(null);
      return;
    }
    setRenamingBusy(true);
    try {
      const updated = await renameLibraryAsset(asset.id, trimmed);
      state.applyRenamedAsset(asset.id, updated?.name || trimmed);
      setRenamingAssetId(null);
    } finally {
      setRenamingBusy(false);
    }
  };

  const hoveredAsset = hoveredAssetId
    ? (state.assets.find((item) => item.id === hoveredAssetId) ?? null)
    : null;
  const hoveredVersion = hoveredAsset ? assetVersion(hoveredAsset, hoveredAsset.currentVersionId) : undefined;

  const viewportWidth = typeof window !== 'undefined' ? window.innerWidth : 1280;
  const viewportHeight = typeof window !== 'undefined' ? window.innerHeight : 800;
  const anchor = state.anchorRect;

  let popoverLeft = anchor ? anchor.left : VIEWPORT_MARGIN;
  popoverLeft = Math.max(
    VIEWPORT_MARGIN,
    Math.min(popoverLeft, viewportWidth - POPOVER_WIDTH - VIEWPORT_MARGIN),
  );

  const spaceBelow = anchor ? viewportHeight - anchor.bottom - VIEWPORT_MARGIN : ESTIMATED_POPOVER_HEIGHT;
  const spaceAbove = anchor ? anchor.top - VIEWPORT_MARGIN : ESTIMATED_POPOVER_HEIGHT;
  const preferAbove =
    placement === 'above'
      ? spaceAbove >= 160 || spaceAbove > spaceBelow
      : spaceBelow < 220 && spaceAbove > spaceBelow;

  const previewFitsRight =
    popoverLeft + POPOVER_WIDTH + PREVIEW_GAP + PREVIEW_WIDTH <= viewportWidth - VIEWPORT_MARGIN;
  const previewSide: 'right' | 'left' = previewFitsRight ? 'right' : 'left';

  const layerLeft =
    hoveredAsset && previewSide === 'left'
      ? Math.max(VIEWPORT_MARGIN, popoverLeft - PREVIEW_WIDTH - PREVIEW_GAP)
      : popoverLeft;

  const layerStyle: CSSProperties = anchor
    ? preferAbove
      ? {
          left: layerLeft,
          bottom: Math.max(VIEWPORT_MARGIN, viewportHeight - anchor.top + 6),
        }
      : {
          left: layerLeft,
          top: Math.min(viewportHeight - VIEWPORT_MARGIN - 120, anchor.bottom + 6),
        }
    : {
        left: VIEWPORT_MARGIN,
        top: VIEWPORT_MARGIN,
      };

  const content = (
    <div
      ref={layerRef}
      className="om-mention-layer"
      data-preview-side={previewSide}
      style={layerStyle}
      onMouseLeave={() => {
        if (!renamingAssetId) setHoveredAssetId(null);
      }}
    >
      <div
        className="om-mention-popover"
        data-testid="asset-mention-popover"
        role="listbox"
        aria-label={t('Asset library')}
        onMouseDown={(event) => {
          const target = event.target as HTMLElement | null;
          if (target?.tagName !== 'INPUT') event.preventDefault();
        }}
      >
        <div className="om-mention-header">
          <span className="om-mention-title">
            <RemixIcon name="folder-open-line" size={13} aria-hidden />
            <span>{isZh ? '素材库' : t('Asset library')}</span>
            {state.mention.query && (
              <span className="om-mention-query">@{state.mention.query}</span>
            )}
          </span>
          <Button
            type="button"
            variant="plain"
            className="om-mention-browse-btn"
            onClick={() => {
              state.dismiss();
              onBrowseAll();
            }}
          >
            <span>{isZh ? '浏览全部' : t('Browse all')}</span>
            <RemixIcon name="arrow-right-s-line" size={13} />
          </Button>
        </div>

        <div className="om-mention-list">
          {state.loading && state.assets.length === 0 ? (
            <div className="om-mention-empty">{isZh ? '正在加载素材…' : t('Loading…')}</div>
          ) : state.assets.length === 0 ? (
            <div className="om-mention-empty">
              {state.mention.query
                ? (isZh ? '没有匹配的素材' : t('No matching assets'))
                : (isZh ? '素材库暂无可用素材' : t('No assets in your library yet.'))}
            </div>
          ) : (
            state.assets.map((asset, index) => {
              const version = assetVersion(asset, asset.currentVersionId);
              const kind = classifyLibraryModality(asset.modality);
              const attached = attachedVersionKeys.has(libraryAttachmentKey(asset.id, asset.currentVersionId));
              const mediaUrl = assetMediaUrl(asset.id, asset.currentVersionId);
              const isRenaming = renamingAssetId === asset.id;
              const subtitle = [
                modalityLabel(asset.modality, isZh),
                formatDurationSeconds(version?.duration),
                typeof version?.bytes === 'number' ? formatAttachmentSize(version.bytes) : null,
              ]
                .filter(Boolean)
                .join(' · ');

              if (isRenaming) {
                return (
                  <div key={asset.id} className="om-mention-rename-row">
                    <input
                      type="text"
                      className="om-mention-rename-input"
                      aria-label={isZh ? '重命名素材' : t('Rename')}
                      value={renameDraft}
                      maxLength={200}
                      autoFocus
                      disabled={renamingBusy}
                      onChange={(event) => setRenameDraft(event.target.value)}
                      onKeyDown={(event) => {
                        event.stopPropagation();
                        if (event.nativeEvent.isComposing || event.keyCode === 229) return;
                        if (event.key === 'Enter') {
                          event.preventDefault();
                          void commitRowRename(asset, renameDraft);
                        } else if (event.key === 'Escape') {
                          event.preventDefault();
                          setRenamingAssetId(null);
                        }
                      }}
                    />
                    <IconButton
                      type="button"
                      size="sm"
                      variant="ghost"
                      disabled={renamingBusy || !renameDraft.trim()}
                      aria-label={t('Save')}
                      icon={<RemixIcon name="check-line" size={13} />}
                      onClick={() => void commitRowRename(asset, renameDraft)}
                    />
                    <IconButton
                      type="button"
                      size="sm"
                      variant="plain"
                      disabled={renamingBusy}
                      aria-label={t('Cancel')}
                      icon={<RemixIcon name="close-line" size={13} />}
                      onClick={() => setRenamingAssetId(null)}
                    />
                  </div>
                );
              }

              return (
                <div
                  key={asset.id}
                  className="om-mention-row"
                  data-active={index === state.activeIndex || undefined}
                  onMouseEnter={() => {
                    state.setActiveIndex(index);
                    setHoveredAssetId(asset.id);
                  }}
                >
                  <Button
                    type="button"
                    variant="plain"
                    role="option"
                    aria-selected={index === state.activeIndex}
                    className="om-mention-option"
                    onClick={() => state.selectAsset(asset)}
                  >
                    <span className="om-mention-cover" data-kind={kind}>
                      {kind === 'image' ? (
                        <img src={mediaUrl} alt={asset.name} draggable={false} />
                      ) : kind === 'video' ? (
                        <>
                          <VideoFrameThumbnail src={mediaUrl} />
                          <span className="om-mention-cover-play" aria-hidden="true">
                            <RemixIcon name="play-fill" size={9} />
                          </span>
                        </>
                      ) : (
                        <RemixIcon name={agentAttachmentIcon(kind)} size={16} aria-hidden />
                      )}
                    </span>
                    <span className="om-mention-option-meta">
                      <span className="om-mention-option-name" title={asset.name}>
                        {asset.name}
                      </span>
                      <span className="om-mention-option-sub">{subtitle}</span>
                    </span>
                    {attached && (
                      <span className="om-mention-attached-tag">
                        {t('Already attached')}
                      </span>
                    )}
                  </Button>
                  <IconButton
                    type="button"
                    size="sm"
                    variant="plain"
                    className="om-mention-rename-btn"
                    aria-label={isZh ? '重命名素材' : t('Rename')}
                    title={isZh ? '重命名素材' : t('Rename')}
                    icon={<RemixIcon name="edit-line" size={13} />}
                    onClick={(event) => {
                      event.stopPropagation();
                      setRenamingAssetId(asset.id);
                      setRenameDraft(asset.name);
                    }}
                  />
                </div>
              );
            })
          )}
        </div>

        <div className="om-mention-footer">
          {isZh ? '悬停预览 · 点铅笔改名 · Enter 插入 · Esc 关闭' : 'Hover preview · Edit to rename · Enter Insert · Esc Close'}
        </div>
      </div>

      {hoveredAsset && (
        <MentionPreviewCard
          assetId={hoveredAsset.id}
          versionId={hoveredAsset.currentVersionId}
          name={hoveredAsset.name}
          kind={classifyLibraryModality(hoveredAsset.modality)}
          width={hoveredVersion?.width}
          height={hoveredVersion?.height}
          duration={hoveredVersion?.duration}
          bytes={hoveredVersion?.bytes}
          isZh={isZh}
          onRename={(nextName) => commitRowRename(hoveredAsset, nextName)}
        />
      )}
    </div>
  );

  if (typeof document === 'undefined') return content;
  return createPortal(content, document.body);
}

export function AgentAttachmentPills({
  attachments,
  disabled,
  listClassName,
  itemClassName,
  nameClassName,
  onRemove,
}: {
  attachments: readonly PendingAgentAttachment[];
  disabled?: boolean;
  listClassName?: string;
  itemClassName?: string;
  nameClassName?: string;
  onRemove: (id: string) => void;
}) {
  const { t } = useI18n();
  if (attachments.length === 0) return null;

  return (
    <div
      className={`om-attachment-capsule-list${listClassName ? ` ${listClassName}` : ''}`}
      role="list"
      aria-label={t('Add attachment')}
    >
      {attachments.map((item) => {
        const libraryVideoUrl =
          item.source === 'library' && item.kind === 'video'
            ? assetMediaUrl(item.assetId, item.versionId)
            : null;
        return (
          <div
            key={item.id}
            className={`om-attachment-capsule${itemClassName ? ` ${itemClassName}` : ''}`}
            data-source={item.source}
            data-kind={item.kind}
            role="listitem"
          >
            {item.previewUrl ? (
              <img
                className="om-attachment-capsule-thumb"
                src={item.previewUrl}
                alt={item.name}
                draggable={false}
              />
            ) : libraryVideoUrl ? (
              <span className="om-attachment-capsule-thumb" aria-hidden="true">
                <VideoFrameThumbnail src={libraryVideoUrl} />
              </span>
            ) : (
              <span className="om-attachment-capsule-icon" aria-hidden="true">
                <RemixIcon name={agentAttachmentIcon(item.kind)} size={13} />
              </span>
            )}
            <span className="om-attachment-capsule-body">
              {item.source === 'library' && (
                <span className="om-attachment-capsule-at" aria-hidden="true">@</span>
              )}
              <span
                className={`om-attachment-capsule-name${nameClassName ? ` ${nameClassName}` : ''}`}
                title={item.name}
              >
                {item.name}
              </span>
              {item.source === 'local' && item.size !== null && (
                <span className="om-attachment-capsule-size">{formatAttachmentSize(item.size)}</span>
              )}
            </span>
            <IconButton
              type="button"
              variant="plain"
              className="om-attachment-capsule-remove"
              disabled={disabled}
              aria-label={t('Remove attachment')}
              title={t('Remove attachment')}
              icon={<RemixIcon name="close-line" size={12} />}
              onClick={() => onRemove(item.id)}
            />
          </div>
        );
      })}
    </div>
  );
}
