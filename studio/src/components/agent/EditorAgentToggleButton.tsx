import { Button } from 'open-design-ui/button';
import { Tooltip } from '../ui';
import { useI18n } from '../../i18n/I18n';
import { Sparkle } from '../../icons/RemixIcons';
import { useAgentPanelStore } from './agentPanelStore';

/**
 * Compact header button in the Motion editor that expands or collapses
 * the dedicated full-height Agent column in a single click.
 */
export function EditorAgentToggleButton() {
  const { t } = useI18n();
  const columnOpen = useAgentPanelStore((s) => s.columnOpen);
  const toggleColumnOpen = useAgentPanelStore((s) => s.toggleColumnOpen);

  return (
    <Tooltip label={columnOpen ? t('Hide Agent panel') : t('Open Agent panel')}>
      <Button
        type="button"
        variant="secondary"
        size="sm"
        className="motion-project-agent-trigger"
        data-active={columnOpen || undefined}
        aria-pressed={columnOpen}
        icon={<Sparkle size={14} className={columnOpen ? 'om-agent-toggle-icon-active' : undefined} aria-hidden />}
        onClick={toggleColumnOpen}
      >
        {t('Agent')}
      </Button>
    </Tooltip>
  );
}
