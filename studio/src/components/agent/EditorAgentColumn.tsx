import { IconButton } from 'open-design-ui/icon-button';
import {
  Suspense,
  useCallback,
  useRef,
  useState,
  type KeyboardEvent as ReactKeyboardEvent,
  type PointerEvent as ReactPointerEvent,
} from 'react';
import { useDomEditContext } from '../../contexts/DomEditContext';
import { useFileManagerContext } from '../../contexts/FileManagerContext';
import { useStudioShellContext } from '../../contexts/StudioContext';
import { useI18n } from '../../i18n/I18n';
import { MotionIcon } from '../../motion/icons';
import { Sparkle } from '../../icons/RemixIcons';
import { lazyWithChunkReload } from '../../utils/chunkReload';
import { Tooltip } from '../ui';
import {
  AGENT_COLUMN_DEFAULT_WIDTH,
  AGENT_COLUMN_MAX_WIDTH,
  AGENT_COLUMN_MIN_WIDTH,
  clampAgentColumnWidth,
  useAgentPanelStore,
} from './agentPanelStore';
import './AgentSidebarPanel.css';

const AgentSidebarPanel = lazyWithChunkReload(() =>
  import('./AgentSidebarPanel').then((m) => ({ default: m.AgentSidebarPanel })),
);

export interface EditorAgentColumnProps {
  readonly onReloadPreview: () => void;
}

/**
 * Dedicated full-height Agent column positioned between the Projects sidebar
 * and the main Editor workspace (3-column layout: Projects | Agent | Workspace).
 */
export function EditorAgentColumn({ onReloadPreview }: EditorAgentColumnProps) {
  const { t } = useI18n();
  const columnOpen = useAgentPanelStore((s) => s.columnOpen);
  const columnWidth = useAgentPanelStore((s) => s.columnWidth);
  const setColumnOpen = useAgentPanelStore((s) => s.setColumnOpen);
  const setColumnWidth = useAgentPanelStore((s) => s.setColumnWidth);

  const { projectId, activeCompPath, showToast } = useStudioShellContext();
  const { domEditSelection, domEditGroupSelections } = useDomEditContext();
  const { refreshFileTree } = useFileManagerContext();

  const [dragging, setDragging] = useState(false);
  const dragStateRef = useRef<{ startX: number; startWidth: number } | null>(null);

  const handleRefreshProject = useCallback(() => {
    void refreshFileTree();
    onReloadPreview();
  }, [refreshFileTree, onReloadPreview]);

  const handlePointerDown = useCallback(
    (event: ReactPointerEvent<HTMLDivElement>) => {
      if (event.button !== 0) return;
      event.preventDefault();
      event.currentTarget.setPointerCapture(event.pointerId);
      dragStateRef.current = { startX: event.clientX, startWidth: columnWidth };
      setDragging(true);
    },
    [columnWidth],
  );

  const handlePointerMove = useCallback(
    (event: ReactPointerEvent<HTMLDivElement>) => {
      const drag = dragStateRef.current;
      if (!drag) return;
      setColumnWidth(clampAgentColumnWidth(drag.startWidth + (event.clientX - drag.startX)));
    },
    [setColumnWidth],
  );

  const handlePointerUp = useCallback((event: ReactPointerEvent<HTMLDivElement>) => {
    if (!dragStateRef.current) return;
    if (event.currentTarget.hasPointerCapture(event.pointerId)) {
      event.currentTarget.releasePointerCapture(event.pointerId);
    }
    dragStateRef.current = null;
    setDragging(false);
  }, []);

  const handleSeparatorKeyDown = useCallback(
    (event: ReactKeyboardEvent<HTMLDivElement>) => {
      const step = event.shiftKey ? 32 : 16;
      if (event.key === 'ArrowLeft') {
        event.preventDefault();
        setColumnWidth(columnWidth - step);
      } else if (event.key === 'ArrowRight') {
        event.preventDefault();
        setColumnWidth(columnWidth + step);
      } else if (event.key === 'Home') {
        event.preventDefault();
        setColumnWidth(AGENT_COLUMN_MIN_WIDTH);
      } else if (event.key === 'End') {
        event.preventDefault();
        setColumnWidth(AGENT_COLUMN_MAX_WIDTH);
      }
    },
    [columnWidth, setColumnWidth],
  );

  if (!columnOpen) return null;

  const selectedElementIds =
    domEditGroupSelections.length > 0
      ? domEditGroupSelections.map((el) => el.id).filter((id): id is string => Boolean(id))
      : domEditSelection?.id
        ? [domEditSelection.id]
        : undefined;

  const selectedSummary = domEditSelection
    ? `${domEditSelection.label || domEditSelection.tagName}${domEditSelection.id ? ` (#${domEditSelection.id})` : ''}`
    : undefined;

  return (
    <aside
      className="om-agent-column"
      data-testid="editor-agent-column"
      aria-label={t('Agent')}
      style={{ width: `${columnWidth}px` }}
    >
      <header className="om-agent-column-header">
        <div className="om-agent-column-heading">
          <Sparkle size={15} className="om-agent-column-icon" aria-hidden />
          <span className="om-agent-column-title">{t('Agent')}</span>
        </div>
        <Tooltip label={t('Hide Agent panel')}>
          <IconButton
            type="button"
            size="sm"
            variant="ghost"
            aria-label={t('Hide Agent panel')}
            icon={<MotionIcon name="sidebar" size={16} />}
            onClick={() => setColumnOpen(false)}
          />
        </Tooltip>
      </header>

      <div className="om-agent-column-body">
        <Suspense fallback={null}>
          <AgentSidebarPanel
            projectId={projectId}
            compositionPath={activeCompPath}
            selectedElementIds={selectedElementIds}
            selectedSummary={selectedSummary}
            onRefreshProject={handleRefreshProject}
            showToast={showToast}
          />
        </Suspense>
      </div>

      <div
        role="separator"
        tabIndex={0}
        aria-orientation="vertical"
        aria-label={t('Resize')}
        aria-valuemin={AGENT_COLUMN_MIN_WIDTH}
        aria-valuemax={AGENT_COLUMN_MAX_WIDTH}
        aria-valuenow={columnWidth}
        className="om-agent-column-resizer"
        data-dragging={dragging || undefined}
        onPointerDown={handlePointerDown}
        onPointerMove={handlePointerMove}
        onPointerUp={handlePointerUp}
        onPointerCancel={handlePointerUp}
        onDoubleClick={() => setColumnWidth(AGENT_COLUMN_DEFAULT_WIDTH)}
        onKeyDown={handleSeparatorKeyDown}
      />
    </aside>
  );
}
