import seedanceHeroArt from './model-hubs/seedance-2-5/hero.webp';
import planetPosterArt from './black-friday-modal/magi2-planet-poster.webp';
import reelsArt from './scene-art/multi-clips-to-reels.webp';
import growthArt from './bf-upgrade-background.webp';

/**
 * First-run prompt help for the Motion Studio composer. Mirrors the OpenGame studio starters
 * (nexu-io/opengame#638): four featured cards under the composer plus an independent
 * ten-prompt pool for "Random inspiration" and the rotating placeholder. The pool never repeats a card prompt.
 */
export interface MotionPromptStarter {
  id: string;
  label: string;
  hint: string;
  prompt: string;
  coverUrl: string;
}

type Copy = { label: string; hint: string; prompt: string };
interface LocalizedStarter { id: string; coverUrl: string; en: Copy; zh: Copy }

const FEATURED: readonly LocalizedStarter[] = [
  {
    id: 'motion-featured-launch',
    coverUrl: seedanceHeroArt,
    en: {
      label: 'Flagship launch film',
      hint: '15s dark luxury · beat sync',
      prompt: 'Create a 15-second flagship product launch motion film with dramatic rim lighting, beat-synced headline reveals, and a signature logo outro.',
    },
    zh: {
      label: '旗舰新品发布片',
      hint: '15s 暗调大片 · 卡点揭晓',
      prompt: '做一支 15 秒旗舰新品发布动效大片，电影级轮廓光、节奏卡点大字揭晓与极具记忆点的品牌 Logo 定格。',
    },
  },
  {
    id: 'motion-featured-3d-planet',
    coverUrl: planetPosterArt,
    en: {
      label: '3D sci-fi brand sting',
      hint: '8s orbital reveal · 4K look',
      prompt: 'Create an 8-second 3D orbital brand intro with luminous planetary light sweeps, crisp glassmorphic typography, and smooth camera pull-back.',
    },
    zh: {
      label: '3D 科幻品牌片头',
      hint: '8s 星球光效 · 电影运镜',
      prompt: '做一段 8 秒 3D 科幻星球光效品牌片头，流光扫过、毛玻璃立体标题浮现与丝滑拉远运镜。',
    },
  },
  {
    id: 'motion-featured-reel',
    coverUrl: reelsArt,
    en: {
      label: 'Viral social promo',
      hint: '12s vertical · fast cuts',
      prompt: 'Make a 12-second high-energy vertical promo reel with kinetic captions, elastic UI card pop-ins, and a punchy call-to-action end frame.',
    },
    zh: {
      label: '爆款社媒推广短片',
      hint: '12s 竖屏 · 弹性卡片快切',
      prompt: '做一支 12 秒高转化竖屏社媒推广短片，动态字幕卡点、弹性功能卡片弹出与强引导结尾 CTA。',
    },
  },
  {
    id: 'motion-featured-metrics',
    coverUrl: growthArt,
    en: {
      label: 'Growth story charts',
      hint: '12s animated KPIs · clean',
      prompt: 'Create a 12-second animated growth story where revenue bars and trend curves rise on beat with glowing milestone badges popping into view.',
    },
    zh: {
      label: '数据增长故事动效',
      hint: '12s 曲线生长 · 里程碑弹出',
      prompt: '做一段 12 秒业绩增长可视化动效，柱状图与曲线随节拍跃升并弹出关键里程碑数字徽章。',
    },
  },
];

const INSPIRATIONS = {
  zh: [
    '做一段 10 秒快节奏动态排版开场动画，黑白高对比大字斜切入场配清脆节拍感。',
    '做一个 3D 悬浮手机应用亮点展示，3 个核心界面卡片依次弹出并高亮微交互。',
    '做一支 15 秒电商大促倒计时横幅动效，数字翻牌跳动、金属质感流光扫过。',
    '做一段 8 秒极简科技感 Logo 线条描绘动画，几何图形汇聚成完整品牌标识。',
    '做一支 12 秒播客/音频节目波形可视化短片，声波随节奏跃动并同步滚动金句字幕。',
    '做一段 10 秒产品功能对比分屏动效：左侧旧流程卡顿，右侧一键自动化丝滑完成。',
    '做一支 15 秒咖啡品牌生活方式氛围短片，柔和胶片颗粒、手写体标题与暖色淡入淡出。',
    '做一段 10 秒开发者工具代码演示动效，终端命令逐行敲入后瞬间展开可视化界面。',
    '做一支 12 秒年度荣誉榜单揭晓动画，前三名卡片带聚光灯和微粒子依次翻牌亮相。',
    '做一段 8 秒赛博霓虹故障风转场片头，适合游戏直播或科技频道开场。',
  ],
  en: [
    'Make a 10-second punchy kinetic typography opener with high-contrast monochrome headlines and diagonal beat wipes.',
    'Build a 3D floating smartphone feature showcase where 3 crisp UI cards fan out with spring physics.',
    'Create a 15-second flash-sale countdown banner animation with flipping numerals and metallic sheen sweeps.',
    'Make an 8-second minimalist geometric line-art logo sting that snaps into a glowing brand mark.',
    'Create a 12-second podcast audiogram video with reactive neon waveforms and synced highlight captions.',
    'Make a 10-second split-screen before-and-after workflow motion clip comparing manual steps vs one-click automation.',
    'Create a 15-second warm lifestyle coffee brand reel with soft film grain, editorial serif titles, and gentle fades.',
    'Make a 10-second developer tool demo animation where terminal commands type out and morph into a live UI preview.',
    'Create a 12-second top-3 leaderboard reveal with spotlight sweeps, subtle particles, and card flips.',
    'Make an 8-second cyber glitch intro sting tailored for gaming streams or tech YouTube channels.',
  ],
} as const;

const isChinese = (locale?: string) => (locale ?? '').toLowerCase().startsWith('zh');

export function getMotionPromptStarters(locale?: string): MotionPromptStarter[] {
  const zh = isChinese(locale);
  return FEATURED.map(item => ({ id: item.id, coverUrl: item.coverUrl, ...(zh ? item.zh : item.en) }));
}

export function getMotionRandomInspirations(locale?: string): readonly string[] {
  return isChinese(locale) ? INSPIRATIONS.zh : INSPIRATIONS.en;
}

/** Picks a pool prompt that differs from the current text and the previous pick whenever the pool allows. */
export function pickNextRandomInspiration(pool: readonly string[], currentText: string, lastPrompt?: string | null): string | null {
  if (!pool.length) return null;
  const current = currentText.trim();
  const candidates = pool.filter(item => item.trim() !== current && item !== lastPrompt);
  const available = candidates.length ? candidates : pool;
  return available[Math.floor(Math.random() * available.length)] ?? available[0] ?? null;
}
