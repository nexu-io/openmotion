import { Button } from 'open-design-ui/button';
import { Tooltip } from '../ui';
import { useI18n } from '../../i18n/I18n';
import { Sparkle } from '../../icons/RemixIcons';
import { useDockLayoutStore } from '../dock/dockLayoutStore';

/**
 * Compact header button in the Motion editor that expands/focuses or collapses
 * the embedded right-side Agent panel in a single click.
 */
export function EditorAgentToggleButton() {
  const { t } = useI18n();
  const visiblePanels = useDockLayoutStore((s) => s.visiblePanels);
  const collapsedZones = useDockLayoutStore((s) => s.collapsedZones);
  const controller = useDockLayoutStore((s) => s.controller);
  const activatePanel = useDockLayoutStore((s) => s.activatePanel);

  const rightCollapsed = collapsedZones?.includes('right') ?? false;
  const agentShowing = !rightCollapsed && visiblePanels.has('agent');

  const handleToggle = () => {
    if (agentShowing) {
      controller?.setGroupCollapsed?.('agent', true, true);
      return;
    }
    activatePanel('agent');
    controller?.setGroupCollapsed?.('agent', false, true);
  };

  return (
    <Tooltip label={agentShowing ? t('Hide Agent panel') : t('Open Agent panel')}>
      <Button
        type="button"
        variant={agentShowing ? 'primary' : 'secondary'}
        size="sm"
        className="motion-project-agent-trigger"
        aria-pressed={agentShowing}
        icon={<Sparkle size={14} aria-hidden />}
        onClick={handleToggle}
      >
        {t('Agent')}
      </Button>
    </Tooltip>
  );
}
