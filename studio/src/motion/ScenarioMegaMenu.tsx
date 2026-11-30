import { useEffect, useState } from 'react';
import { Button } from 'open-design-ui/button';
import { cleanLegacyScenarioTitle, findScenario, type ScenarioId } from '../../../shared/scenarios';
import type { ScenarioRunSummary } from '../../../shared/scenario-runs';
import { useI18n } from '../i18n/I18n';
import { RemixIcon } from '../icons/RemixIcons';
import { curatedAdTemplatesExtra } from '../scenario/curatedAdTemplatesExtra';
import { curatedConversionTemplates } from '../scenario/curatedConversionTemplates';
import { flagshipSuiteTemplates } from '../scenario/sTierAdTemplates';
import { scenarioClient } from '../scenario/scenarioClient';
import { scenarioStudio } from '../scenario/scenarioStudios';
import './scenarioNavigation.css';

const MAX_MEGA_RECENT = 2;
const MEGA_RECENT_FETCH_LIMIT = 15;

export function selectMegaMenuRecentRuns(
  runs: readonly ScenarioRunSummary[],
  maxItems = MAX_MEGA_RECENT,
): { visible: ScenarioRunSummary[]; hiddenCount: number } {
  const seenScenarios = new Set<ScenarioId>();
  const visible: ScenarioRunSummary[] = [];
  for (const run of runs) {
    if (run.archivedAt !== null) continue;
    if (seenScenarios.has(run.scenarioId)) continue;
    seenScenarios.add(run.scenarioId);
    visible.push(run);
    if (visible.length >= maxItems) break;
  }
  const activeCount = runs.filter(run => run.archivedAt === null).length;
  return {
    visible,
    hiddenCount: Math.max(0, activeCount - visible.length),
  };
}

const ALL_MEGA_TEMPLATES = [
  ...flagshipSuiteTemplates,
  ...curatedConversionTemplates,
  ...curatedAdTemplatesExtra,
];

function findConversionPoster(id: string): string {
  return ALL_MEGA_TEMPLATES.find(item => item.id === id)?.poster ?? ALL_MEGA_TEMPLATES[0].poster;
}

const MEGA_KITS: readonly {
  id: ScenarioId;
  zhTitle: string;
  enTitle: string;
  zhSummary: string;
  enSummary: string;
  poster: string;
}[] = [
  {
    id: 'black-friday',
    zhTitle: '电商卖货全案',
    enTitle: 'E-commerce Campaign',
    zhSummary: '主图 · 详情页 · 30s 短片 · 社媒帖',
    enSummary: 'Hero · Detail page · 30s spot · Social',
    poster: findConversionPoster('conv-offer-skincare'),
  },
  {
    id: 'ai-influencer',
    zhTitle: 'AI 达人口播',
    enTitle: 'UGC & Talking Head',
    zhSummary: '出镜形象 · 口播配音 · 竖屏带货片',
    enSummary: 'Presenter · Voiceover · Vertical reels',
    poster: findConversionPoster('trend-mirror-lip-ugc'),
  },
  {
    id: 'design-full-chain',
    zhTitle: '新品官网发布',
    enTitle: 'Product Launch Kit',
    zhSummary: '首发落地页 · 品牌主视觉 · 宣传片',
    enSummary: 'Landing page · Hero visuals · Launch film',
    poster: findConversionPoster('conv-callout-headphones'),
  },
  {
    id: 'motion-full-chain',
    zhTitle: '品牌动效短片',
    enTitle: 'Brand Motion Film',
    zhSummary: '分镜脚本 · 20s 动效片 · 多平台切片',
    enSummary: 'Storyboard · 20s motion spot · Cutdowns',
    poster: findConversionPoster('suite-aura-film'),
  },
];

export function ScenarioMegaMenu({
  activeScenarioId,
  onSelect,
  onOpenHub,
}: {
  activeScenarioId: ScenarioId | 'hub' | null;
  onSelect: (id: ScenarioId, runId?: string) => void;
  onOpenHub: () => void;
}) {
  const { t, locale } = useI18n();
  const isZh = locale.toLowerCase().startsWith('zh');
  const [recentRuns, setRecentRuns] = useState<ScenarioRunSummary[]>([]);
  const [hiddenRecentCount, setHiddenRecentCount] = useState(0);
  const [hasMoreRecent, setHasMoreRecent] = useState(false);

  useEffect(() => {
    let cancelled = false;
    scenarioClient
      .list({ limit: MEGA_RECENT_FETCH_LIMIT })
      .then(result => {
        if (!cancelled && Array.isArray(result?.runs)) {
          const { visible, hiddenCount } = selectMegaMenuRecentRuns(result.runs, MAX_MEGA_RECENT);
          setRecentRuns(visible);
          setHiddenRecentCount(hiddenCount);
          setHasMoreRecent(result.nextOffset !== null && result.nextOffset !== undefined);
        }
      })
      .catch(() => {
        // Optional recent-runs strip stays hidden if the run service is unavailable.
      });
    return () => {
      cancelled = true;
    };
  }, []);

  return (
    <div className="om-scenario-mega">
      <div className="om-studio-mega-head">
        <div className="om-studio-mega-head-copy">
          <h2>Ads Studio</h2>
          <span>{isZh ? '按卖货场景一键生成整套商业物料' : 'Complete commercial kits for every campaign'}</span>
        </div>
        <Button
          variant="plain"
          className="om-nav-item om-scenario-mega-all"
          onClick={onOpenHub}
        >
          <span>{isZh ? '进入总览' : 'Overview'}</span>
          <RemixIcon name="arrow-right-line" size={14} aria-hidden="true" />
        </Button>
      </div>

      <div className="om-studio-mega-grid">
        {MEGA_KITS.map(kit => (
          <Button
            key={kit.id}
            variant="plain"
            className="om-studio-mega-card"
            data-scenario-tile={kit.id}
            aria-current={activeScenarioId === kit.id ? 'page' : undefined}
            onClick={() => onSelect(kit.id)}
          >
            <span className="om-studio-mega-art" aria-hidden="true">
              <img src={kit.poster} alt="" loading="eager" decoding="async" />
            </span>
            <span className="om-studio-mega-card-copy">
              <strong className="om-studio-mega-title">{isZh ? kit.zhTitle : kit.enTitle}</strong>
              <span className="om-studio-mega-kit">{isZh ? kit.zhSummary : kit.enSummary}</span>
            </span>
          </Button>
        ))}
      </div>

      {recentRuns.length > 0 && (
        <div className="om-scenario-mega-footer">
          <div className="om-scenario-mega-recent" aria-label={t('Recent')}>
            <span className="om-scenario-mega-recent-label">{isZh ? '最近草稿' : t('Recent')}</span>
            <div className="om-scenario-mega-recent-list">
              {recentRuns.map(run => {
                const def = findScenario(run.scenarioId);
                const displayTitle = cleanLegacyScenarioTitle(run.title);
                return (
                  <Button
                    key={run.id}
                    variant="plain"
                    className="om-nav-item om-scenario-mega-run"
                    title={def ? `${t(scenarioStudio(def.id).title)} · ${displayTitle}` : displayTitle}
                    onClick={() => onSelect(run.scenarioId, run.id)}
                  >
                    <span className="om-scenario-mega-run-title">{displayTitle}</span>
                  </Button>
                );
              })}
              {(hiddenRecentCount > 0 || hasMoreRecent) && (
                <Button
                  variant="plain"
                  className="om-nav-item om-scenario-mega-more"
                  title={t('Manage run history')}
                  onClick={onOpenHub}
                >
                  {hiddenRecentCount > 0
                    ? `+${hiddenRecentCount}`
                    : (isZh ? '更多' : t('More'))}
                </Button>
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
