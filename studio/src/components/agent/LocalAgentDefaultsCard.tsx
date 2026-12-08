import { IconButton } from 'open-design-ui/icon-button';
import { useEffect, useMemo } from 'react';
import { isLocalAgentProviderId, type LocalAgentProviderId } from '../../../../shared/local-agent-chat';
import { useToast } from '../../hooks/useToast';
import { useI18n } from '../../i18n/I18n';
import { RemixIcon } from '../../icons/RemixIcons';
import { StudioToastViewport } from '../StudioToastViewport';
import { Select, type SelectOption } from '../ui/Select';
import { Tooltip } from '../ui/Tooltip';
import { useAgentPanelStore } from './agentPanelStore';
import { WorkBuddyConnection } from './WorkBuddyConnection';

const DEFAULT_MODEL_SENTINEL = '__default__';

export interface LocalAgentDefaultsCardProps {
  /** Controls which localized helper note is displayed under the selectors. */
  readonly context?: 'general' | 'models';
}

export function LocalAgentDefaultsCard({ context = 'general' }: LocalAgentDefaultsCardProps) {
  const { t } = useI18n();
  const toast = useToast();

  const status = useAgentPanelStore((s) => s.status);
  const loadingStatus = useAgentPanelStore((s) => s.loadingStatus);
  const statusError = useAgentPanelStore((s) => s.statusError);
  const defaultProvider = useAgentPanelStore((s) => s.defaultProvider);
  const defaultModelByProvider = useAgentPanelStore((s) => s.defaultModelByProvider);
  const loadStatus = useAgentPanelStore((s) => s.loadStatus);
  const setDefaultAgent = useAgentPanelStore((s) => s.setDefaultAgent);
  const setDefaultModel = useAgentPanelStore((s) => s.setDefaultModel);

  useEffect(() => {
    if (status !== null || statusError !== null || loadingStatus) return;
    void loadStatus().catch(() => {});
  }, [status, statusError, loadingStatus, loadStatus]);

  const providers = useMemo(
    () => (status?.enabled ? status.providers : []),
    [status],
  );
  const installedProviders = useMemo(
    () => providers.filter((item) => item.installed),
    [providers],
  );

  const selectedProvider = useMemo(() => {
    if (providers.length === 0) return null;
    if (defaultProvider) {
      const preferred = providers.find((item) => item.id === defaultProvider);
      if (preferred) return preferred;
    }
    if (status?.defaultProvider) {
      const serverDefault = installedProviders.find((item) => item.id === status.defaultProvider);
      if (serverDefault) return serverDefault;
    }
    return installedProviders[0] ?? providers[0] ?? null;
  }, [providers, installedProviders, defaultProvider, status?.defaultProvider]);

  const selectedProviderId: LocalAgentProviderId | '' = selectedProvider?.id ?? '';
  const selectedModelValue = selectedProviderId
    ? (defaultModelByProvider[selectedProviderId]?.trim() || DEFAULT_MODEL_SENTINEL)
    : DEFAULT_MODEL_SENTINEL;

  const agentOptions: SelectOption[] = useMemo(
    () =>
      providers.map((item) => ({
        value: item.id,
        label: item.label,
        icon: item.installed ? <span className="om-status-dot" aria-hidden="true" /> : undefined,
        description: item.installed ? item.version || t('Installed') : t('Not installed'),
        disabled: !item.installed && item.id !== 'workbuddy',
      })),
    [providers, t],
  );

  const modelOptions: SelectOption[] = useMemo(() => {
    if (!selectedProvider) return [];
    const defaultLabel = selectedProvider.defaultModel
      ? `${t('Follow Agent default')} (${selectedProvider.defaultModel})`
      : t('Follow Agent default');
    const items: SelectOption[] = [
      {
        value: DEFAULT_MODEL_SENTINEL,
        label: defaultLabel,
      },
    ];
    for (const model of selectedProvider.models) {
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
  }, [selectedProvider, selectedModelValue, t]);

  if (!status?.enabled || providers.length === 0 || !selectedProvider) {
    return null;
  }

  const handleRefresh = async () => {
    const next = await loadStatus(true);
    if (next) {
      toast.showToast(t('Models refreshed'), 'info');
    }
  };

  return (
    <section
      className="om-card om-card-stack om-settings-section"
      data-testid="local-agent-defaults-card"
      aria-labelledby="om-default-agent-heading"
    >
      <div className="om-settings-row">
        <h2 id="om-default-agent-heading" className="om-subtitle">{t('Default Agent')}</h2>
        <Tooltip label={t('Rescan installation')} wrap>
          <IconButton
            variant="ghost"
            className="motion-icon-button"
            aria-label={t('Rescan installation')}
            disabled={loadingStatus}
            onClick={() => void handleRefresh()}
            icon={<RemixIcon name="refresh-line" size={14} />}
          />
        </Tooltip>
      </div>

      <div className="om-agent-choice-fields">
        <div className="om-label">
          <span>{t('Choose Agent')}</span>
          <Select
            label={t('Choose Agent')}
            disabled={loadingStatus}
            value={selectedProviderId}
            options={agentOptions}
            onCommit={(next) => {
              if (!isLocalAgentProviderId(next)) return;
              setDefaultAgent(next);
              toast.showToast(t('Default Agent updated'), 'info');
            }}
          />
        </div>

        <div className="om-label">
          <span>{t('Agent model')}</span>
          <Select
            label={t('Agent model')}
            disabled={loadingStatus || !selectedProvider.installed || selectedProvider.setupRequired || (selectedProvider.authorization !== undefined && selectedProvider.authorization !== 'connected')}
            value={selectedModelValue}
            options={modelOptions}
            onCommit={(next) => {
              if (!selectedProviderId) return;
              setDefaultModel(selectedProviderId, next === DEFAULT_MODEL_SENTINEL ? '' : next);
              toast.showToast(t('Default Agent updated'), 'info');
            }}
          />
        </div>
      </div>

      {selectedProvider.id === 'workbuddy' && <WorkBuddyConnection provider={selectedProvider} />}

      <p className="om-muted">
        {context === 'models'
          ? t('The Agent edits your project. Media models below generate images, video and audio independently.')
          : t('Use the Agents installed on this computer, with their own accounts.')}
      </p>

      <StudioToastViewport {...toast} />
    </section>
  );
}
