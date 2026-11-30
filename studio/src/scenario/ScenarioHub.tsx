import { lazy, Suspense, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Button } from 'open-design-ui/button';
import { IconButton } from 'open-design-ui/icon-button';
import type { ScenarioCategory, ScenarioId } from '../../../shared/scenarios';
import type { TechniqueStudio } from '../../../shared/studio-catalog';
import { CoverPlaceholder } from '../components/ui/CoverPlaceholder';
import { PanelEmptyState } from '../components/ui/PanelEmptyState';
import { useI18n } from '../i18n/I18n';
import { RemixIcon } from '../icons/RemixIcons';
import type { AssetDraft } from '../motion/AssetComposer';
import {
  creativeStudios,
  mediaEditorDestination,
  type StudioDestination,
} from '../motion/creativeStudios';
import { isDeferredP2Error } from '../motion/p2Deferred';
import type { SkillParameters } from '../motion/skillCatalog';
import { useCloudFeatureEnabled } from '../utils/cloudFeatures';
import { setAdsStudioSeed } from './adsStudioSeed';
import { reportAdsClick, reportAdsHubPageView } from './adsTracking';
import { AdsTemplateCollection } from './AdsTemplateCollection';
import { AdsTemplateRecreateDialog, type RecreateSinglePayload } from './AdsTemplateRecreateDialog';
import { curatedAdArtwork, curatedAdTemplates, type CuratedAdTemplate } from './curatedAdTemplates';
import { curatedAdTemplatesExtra } from './curatedAdTemplatesExtra';
import { curatedConversionTemplates } from './curatedConversionTemplates';
import { gameMarketingArtwork, gameMarketingTemplates } from './gameMarketingTemplates';
import { flagshipSuiteTemplates } from './sTierAdTemplates';
import { scenarioClient } from './scenarioClient';
import { scenarioCover } from './scenarioCovers';
import {
  studioScenes,
  studiosForScene,
  type StudioSceneId,
} from './scenarioStudios';
import '../design/design.css';
import '../motion/sceneDiscovery.css';
import './scenario.css';

const LazySkillsPage = lazy(() =>
  import('../motion/SkillsPage').then(module => ({ default: module.SkillsPage })),
);

const SHORT_CARD_COPY: Record<
  ScenarioId,
  {
    index: string;
    icon: string;
    badgeEn: string;
    badgeZh: string;
    title: string;
    zhTitle: string;
    descEn: string;
    descZh: string;
    parts: readonly string[];
    zhParts: readonly string[];
  }
> = {
  'black-friday': {
    index: '01',
    icon: 'shopping-bag-3-line',
    badgeEn: 'E-commerce',
    badgeZh: '电商大促',
    title: 'E-commerce Promo Kit',
    zhTitle: '电商卖货全案',
    descEn: 'From one product photo or store link to studio shots, detail pages, 30s films, and social posts.',
    descZh: '上传商品图或贴链接，一次产出棚拍主图、独立站详情页、30s 带货大片与社媒种草帖。',
    parts: ['Studio Shots', 'Detail Page', '30s Film', 'Social Posts'],
    zhParts: ['棚拍主图', '详情页', '30s 短片', '社媒种草帖'],
  },
  'ai-influencer': {
    index: '02',
    icon: 'slideshow-line',
    badgeEn: 'Creator UGC',
    badgeZh: '达人口播',
    title: 'AI Creator & UGC',
    zhTitle: 'AI 达人口播',
    descEn: 'Consistent virtual creator looks, natural voiceover hooks, and vertical 9:16 reels ready to post.',
    descZh: '定制专属出镜人设与自然口播配音，批量输出适配抖音与小红书的 9:16 竖屏带货短片。',
    parts: ['Persona Looks', 'Voiceover', '9:16 Video', 'Hook Captions'],
    zhParts: ['出镜形象', '口播配音', '竖屏带货片', '爆款字幕'],
  },
  'design-full-chain': {
    index: '03',
    icon: 'global-line',
    badgeEn: 'Product Launch',
    badgeZh: '新品发布',
    title: 'Product Launch Kit',
    zhTitle: '新品官网发布',
    descEn: 'Launch-ready landing page HTML, flagship key visuals, and reveal trailers aligned to your brand.',
    descZh: '品牌新品首发全套方案，涵盖可交互首发落地页、旗舰主视觉海报与发布会预热短片。',
    parts: ['Landing Page', 'Hero Visuals', 'Promo Film', 'Launch Deck'],
    zhParts: ['首发落地页', '品牌主视觉', '宣传短片', '社媒宣发'],
  },
  'motion-full-chain': {
    index: '04',
    icon: 'film-line',
    badgeEn: 'Brand Film',
    badgeZh: '品牌短片',
    title: 'Brand Story Film',
    zhTitle: '品牌动效短片',
    descEn: 'Editorial storyboard to 20s kinetic motion film with custom soundtrack and multi-ratio cutdowns.',
    descZh: '从创意分镜到 20s 品牌质感动效短片，自动配齐定制配乐与多平台画幅切片。',
    parts: ['Storyboard', '20s Film', 'Soundtrack', 'Cutdowns'],
    zhParts: ['分镜脚本', '20s 动效片', '定制配乐', '多平台切片'],
  },
  'gemini-4-neon': {
    index: '05',
    icon: 'code-s-slash-line',
    badgeEn: 'Code Motion',
    badgeZh: '交互动效',
    title: 'Interactive Code Motion',
    zhTitle: '交互代码动效',
    descEn: 'Real-time generative HTML motion graphics, high-res key frames, and seamless 15s loops.',
    descZh: '实时代码驱动的交互视觉与动态海报，支持导出高清关键帧与 15s 循环成片。',
    parts: ['Live HTML', 'Key Stills', '15s Loop'],
    zhParts: ['可交互代码', '高清帧', '循环成片'],
  },
};

const GAME_CARD_COPY: Partial<
  Record<
    ScenarioId,
    {
      title: string;
      zhTitle: string;
      parts: readonly string[];
      zhParts: readonly string[];
      covers: readonly string[];
      seedBrand: string;
      seedIdeaZh: string;
      seedIdeaEn: string;
    }
  >
> = {
  'design-full-chain': {
    title: 'Game Cover & Store Kit',
    zhTitle: '游戏封面与商店页全案',
    parts: ['Store Covers', 'Gameplay Shots', 'Promo Page', 'All Ratios'],
    zhParts: ['多比例封面', '实机商店图', '游戏落地页', '全商店尺寸'],
    covers: [
      gameMarketingArtwork.monolithCover,
      gameMarketingArtwork.emberfallPromo,
      gameMarketingArtwork.evensongShot,
    ],
    seedBrand: 'PALE MERIDIAN',
    seedIdeaZh: '游戏上线多比例商店封面（1024×500 / 1:1 / 3:4 / 462×174）、实机卖点商店截图与宣传试玩落地页',
    seedIdeaEn: 'Multi-ratio game store covers (1024×500, 1:1, 3:4, 462×174), feature gameplay screenshots, and launch page',
  },
  'motion-full-chain': {
    title: 'Game Promo Trailer',
    zhTitle: '游戏宣传预告短片',
    parts: ['3s Hook', '16:9 & 9:16', 'Soundtrack', 'Playable CTA'],
    zhParts: ['3 秒钩子', '横竖双版预告', '定制配乐', '试玩引导尾帧'],
    covers: [
      gameMarketingArtwork.kitefallStore,
      gameMarketingArtwork.vice86Shot,
      gameMarketingArtwork.emberfallPromo,
    ],
    seedBrand: 'KITEFALL',
    seedIdeaZh: '30 秒横竖双版游戏宣传预告片，含 3 秒动作钩子、实机混剪、游戏配乐与 TapTap / Steam 试玩尾帧',
    seedIdeaEn: '30s vertical & horizontal game promo trailer with 3-second action hook, rhythm cuts, BGM, and play-now CTA',
  },
  'black-friday': {
    title: 'In-Game Offers & Social',
    zhTitle: '游戏内促销与社媒包',
    parts: ['Offer Popups', 'Shop Icons', 'Social Thumbs', 'Event Banners'],
    zhParts: ['礼包弹窗', '商店图标', '社媒缩略图', '活动横幅'],
    covers: [
      gameMarketingArtwork.lootboxOffer,
      gameMarketingArtwork.voidrunnersSocial,
      gameMarketingArtwork.lanternfallShot,
    ],
    seedBrand: 'NEON DRIFT',
    seedIdeaZh: '游戏内促销素材全套：限时宝箱礼包弹窗、复活界面、商店图标与 X / YouTube / 小红书高点击社媒缩略图',
    seedIdeaEn: 'In-game offer bundle popups, revive prompts, shop icons, and thumbnail-ready social graphics',
  },
  'gemini-4-neon': {
    title: 'Playable Ads & Motion',
    zhTitle: '可玩试玩广告与动效',
    parts: ['15s Playable', 'MRAID End Card', '9:16 UA Clip'],
    zhParts: ['15s 交互试玩', 'MRAID 尾帧', '9:16 买量录屏'],
    covers: [
      gameMarketingArtwork.starfallShot,
      gameMarketingArtwork.voidrunnersSocial,
      gameMarketingArtwork.lootboxOffer,
    ],
    seedBrand: 'STARFALL MOBA',
    seedIdeaZh: '出海买量可玩试玩广告（Playable Ads）交互尾帧与 9:16 竖屏实机买量短片，适配 Meta / TikTok / AppLovin',
    seedIdeaEn: '15s interactive playable ad end card and 9:16 vertical UA capture built for Meta, TikTok, and AppLovin',
  },
};

export type ScenarioHubProps = {
  category: ScenarioCategory | null;
  active: boolean;
  onCategory(category: ScenarioCategory | null): void;
  onOpenScenario(id: ScenarioId, runId?: string): void;
  onExplore(): void;
  isMarketingRoute?: boolean;
  skillId?: string | null;
  onSkillChange?: (id: string | null) => void;
  onCreate?: (destination: StudioDestination, draft?: AssetDraft) => void;
  skillBriefs?: Map<string, SkillParameters>;
  hasProject?: boolean;
};

export function ScenarioHub({
  category,
  active,
  onCategory,
  onOpenScenario,
  onExplore: _onExplore,
  isMarketingRoute = false,
  skillId = null,
  onSkillChange,
  onCreate,
  skillBriefs,
  hasProject = false,
}: ScenarioHubProps) {
  const { t, locale } = useI18n();
  const isZh = locale.toLowerCase().startsWith('zh');
  const workflowsEnabled = useCloudFeatureEnabled('workflows');
  const hubScrollRef = useRef<HTMLElement>(null);
  const templatesSectionRef = useRef<HTMLElement>(null);
  const trackedActiveRef = useRef(false);
  useEffect(() => {
    if (active && !trackedActiveRef.current) {
      trackedActiveRef.current = true;
      reportAdsHubPageView(hasProject);
    } else if (!active) {
      trackedActiveRef.current = false;
    }
  }, [active, hasProject]);
  const [localSkillId, setLocalSkillId] = useState<string | null>(skillId);
  useEffect(() => {
    setLocalSkillId(skillId);
  }, [skillId]);
  const activeSkillId = isMarketingRoute ? skillId : localSkillId;
  const handleSkillSelect = useCallback(
    (nextId: string | null) => {
      setLocalSkillId(nextId);
      if (isMarketingRoute && onSkillChange) {
        onSkillChange(nextId);
      }
    },
    [isMarketingRoute, onSkillChange],
  );

  const marketingStudio = useMemo(
    () =>
      creativeStudios.find(
        (entry): entry is TechniqueStudio =>
          entry.surface === 'techniques' && entry.id === 'marketing',
      ),
    [],
  );
  const activeSkillStudio = useMemo(() => {
    if (!activeSkillId) return marketingStudio;
    return (
      creativeStudios.find(
        (entry): entry is TechniqueStudio =>
          entry.surface === 'techniques' && entry.techniques.some(id => id === activeSkillId),
      ) ?? undefined
    );
  }, [activeSkillId, marketingStudio]);

  const [scene, setScene] = useState<StudioSceneId>(() => {
    if (category === 'campaign') return 'ecommerce';
    if (category === 'role') return 'social';
    return 'all';
  });
  const [heroUrl, setHeroUrl] = useState('');
  const [agentFollowUp, setAgentFollowUp] = useState('');
  const [agentVariantIdx, setAgentVariantIdx] = useState(0);
  const [bentoManualSelected, setBentoManualSelected] = useState(false);
  const [bentoInView, setBentoInView] = useState(false);
  const [bentoHovered, setBentoHovered] = useState(false);
  const [kitsInView, setKitsInView] = useState(false);
  const [kitsHoveredId, setKitsHoveredId] = useState<ScenarioId | null>(null);
  const [kitSlideTick, setKitSlideTick] = useState(0);
  const [deferredP2, setDeferredP2] = useState(false);
  const [heroRecreateTarget, setHeroRecreateTarget] = useState<CuratedAdTemplate | null>(null);
  const carouselRailRef = useRef<HTMLDivElement>(null);
  const carouselPausedRef = useRef(false);
  const carouselManualUntilRef = useRef(0);
  const bentoSectionRef = useRef<HTMLElement>(null);
  const kitsSectionRef = useRef<HTMLElement>(null);

  useEffect(() => {
    if (!active || isMarketingRoute) {
      setDeferredP2(false);
      return;
    }
    let cancelled = false;
    void scenarioClient.list({ limit: 1 }).then(
      () => { if (!cancelled) setDeferredP2(false); },
      err => {
        if (!cancelled && isDeferredP2Error(err)) setDeferredP2(true);
      },
    );
    return () => { cancelled = true; };
  }, [active, isMarketingRoute]);

  const templateById = useMemo(
    () =>
      new Map<string, CuratedAdTemplate>(
        [
          ...gameMarketingTemplates,
          ...flagshipSuiteTemplates,
          ...curatedConversionTemplates,
          ...curatedAdTemplatesExtra,
          ...curatedAdTemplates,
        ].map(item => [item.id, item] as const),
      ),
    [],
  );

  // Interactive Framer-style S-Tier Agent Bento (1-to-1 Synced In-Place Tab Switcher)
  const agentShowcaseVariants = useMemo(() => {
    const pic = (id: string, fallback: string) => templateById.get(id)?.poster ?? fallback;
    return [
      {
        id: 'skincare-campaign',
        indexLabel: '01',
        scenarioId: 'black-friday' as ScenarioId,
        chipZh: '美妆个护全案',
        chipEn: 'Beauty Campaign',
        tagZh: '主视觉 + 独立站 + 短片',
        tagEn: 'Hero + Landing + Film',
        stageTitleZh: '同一品牌光影，一次出齐整套大牌物料',
        stageTitleEn: 'One luxury lighting language across every format',
        stageDescZh: '输入商品图或官网链接，自动保持统一瓶身材质与暖石光影，同步延展主图、独立站首屏与商业短片。',
        stageDescEn: 'Keep one cohesive lighting and packaging DNA from hero still to DTC landing page and film.',
        promptZh: '帮我的 SOLIS 护肤套装出 1 套统一暖石光影的主视觉、独立站首屏与晨间商业短片。',
        promptEn: 'Generate a cohesive sunlit travertine campaign for SOLIS: hero set, DTC landing page, and morning film.',
        replyZh: '已按统一暖米石材光影输出整套 SOLIS 物料：买赠主视觉、16:9 官网首屏与晨间仪式短片，点击任意卡片可换图精修。',
        replyEn: 'Generated the unified SOLIS suite: hero bundle still, 16:9 DTC hero page, and morning ritual brand film.',
        cards: [
          { img: pic('conv-offer-skincare', curatedAdArtwork.ambrePerfumeImg), labelZh: '暖石主视觉', labelEn: 'Hero Still' },
          { img: pic('suite-solis-page', curatedAdArtwork.atelierGiftImg), labelZh: '16:9 官网首屏', labelEn: 'DTC Hero Page' },
          { img: pic('suite-solis-film', curatedAdArtwork.ambrePerfumeImg), labelZh: '晨间商业短片', labelEn: 'Brand Film' },
        ],
      },
      {
        id: 'hardware-flagship',
        indexLabel: '02',
        scenarioId: 'design-full-chain' as ScenarioId,
        chipZh: '3C 旗舰首发',
        chipEn: 'Flagship Hardware',
        tagZh: '工业微距 + 发布会官网',
        tagEn: 'CNC Macro + Launch Site',
        stageTitleZh: 'Apple 级工业设计摄影与深色旗舰官网',
        stageTitleEn: 'Industrial macro photography & obsidian launch sites',
        stageDescZh: '告别廉价白底贴字图——用 CNC 金属轮廓光、极细参数引线与深色发布会网页，撑起旗舰硬件高客单。',
        stageDescEn: 'Replace generic cutouts with rim-lit CNC macro photography, crisp technical callouts, and dark launch pages.',
        promptZh: '给我的 AURA PRO 降噪耳机出 1 套深色工业风的 CNC 结构特写、桌搭电影帧与首发官网首屏。',
        promptEn: 'Build an obsidian industrial launch kit for AURA PRO: CNC macro, desk film frame, and launch website.',
        replyZh: '已输出 AURA PRO 深色工业首发套件：CNC 铝材结构微距、暗调桌搭电影帧与 16:9 发布会官网，全套参数支持实时改字。',
        replyEn: 'Prepared the AURA PRO dark launch kit: CNC aluminum macro, twilight desk commercial still, and flagship webpage.',
        cards: [
          { img: pic('suite-aura-detail', curatedAdArtwork.lumenAudioImg), labelZh: 'CNC 铝材微距', labelEn: 'CNC Macro' },
          { img: pic('suite-aura-page', curatedAdArtwork.lumenAudioImg), labelZh: '深色首发官网', labelEn: 'Launch Website' },
          { img: pic('suite-aura-film', curatedAdArtwork.lumenAudioImg), labelZh: '旗舰宣传短片', labelEn: 'Hero Film' },
        ],
      },
      {
        id: 'lifestyle-editorial',
        indexLabel: '03',
        scenarioId: 'motion-full-chain' as ScenarioId,
        chipZh: '新消费与轻奢',
        chipEn: 'Editorial Lifestyle',
        tagZh: '生活方式 + 品牌大片',
        tagEn: 'Lifestyle + Campaign',
        stageTitleZh: '高质感生活方式种草与杂志级品牌大片',
        stageTitleEn: 'Kinfolk-grade lifestyle seeding & editorial campaigns',
        stageDescZh: '用真实自然光影、建筑感构图与克制留白讲品牌故事，在信息流里一眼拉开与白牌投流图的审美代差。',
        stageDescEn: 'Stand out in social feeds with authentic daylight photography, sculptural framing, and quiet editorial craft.',
        promptZh: '给我的 BIOME 益生菌与轻奢生活方式品牌出 1 套北欧极简静物、独立站与晨间仪式短片。',
        promptEn: 'Create a Scandinavian editorial lifestyle set: clinical apothecary detail, Nordic store page, and morning film.',
        replyZh: '已配齐高审美品牌种草套组：北欧极简静物特写、象牙白独立站首屏与晨间仪式短片，点击即可换上你的产品。',
        replyEn: 'Ready to customize: Scandinavian apothecary still, ivory DTC storefront, and sunlit morning ritual film.',
        cards: [
          { img: pic('suite-biome-detail', curatedAdArtwork.kazeTeaImg), labelZh: '北欧极简静物', labelEn: 'Apothecary Still' },
          { img: pic('suite-biome-page', curatedAdArtwork.kazeTeaImg), labelZh: '象牙白独立站', labelEn: 'Nordic Store' },
          { img: pic('suite-biome-film', curatedAdArtwork.kazeTeaImg), labelZh: '晨间仪式短片', labelEn: 'Morning Film' },
        ],
      },
      {
        id: 'game-launch',
        indexLabel: '04',
        scenarioId: 'design-full-chain' as ScenarioId,
        chipZh: '游戏上线宣发',
        chipEn: 'Game Marketing',
        tagZh: '商店封面 + 预告 + 礼包',
        tagEn: 'Cover + Shots + Trailer',
        stageTitleZh: '从可玩到可推广，一张画面出齐游戏全商店素材',
        stageTitleEn: 'From playable to promotable — all store specs in one pass',
        stageDescZh: '适配 OpenGame 与独立游戏上线，一次生成 1024×500/1:1/462×174 商店封面、实机卖点截图、横竖版预告片与游戏内促销礼包。',
        stageDescEn: 'Built for OpenGame and indie launches: multi-ratio store covers, gameplay screenshots, trailers, and in-game offer art.',
        promptZh: '给我的 PALE MERIDIAN 出 1 套统一世界观的商店多比例封面、实机商店截图、预告片与游戏内促销礼包。',
        promptEn: 'Create a unified game launch kit for PALE MERIDIAN: multi-ratio store covers, gameplay shots, trailer, and in-game offers.',
        replyZh: '已按统一暗黑史诗世界观配齐游戏宣发套组：全商店比例封面、实机卖点截图与 30s 预告短片，支持直接发往 TapTap / Steam。',
        replyEn: 'Ready to ship: all-ratio store covers, callout gameplay screenshots, and 30s trailer frames aligned to one game world.',
        cards: [
          { img: gameMarketingArtwork.monolithCover, labelZh: '1024×500 商店封面', labelEn: 'Store Cover' },
          { img: gameMarketingArtwork.emberfallPromo, labelZh: '实机卖点截图', labelEn: 'Store Shots' },
          { img: gameMarketingArtwork.kitefallStore, labelZh: '30s 游戏预告片', labelEn: 'Game Trailer' },
        ],
      },
    ];
  }, [templateById]);
  const activeAgentVariant = agentShowcaseVariants[agentVariantIdx] ?? agentShowcaseVariants[0];

  // Multi-frame auto-cycling S-tier deliverable covers for Section 01 Campaign Kits
  const kitCarouselCovers = useMemo<Partial<Record<ScenarioId, readonly string[]>>>(() => {
    const pic = (id: string, fallback: string) => templateById.get(id)?.poster ?? fallback;
    return {
      'black-friday': [
        pic('conv-offer-skincare', curatedAdArtwork.northlineBagImg),
        pic('curated-northline-bag', curatedAdArtwork.northlineBagImg),
        pic('curated-noir-gift', curatedAdArtwork.atelierGiftImg),
      ],
      'ai-influencer': [
        pic('trend-mirror-lip-ugc', curatedAdArtwork.miaPodcastImg),
        pic('trend-gym-bottle-ugc', curatedAdArtwork.solaUgcImg),
        pic('trend-desk-pov-reel', curatedAdArtwork.miaPodcastImg),
      ],
      'design-full-chain': [
        pic('suite-aura-page', curatedAdArtwork.lumenAudioImg),
        pic('suite-biome-page', curatedAdArtwork.kazeTeaImg),
        pic('suite-solis-page', curatedAdArtwork.atelierGiftImg),
      ],
      'motion-full-chain': [
        pic('suite-aura-film', curatedAdArtwork.lumenAudioImg),
        pic('suite-solis-film', curatedAdArtwork.ambrePerfumeImg),
        pic('trend-glacier-sneaker', curatedAdArtwork.kineticSneakerImg),
      ],
    };
  }, [templateById]);

  // Curated seamless infinite Hero Carousel (museum-grade commercial + game marketing showcase)
  const heroShowcaseStrip = useMemo<{ template: CuratedAdTemplate; wide?: boolean }[]>(() => {
    const picks: { template: CuratedAdTemplate | undefined; wide?: boolean }[] = [
      { template: templateById.get('conv-offer-skincare') },           // SOLIS Glow Set
      { template: templateById.get('game-tpl-cover-monolith'), wide: true }, // PALE MERIDIAN Game Cover
      { template: templateById.get('curated-ambre-perfume') },         // AMBRE Ice Perfume
      { template: templateById.get('suite-aura-film'), wide: true },   // AURA PRO 16:9 Film
      { template: templateById.get('trend-chrome-earbuds') },          // NØVA PODS Ripple
      { template: templateById.get('game-tpl-store-emberfall'), wide: true }, // EMBERFALL Store Shots
      { template: templateById.get('suite-solis-page'), wide: true },  // SOLIS 16:9 DTC Page
      { template: templateById.get('curated-northline-bag') },         // NORTHLINE Leather
      { template: templateById.get('game-tpl-trailer-kitefall'), wide: true }, // KITEFALL Game Trailer
      { template: templateById.get('trend-glazed-serum') },            // DEW PEPTIDE Macro
      { template: templateById.get('suite-biome-page'), wide: true },  // BIOME 16:9 DTC Page
      { template: templateById.get('trend-glacier-sneaker') },         // TERRAIN X Ice
    ];
    return picks.filter((entry): entry is { template: CuratedAdTemplate; wide?: boolean } => Boolean(entry.template));
  }, [templateById]);

  // Silky seamless rAF auto-carousel (pauses on hover/focus/modal/reduced-motion; supports trackpad & arrows)
  useEffect(() => {
    const rail = carouselRailRef.current;
    if (!rail || !active || heroRecreateTarget) return;
    if (typeof window !== 'undefined' && window.matchMedia('(prefers-reduced-motion: reduce)').matches) {
      return;
    }

    let rafId = 0;
    let lastTs = performance.now();
    let carry = 0;
    const speedPxPerSec = 38;

    const tick = (now: number) => {
      const dt = Math.min(64, Math.max(0, now - lastTs));
      lastTs = now;
      const half = rail.scrollWidth / 2;
      if (half > 0) {
        if (!carouselPausedRef.current && !document.hidden && now > carouselManualUntilRef.current) {
          carry += (speedPxPerSec * dt) / 1000;
          const whole = Math.floor(carry);
          if (whole >= 1) {
            carry -= whole;
            rail.scrollLeft += whole;
          }
        }
        if (rail.scrollLeft >= half) {
          rail.scrollLeft -= half;
        } else if (rail.scrollLeft < 0) {
          rail.scrollLeft += half;
        }
      }
      rafId = window.requestAnimationFrame(tick);
    };

    rafId = window.requestAnimationFrame(tick);
    return () => window.cancelAnimationFrame(rafId);
  }, [active, heroRecreateTarget]);

  // Scroll-linked module observers: sync Sticky Agent Rail on scroll & auto-enable per-module carousels when visible
  useEffect(() => {
    const rootEl = hubScrollRef.current;
    if (!rootEl || typeof IntersectionObserver === 'undefined') return;

    const sectionObserver = new IntersectionObserver(
      entries => {
        for (const entry of entries) {
          if (entry.target === bentoSectionRef.current) setBentoInView(entry.isIntersecting);
          if (entry.target === kitsSectionRef.current) setKitsInView(entry.isIntersecting);
        }
      },
      { root: rootEl, threshold: 0.12 },
    );
    if (bentoSectionRef.current) sectionObserver.observe(bentoSectionRef.current);
    if (kitsSectionRef.current) sectionObserver.observe(kitsSectionRef.current);

    return () => {
      sectionObserver.disconnect();
    };
  }, []);

  // Auto-cycle Agent Bento tabs 1-to-1 while scrolled into view (pauses on hover, manual selection, or reduced-motion)
  useEffect(() => {
    if (!active || !bentoInView || bentoHovered || bentoManualSelected || heroRecreateTarget) return;
    if (typeof window !== 'undefined' && window.matchMedia('(prefers-reduced-motion: reduce)').matches) return;
    const id = window.setInterval(() => {
      if (!document.hidden) {
        setAgentVariantIdx(prev => (prev + 1) % agentShowcaseVariants.length);
      }
    }, 4600);
    return () => window.clearInterval(id);
  }, [active, agentShowcaseVariants.length, bentoHovered, bentoInView, bentoManualSelected, heroRecreateTarget]);

  // Auto-rotate Section 01 Campaign Kit thumbnails while scrolled into view
  useEffect(() => {
    if (!active || !kitsInView || heroRecreateTarget) return;
    if (typeof window !== 'undefined' && window.matchMedia('(prefers-reduced-motion: reduce)').matches) return;
    const id = window.setInterval(() => {
      if (!document.hidden) setKitSlideTick(prev => prev + 1);
    }, 3600);
    return () => window.clearInterval(id);
  }, [active, heroRecreateTarget, kitsInView]);

  const nudgeCarousel = (direction: -1 | 1) => {
    const rail = carouselRailRef.current;
    if (!rail) return;
    const half = rail.scrollWidth / 2;
    carouselManualUntilRef.current = performance.now() + 700;
    if (direction < 0 && rail.scrollLeft < 420 && half > 0) {
      rail.scrollLeft += half;
    } else if (direction > 0 && half > 0 && rail.scrollLeft > half - 420) {
      rail.scrollLeft -= half;
    }
    rail.scrollBy({ left: direction * 394, behavior: 'smooth' });
  };

  useEffect(() => {
    if (category === 'campaign') setScene('ecommerce');
    else if (category === 'role') setScene('social');
    else if (category === null) setScene('all');
  }, [category]);

  const filteredScenarios = useMemo(() => {
    const list = studiosForScene(scene);
    if (scene === 'game') {
      const gameOrder: readonly ScenarioId[] = [
        'design-full-chain',
        'motion-full-chain',
        'black-friday',
        'gemini-4-neon',
      ];
      const rank = new Map(gameOrder.map((id, idx) => [id, idx]));
      return [...list].sort((a, b) => (rank.get(a.id) ?? 99) - (rank.get(b.id) ?? 99));
    }
    // Symmetrical 4-column flagship commercial row; Code Motion stays accessible via header button.
    return scene === 'all' ? list.filter(item => item.id !== 'gemini-4-neon') : list;
  }, [scene]);

  const launchScenarioOrCreate = (
    scenarioId: ScenarioId,
    opts?: { prompt?: string; isGame?: boolean; aspect?: string },
  ) => {
    if (workflowsEnabled) {
      onOpenScenario(scenarioId);
      return;
    }
    if (onCreate) {
      const isVideo =
        scenarioId === 'ai-influencer' ||
        scenarioId === 'motion-full-chain' ||
        scenarioId === 'gemini-4-neon';
      const modality = isVideo ? 'video' : 'image';
      const copy = SHORT_CARD_COPY[scenarioId];
      const fallbackPrompt = isZh
        ? `${copy.zhTitle}：${copy.descZh}`
        : `${copy.title}: ${copy.descEn}`;
      const aspect =
        opts?.aspect ??
        (scenarioId === 'ai-influencer' ? '9:16' : opts?.isGame || isVideo ? '16:9' : '3:4');
      onCreate(mediaEditorDestination(isVideo ? 'text-to-video' : 'text-to-image'), {
        modality,
        prompt: opts?.prompt?.trim() || fallbackPrompt,
        shotPreferences: { aspect },
        references: [],
      });
      return;
    }
    templatesSectionRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' });
  };

  const handleHeroStart = (overrideBrief?: string) => {
    const trimmed = (overrideBrief ?? heroUrl).trim();
    const isUrl = /(https?:\/\/|www\.)/i.test(trimmed);
    const isGameIntent = /(steam|taptap|itch\.io|opengame|game|playable|trailer|游戏|试玩|预告片|商店封面|礼包)/i.test(trimmed);
    const targetId: ScenarioId = isGameIntent
      ? /(trailer|video|预告|短片)/i.test(trimmed)
        ? 'motion-full-chain'
        : 'design-full-chain'
      : trimmed && isUrl && !/(shop|amazon|taobao|tmall|product|item|dp\/)/i.test(trimmed)
        ? 'design-full-chain'
        : 'black-friday';

    if (trimmed && workflowsEnabled) {
      const urlMatch = trimmed.match(/https?:\/\/\S+|www\.\S+/i);
      const urlPart = urlMatch ? urlMatch[0] : undefined;
      const ideaPart = urlPart ? trimmed.replace(urlPart, '').replace(/^[\s·—-]+/, '').trim() : trimmed;
      setAdsStudioSeed({
        targetScenarioId: targetId,
        url: urlPart,
        idea: ideaPart || undefined,
        isGameSeed: isGameIntent,
        sourceTemplateTitle: isGameIntent
          ? isZh
            ? 'Ads Studio 游戏宣发快速生成'
            : 'Ads Studio Game Marketing Start'
          : isZh
            ? 'Ads Studio 首页快速生成'
            : 'Ads Studio Quick Start',
        sourceTemplatePoster: isGameIntent
          ? gameMarketingArtwork.monolithCover
          : curatedAdArtwork.ambrePerfumeImg,
      });
    }
    reportAdsClick('ads_hero', 'try_prompt', {
      sceneId: targetId,
      promptEdited: Boolean(trimmed),
    });
    launchScenarioOrCreate(targetId, {
      prompt: trimmed || undefined,
      isGame: isGameIntent,
    });
  };

  const handleHeroCreateSingle = (payload: RecreateSinglePayload) => {
    const basePrompt = isZh ? payload.template.promptZh : payload.template.promptEn;
    const sizePackLine =
      payload.sizePack === 'multi-store'
        ? isZh
          ? '多尺寸套餐：全商店 4 尺寸（1024×500 / 462×174 / 1:1 / 9:16）'
          : 'Size pack: All 4 store sizes (1024×500, 462×174, 1:1, 9:16)'
        : payload.sizePack === 'multi-channel'
          ? isZh
            ? '多尺寸套餐：全渠道 3 尺寸（16:9 / 3:4 / 9:16）'
            : 'Size pack: All 3 channel ratios (16:9, 3:4, 9:16)'
          : '';
    const customLines = [
      isZh ? `品牌 / 商品：${payload.brand}` : `Brand / Product: ${payload.brand}`,
      payload.sellingPoint ? (isZh ? `核心卖点：${payload.sellingPoint}` : `Selling point: ${payload.sellingPoint}`) : '',
      payload.priceTag ? (isZh ? `价格/优惠标：${payload.priceTag}` : `Offer badge: ${payload.priceTag}`) : '',
      isZh ? `输出比例：${payload.aspect}` : `Aspect ratio: ${payload.aspect}`,
      sizePackLine,
      basePrompt,
    ].filter(Boolean).join('\n');
    setHeroRecreateTarget(null);
    if (onCreate) {
      const modality = payload.template.createModality === 'video' ? 'video' : 'image';
      const references = payload.uploadedReference ? [payload.uploadedReference] : [];
      onCreate(
        mediaEditorDestination(modality === 'video' ? 'text-to-video' : 'text-to-image'),
        {
          modality,
          prompt: customLines,
          shotPreferences: { aspect: payload.aspect },
          references,
        },
      );
      return;
    }
    if (payload.template.skillId) {
      handleSkillSelect(payload.template.skillId);
    }
  };

  const handleHeroUpgradeToKit = (scenarioId: ScenarioId, payload: RecreateSinglePayload) => {
    setAdsStudioSeed({
      targetScenarioId: scenarioId,
      brand: payload.brand,
      idea: payload.sellingPoint,
      salePrice: payload.priceTag || undefined,
      aspect: payload.aspect,
      sizePack: payload.sizePack,
      isGameSeed: payload.template.id.startsWith('game-tpl-'),
      sourceTemplateId: payload.template.id,
      sourceTemplateTitle: isZh ? payload.template.titleZh : payload.template.titleEn,
      sourceTemplatePoster: payload.template.poster,
      customProductPreview: payload.customProductPreview,
      uploadedReference: payload.uploadedReference,
    });
    setHeroRecreateTarget(null);
    onOpenScenario(scenarioId);
  };

  const openAgentVariant = (variant: (typeof agentShowcaseVariants)[number]) => {
    if (workflowsEnabled && variant.id === 'game-launch') {
      setAdsStudioSeed({
        targetScenarioId: variant.scenarioId,
        brand: 'PALE MERIDIAN',
        idea: isZh ? variant.promptZh : variant.promptEn,
        isGameSeed: true,
        sizePack: 'multi-store',
        sourceTemplateTitle: isZh ? variant.chipZh : variant.chipEn,
        sourceTemplatePoster: gameMarketingArtwork.monolithCover,
      });
    }
    launchScenarioOrCreate(variant.scenarioId, {
      prompt: isZh ? variant.promptZh : variant.promptEn,
      isGame: variant.id === 'game-launch',
    });
  };

  return (
    <div className="om-ads-hub-shell" data-skill-detail-open={Boolean(activeSkillId) || undefined}>
      <main
        ref={hubScrollRef}
        className="om-explore om-ads-framer-hub"
        data-scenario-hub=""
        data-category={category ?? 'all'}
        data-active={active ? 'true' : 'false'}
        aria-label="Ads Studio"
      >
        {/* HERO — Framer-Inspired Editorial Stack + Edge-to-Edge Showcase Strip + Floating 3-Zone Bar */}
        <header className="om-fr-hero">
          <div className="om-fr-container om-fr-hero-head">
            <h1 className="om-fr-hero-title">
              {isZh ? (
                <>
                  <span>探索、生成并精修</span>
                  <span>你的整套广告投放物料</span>
                </>
              ) : (
                <>
                  <span>Explore, generate, and refine</span>
                  <span>full-stack ad campaigns</span>
                </>
              )}
            </h1>

            <div className="om-fr-hero-actions">
              <Button
                type="button"
                size="md"
                variant="primary"
                className="om-fr-primary-cta"
                onClick={() => {
                  reportAdsClick('ads_hero', 'start_use', { sceneId: 'black-friday' });
                  launchScenarioOrCreate('black-friday');
                }}
              >
                {isZh ? '免费开始做全套' : 'Get started for free'}
              </Button>
              <Button
                type="button"
                size="md"
                variant="secondary"
                className="om-fr-secondary-cta"
                onClick={() => {
                  reportAdsClick('ads_hero', 'scroll_to_section');
                  templatesSectionRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' });
                }}
              >
                {isZh ? '浏览精选广告模板' : 'Browse ad templates'}
              </Button>
            </div>
          </div>

          {/* Seamless Infinite Carousel Strip (Hover-to-Pause · Trackpad Swipe · Prev/Next Arrows · Click to Recreate) */}
          <div
            className="om-fr-showcase-stage"
            onMouseEnter={() => { carouselPausedRef.current = true; }}
            onMouseLeave={() => { carouselPausedRef.current = false; }}
          >
            <div
              ref={carouselRailRef}
              className="om-fr-showcase-rail"
              role="region"
              aria-label={isZh ? '精选广告作品轮播' : 'Featured ad carousel'}
            >
              {[0, 1].map(loopCopy => (
                <div
                  key={loopCopy}
                  className="om-fr-showcase-group"
                  aria-hidden={loopCopy === 1 || undefined}
                >
                  {heroShowcaseStrip.map(({ template, wide }, stripIdx) => (
                    <Button
                      key={`${loopCopy}:${template.id}`}
                      variant="plain"
                      type="button"
                      tabIndex={loopCopy === 1 ? -1 : 0}
                      className={wide ? 'om-fr-showcase-card om-fr-showcase-card--wide' : 'om-fr-showcase-card'}
                      onClick={() => {
                        reportAdsClick('ads_hero', 'open_template', {
                          templateId: template.id,
                          position: stripIdx,
                          modality: template.createModality === 'video' ? 'video' : 'image',
                        });
                        setHeroRecreateTarget(template);
                      }}
                    >
                      <img
                        src={template.poster}
                        alt={isZh ? template.titleZh : template.titleEn}
                        draggable={false}
                      />
                      <span className="om-fr-showcase-meta">
                        <span className="om-fr-showcase-brand">{template.brand}</span>
                        <span className="om-fr-showcase-cta">
                          {isZh ? '做同款' : 'Recreate'}
                          <RemixIcon name="arrow-right-up-line" size={12} />
                        </span>
                      </span>
                    </Button>
                  ))}
                </div>
              ))}
            </div>

            <div className="om-fr-showcase-edge-fade om-fr-showcase-edge-fade--left" aria-hidden="true" />
            <div className="om-fr-showcase-edge-fade om-fr-showcase-edge-fade--right" aria-hidden="true" />

            <IconButton
              type="button"
              variant="secondary"
              size="md"
              className="om-fr-carousel-nav om-fr-carousel-nav--prev"
              aria-label={isZh ? '上一组作品' : 'Previous showcase'}
              icon={<RemixIcon name="arrow-left-s-line" size={18} />}
              onClick={event => {
                nudgeCarousel(-1);
                event.currentTarget.blur();
              }}
            />
            <IconButton
              type="button"
              variant="secondary"
              size="md"
              className="om-fr-carousel-nav om-fr-carousel-nav--next"
              aria-label={isZh ? '下一组作品' : 'Next showcase'}
              icon={<RemixIcon name="arrow-right-s-line" size={18} />}
              onClick={event => {
                nudgeCarousel(1);
                event.currentTarget.blur();
              }}
            />
          </div>

          {/* Dedicated 3-Zone Hairline-Divided Proof & Quick-Start Bar (Clean Separation, Zero Overlap) */}
          <div className="om-fr-container om-fr-proof-wrap">
            <div className="om-fr-proof-bar">
              <div className="om-fr-proof-cell om-fr-proof-stat">
                <strong className="om-fr-proof-num" lang="en">60+</strong>
                <p>{isZh ? '精选大牌质感广告视觉、官网首屏与短片样片，换图即用' : 'Curated editorial stills, landing pages, and ad film templates.'}</p>
              </div>

              <div className="om-fr-proof-cell om-fr-proof-stat">
                <strong className="om-fr-proof-num" lang="en">1 → 4</strong>
                <p>
                  {isZh
                    ? '电商卖货 & 游戏宣发双场景：1 份简介出全套主视觉、商店页、短片与社媒帖'
                    : 'Commerce & game launches: one brief to key visuals, store pages, films, and posts.'}
                </p>
              </div>

              <div className="om-fr-proof-cell om-fr-proof-command">
                <div className="om-fr-proof-command-inner">
                  <div className="om-fr-proof-command-top">
                    <span className="om-fr-proof-command-label">
                      {isZh ? '粘贴商品或游戏链接 / 卖点，直接生成' : 'Paste a product, game URL, or campaign brief'}
                    </span>
                  </div>

                  <div className="om-fr-proof-input-row">
                    <input
                      type="text"
                      value={heroUrl}
                      aria-label={isZh ? '输入商品或游戏链接与卖点' : 'URL or campaign brief'}
                      placeholder={
                        isZh
                          ? 'https://brand.com 或 Steam / TapTap 链接，或输入核心卖点…'
                          : 'https://brand.com, Steam / TapTap URL, or campaign brief…'
                      }
                      onChange={event => setHeroUrl(event.target.value)}
                      onKeyDown={event => {
                        if (event.key === 'Enter') {
                          event.preventDefault();
                          handleHeroStart();
                        }
                      }}
                    />
                    <Button
                      type="button"
                      size="sm"
                      variant="primary"
                      onClick={() => handleHeroStart()}
                    >
                      {isZh ? '立即生成' : 'Generate'}
                    </Button>
                  </div>

                  <div className="om-fr-proof-samples" role="group" aria-label={isZh ? '一键示例' : 'Quick examples'}>
                    <span className="om-fr-proof-samples-label">{isZh ? '试试：' : 'Try:'}</span>
                    <Button
                      type="button"
                      variant="plain"
                      className="om-fr-proof-sample-chip"
                      onClick={() =>
                        handleHeroStart(
                          isZh
                            ? 'SOLIS 鎏金多肽精华礼盒，买正装赠中样限时 8 折，暖米洞石大牌光影'
                            : 'SOLIS Glow Peptide Serum Duo, 20% off launch bundle in sunlit travertine',
                        )
                      }
                    >
                      {isZh ? '电商护肤全案' : 'Beauty DTC Kit'}
                    </Button>
                    <Button
                      type="button"
                      variant="plain"
                      className="om-fr-proof-sample-chip"
                      onClick={() =>
                        handleHeroStart(
                          isZh
                            ? 'PALE MERIDIAN 游戏上架全套：1024×500/462×174 商店封面、实机截图与预告片'
                            : 'PALE MERIDIAN game launch kit: all store cover ratios, gameplay shots & trailer',
                        )
                      }
                    >
                      {isZh ? '游戏上架全套' : 'Game Launch Kit'}
                    </Button>
                    <Button
                      type="button"
                      variant="plain"
                      className="om-fr-proof-sample-chip"
                      onClick={() =>
                        handleHeroStart(
                          isZh
                            ? 'KITEFALL 15s 竖屏买量预告片：御风女剑士浮空岛 3 秒动作钩子 + 试玩引导'
                            : 'KITEFALL 15s vertical game trailer: 3s gliding action hook + playable CTA',
                        )
                      }
                    >
                      {isZh ? '15s 游戏买量片' : '15s Game Trailer'}
                    </Button>
                  </div>
                </div>
              </div>
            </div>
          </div>
        </header>

        <div className="om-fr-container om-fr-sections">
          {deferredP2 && (
            <div className="om-scenario-runs-empty" role="status" data-deferred-p2="true">
              <PanelEmptyState
                icon="route-line"
                message={t('Workflows are coming in Phase 2.')}
                description={t('Scenario workflows are scheduled for Phase 2 in OpenMotion Cloud.')}
              />
            </div>
          )}

          {/* AGENT BENTO SHOWCASE — Scroll-Linked Multi-Stage Auto-Carousel + Sticky Right Agent Rail */}
          <section
            ref={bentoSectionRef}
            className="om-fr-section"
            aria-labelledby="om-ads-bento-heading"
          >
            <div className="om-fr-section-head">
              <div>
                <h2 id="om-ads-bento-heading" className="om-fr-section-title">
                  {isZh ? (
                    <>
                      <span>更快出创意，更像大牌，</span>
                      <span>而且每一张都能随时改</span>
                    </>
                  ) : (
                    <>
                      <span>Faster campaigns. Better visuals.</span>
                      <span>Still yours to refine.</span>
                    </>
                  )}
                </h2>
              </div>
              <Button
                type="button"
                size="sm"
                variant="secondary"
                className="om-fr-secondary-cta"
                onClick={() => openAgentVariant(activeAgentVariant)}
              >
                {isZh ? '用 AI 开始创作' : 'Design with AI'}
              </Button>
            </div>

            <div
              className="om-fr-agent-bento"
              onMouseEnter={() => setBentoHovered(true)}
              onMouseLeave={() => setBentoHovered(false)}
            >
              {/* Left Column: Single Focused Stage Synced 1-to-1 With Right Tabs & Bottom Dots */}
              {(() => {
                const variant = activeAgentVariant;
                return (
                  <div
                    data-active="true"
                    className="om-fr-bento-stage om-fr-bento-stage--single"
                    onClick={() => openAgentVariant(variant)}
                    role="button"
                    tabIndex={0}
                    onKeyDown={event => {
                      if (event.key === 'Enter' || event.key === ' ') {
                        event.preventDefault();
                        openAgentVariant(variant);
                      }
                    }}
                  >
                    <div key={`${variant.id}-stack`} className="om-fr-bento-stack" aria-hidden="true">
                      {variant.cards.map((card, idx) => (
                        <figure
                          key={`${variant.id}-${idx}`}
                          className="om-fr-bento-layer"
                          data-layer={idx}
                        >
                          <img src={card.img} alt="" draggable={false} />
                          <figcaption>{isZh ? card.labelZh : card.labelEn}</figcaption>
                        </figure>
                      ))}
                    </div>

                    <div className="om-fr-bento-stage-foot">
                      <div key={`${variant.id}-caption`} className="om-fr-bento-caption">
                        <span className="om-fr-bento-eyebrow">
                          {variant.indexLabel} · {isZh ? variant.chipZh : variant.chipEn}
                        </span>
                        <h3>{isZh ? variant.stageTitleZh : variant.stageTitleEn}</h3>
                        <p>{isZh ? variant.stageDescZh : variant.stageDescEn}</p>
                      </div>

                      <div
                        className="om-fr-stage-dots"
                        role="group"
                        aria-label={isZh ? '切换演示方向' : 'Switch preview direction'}
                        onClick={event => event.stopPropagation()}
                      >
                        {agentShowcaseVariants.map((item, dotIdx) => (
                          <Button
                            key={item.id}
                            variant="plain"
                            type="button"
                            className="om-fr-stage-dot"
                            aria-pressed={agentVariantIdx === dotIdx}
                            aria-label={isZh ? item.tagZh : item.tagEn}
                            onClick={() => {
                              setAgentVariantIdx(dotIdx);
                              setBentoManualSelected(true);
                            }}
                          />
                        ))}
                      </div>
                    </div>
                  </div>
                );
              })()}

              {/* Right Agent Panel (Direct In-Place 1-to-1 Tab Switcher) */}
              <aside className="om-fr-agent-rail" aria-label={isZh ? 'AI 方案推演演示' : 'AI agent demo'}>
                <div key={`${activeAgentVariant.id}-bubble`} className="om-fr-agent-bubble">
                  <span className="om-fr-agent-context-chip">
                    {isZh ? activeAgentVariant.chipZh : activeAgentVariant.chipEn}
                  </span>
                  <span className="om-fr-agent-bubble-text">
                    {isZh ? activeAgentVariant.promptZh : activeAgentVariant.promptEn}
                  </span>
                </div>

                <div key={`${activeAgentVariant.id}-reply`} className="om-fr-agent-reply">
                  <span className="om-fr-agent-thinking">
                    {isZh ? '已完成 3 组视觉推演…' : 'Generated 3 directions…'}
                  </span>
                  <p>{isZh ? activeAgentVariant.replyZh : activeAgentVariant.replyEn}</p>
                </div>

                <div
                  className="om-fr-agent-switches"
                  role="tablist"
                  aria-label={isZh ? '切换演示方向' : 'Switch preview direction'}
                >
                  {agentShowcaseVariants.map((variant, idx) => (
                    <Button
                      key={variant.id}
                      variant="plain"
                      type="button"
                      role="tab"
                      aria-selected={agentVariantIdx === idx}
                      className="om-fr-agent-switch-btn"
                      onClick={() => {
                        setAgentVariantIdx(idx);
                        setBentoManualSelected(true);
                      }}
                      onKeyDown={event => {
                        if (event.key === 'ArrowDown' || event.key === 'ArrowRight') {
                          event.preventDefault();
                          setAgentVariantIdx((idx + 1) % agentShowcaseVariants.length);
                          setBentoManualSelected(true);
                        } else if (event.key === 'ArrowUp' || event.key === 'ArrowLeft') {
                          event.preventDefault();
                          setAgentVariantIdx((idx - 1 + agentShowcaseVariants.length) % agentShowcaseVariants.length);
                          setBentoManualSelected(true);
                        }
                      }}
                    >
                      <span className="om-fr-agent-switch-label">
                        <span className="om-fr-agent-switch-index">{variant.indexLabel}</span>
                        <span>{isZh ? variant.tagZh : variant.tagEn}</span>
                      </span>
                      <RemixIcon name="arrow-right-line" size={13} className="om-fr-agent-switch-arrow" />
                    </Button>
                  ))}
                </div>

                <div className="om-fr-agent-composer">
                  <input
                    type="text"
                    value={agentFollowUp}
                    aria-label={isZh ? '输入你的商品或修改需求' : 'Add follow up'}
                    placeholder={isZh ? '输入你的商品或继续调整风格…' : 'Add follow up…'}
                    onChange={event => setAgentFollowUp(event.target.value)}
                    onKeyDown={event => {
                      if (event.key === 'Enter') {
                        event.preventDefault();
                        handleHeroStart(agentFollowUp || (isZh ? activeAgentVariant.promptZh : activeAgentVariant.promptEn));
                      }
                    }}
                  />
                  <div className="om-fr-agent-composer-foot">
                    <span className="om-fr-agent-model" lang="en">OpenDesign Agent</span>
                    <Button
                      variant="plain"
                      type="button"
                      className="om-fr-agent-send"
                      aria-label={isZh ? '立即生成' : 'Send'}
                      onClick={() =>
                        handleHeroStart(agentFollowUp || (isZh ? activeAgentVariant.promptZh : activeAgentVariant.promptEn))
                      }
                    >
                      <RemixIcon name="arrow-up-line" size={14} />
                    </Button>
                  </div>
                </div>
              </aside>
            </div>
          </section>

          {/* SECTION 01 — Borderless Matte 4-Column Campaign Kits (Auto-Cycling Multi-Asset Previews When in View) */}
          <section
            ref={kitsSectionRef}
            className="om-fr-section"
            aria-labelledby="om-ads-kits-heading"
          >
            <div className="om-fr-section-head">
              <div>
                <h2 id="om-ads-kits-heading" className="om-fr-section-title">
                  {isZh ? '商家与游戏团队用 Ads Studio 批量打造什么' : 'What teams create with Ads Studio'}
                </h2>
                <p className="om-fr-section-sub">
                  {isZh
                    ? '按商业投放与游戏宣发目标打包的旗舰全案，3 步引导一次交付可投放物料'
                    : 'Guided campaign kits built to ship multi-format commercial & game launch assets in minutes.'}
                </p>
              </div>
              <Button
                type="button"
                size="sm"
                variant="secondary"
                className="om-fr-secondary-cta"
                icon={<RemixIcon name="code-s-slash-line" size={14} />}
                onClick={() => {
                  reportAdsClick('ads_kits', 'open_scene', { sceneId: 'gemini-4-neon' });
                  launchScenarioOrCreate('gemini-4-neon');
                }}
              >
                <span>{isZh ? '交互代码动效套件' : 'Code Motion Kit'}</span>
                <RemixIcon name="arrow-right-line" size={14} />
              </Button>
            </div>

            <nav className="om-design-scene-tabs" aria-label={t('Workflow categories')}>
              {studioScenes.map(item => {
                const activeTab = scene === item.id;
                return (
                  <Button
                    key={item.id}
                    type="button"
                    size="sm"
                    variant="plain"
                    className="om-nav-item"
                    aria-current={activeTab ? 'page' : undefined}
                    onClick={() => {
                      setScene(item.id);
                      reportAdsClick('ads_kits', 'category_select', { filter: item.id });
                      onCategory(item.id === 'ecommerce' ? 'campaign' : item.id === 'social' ? 'role' : null);
                    }}
                  >
                    {isZh ? item.zhLabel : t(item.label)}
                  </Button>
                );
              })}
            </nav>

            {/* Pure-Outline Transparent Grid Frame (Framer Marketers Style: Clean Header Top -> Large Auto-Cycling Visual Below) */}
            <div className="om-fr-hairline-grid" data-cols={filteredScenarios.length}>
              {filteredScenarios.map((scenario, cellIdx) => {
                const copy = SHORT_CARD_COPY[scenario.id];
                const gameCopy = scene === 'game' ? GAME_CARD_COPY[scenario.id] : undefined;
                const frames = gameCopy ? gameCopy.covers : kitCarouselCovers[scenario.id];
                const frameIdx = frames && frames.length > 0
                  ? (kitsHoveredId === scenario.id ? 0 : (kitSlideTick + cellIdx) % frames.length)
                  : 0;
                const coverSrc = frames?.[frameIdx] ?? scenarioCover(scenario.id);
                const cardTitle = gameCopy
                  ? isZh
                    ? gameCopy.zhTitle
                    : gameCopy.title
                  : isZh
                    ? copy.zhTitle
                    : copy.title;
                const parts = gameCopy
                  ? isZh
                    ? gameCopy.zhParts
                    : gameCopy.parts
                  : isZh
                    ? copy.zhParts
                    : copy.parts;
                const launchKit = () => {
                  if (workflowsEnabled && gameCopy) {
                    setAdsStudioSeed({
                      targetScenarioId: scenario.id,
                      brand: gameCopy.seedBrand,
                      idea: isZh ? gameCopy.seedIdeaZh : gameCopy.seedIdeaEn,
                      isGameSeed: true,
                      sizePack: 'multi-store',
                      sourceTemplateTitle: cardTitle,
                      sourceTemplatePoster: coverSrc,
                    });
                  }
                  reportAdsClick('ads_kits', 'open_scene', { sceneId: scenario.id, position: cellIdx });
                  launchScenarioOrCreate(scenario.id, {
                    prompt: gameCopy ? (isZh ? gameCopy.seedIdeaZh : gameCopy.seedIdeaEn) : undefined,
                    isGame: Boolean(gameCopy),
                  });
                };
                return (
                  <article
                    key={`${scene}:${scenario.id}`}
                    className="om-fr-hairline-cell"
                    data-scenario-card={scenario.id}
                    onMouseEnter={() => setKitsHoveredId(scenario.id)}
                    onMouseLeave={() => setKitsHoveredId(null)}
                    onClick={launchKit}
                  >
                    <div className="om-fr-cell-head">
                      <Button
                        type="button"
                        variant="plain"
                        className="om-ads-tpl-title-btn"
                        onClick={event => {
                          event.stopPropagation();
                          launchKit();
                        }}
                      >
                        <h3>{cardTitle}</h3>
                      </Button>
                      <span className="om-fr-cell-enter" aria-hidden="true">
                        <RemixIcon name="arrow-right-up-line" size={15} />
                      </span>
                    </div>

                    <div className="om-fr-cell-media">
                      {coverSrc ? (
                        <img
                          key={coverSrc}
                          src={coverSrc}
                          alt=""
                          className="om-fr-cell-img-fade"
                          decoding="async"
                          draggable={false}
                        />
                      ) : (
                        <CoverPlaceholder fill />
                      )}
                      {frames && frames.length > 1 && (
                        <span className="om-fr-cell-dots" aria-hidden="true">
                          {frames.map((_, dotIdx) => (
                            <i key={dotIdx} data-active={dotIdx === frameIdx || undefined} />
                          ))}
                        </span>
                      )}
                    </div>

                    <p className="om-fr-cell-parts">{parts.join(' · ')}</p>
                  </article>
                );
              })}
            </div>
          </section>

          {/* SECTION 02 — 110+ Curated Commercial Templates */}
          <section
            ref={templatesSectionRef}
            className="om-fr-section"
            aria-labelledby="om-ads-templates-heading"
          >
            <div className="om-fr-section-head">
              <div>
                <h2 id="om-ads-templates-heading" className="om-fr-section-title">
                  {isZh ? '按营销场景挑模板，单张快试或扩全套' : 'Ad templates by stage — try one or build the kit'}
                </h2>
                <p className="om-fr-section-sub">
                  {isZh
                    ? '先选一张顺眼的卖货样片 10 秒换图做同款，满意再一键扩展为同系列整套物料'
                    : 'Pick a proven creative to swap in your product in seconds, or expand it into a full cohesive campaign kit.'}
                </p>
              </div>
            </div>

            <AdsTemplateCollection
              root={hubScrollRef}
              active={active && !activeSkillId}
              activeSkillId={activeSkillId}
              defaultTab={scene === 'game' ? 'game' : 'all'}
              onSelectSkill={id => handleSkillSelect(activeSkillId === id ? null : id)}
              onOpenScenario={workflowsEnabled ? id => onOpenScenario(id) : undefined}
              onCreate={onCreate}
            />
          </section>

          {/* CLOSING CTA — Framer-Style Centered Bottom Prompt */}
          <section className="om-fr-closing" aria-label={isZh ? '立即开始' : 'Get started'}>
            <h2 className="om-fr-closing-title">
              {isZh ? '下一套爆款物料，从这里开始' : 'Your next campaign starts here'}
            </h2>
            <p className="om-fr-closing-sub">
              {isZh
                ? '粘贴商品或游戏链接，或输入一句核心卖点，3 分钟内产出整套可投放视觉、商店封面与视频素材。'
                : 'Paste a store or game link—or a brief—to generate studio visuals, store covers, landing pages, and ad clips in minutes.'}
            </p>
            <div className="om-fr-closing-bar">
              <input
                type="text"
                value={heroUrl}
                aria-label={isZh ? '输入商品或游戏链接与卖点' : 'Product or game URL or brief'}
                placeholder={
                  isZh
                    ? '粘贴 Shopify / Amazon / Steam / TapTap 链接，或输入品牌/游戏卖点…'
                    : 'Paste a store, Steam, or TapTap URL, or describe your campaign…'
                }
                onChange={event => setHeroUrl(event.target.value)}
                onKeyDown={event => {
                  if (event.key === 'Enter') {
                    event.preventDefault();
                    handleHeroStart();
                  }
                }}
              />
              <Button
                type="button"
                size="md"
                variant="primary"
                className="om-fr-primary-cta"
                onClick={() => handleHeroStart()}
              >
                {isZh ? '立即开始生成' : 'Start generating'}
              </Button>
            </div>
          </section>
        </div>
      </main>

      {heroRecreateTarget && (
        <AdsTemplateRecreateDialog
          template={heroRecreateTarget}
          onClose={() => setHeroRecreateTarget(null)}
          onCreateSingle={handleHeroCreateSingle}
          onUpgradeToKit={workflowsEnabled ? handleHeroUpgradeToKit : undefined}
          onOpenSkill={handleSkillSelect}
        />
      )}

      {activeSkillId && (
        <Suspense fallback={null}>
          <LazySkillsPage
            detailOnly
            studio={activeSkillStudio}
            skillId={activeSkillId}
            onSkillChange={handleSkillSelect}
            onCreate={onCreate}
            briefs={skillBriefs}
            hasProject={hasProject}
          />
        </Suspense>
      )}
    </div>
  );
}
