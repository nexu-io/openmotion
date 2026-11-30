// @vitest-environment happy-dom
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { scenarioCategories, scenarioDefinitions, type ScenarioId } from '../../../shared/scenarios';
import { I18nProvider } from '../i18n/I18n';
import { CreativeNavigation, type CreativeNavigationProps } from './CreativeNavigation';
import { selectMegaMenuRecentRuns } from './ScenarioMegaMenu';
import { setCloudFeatureOverridesForTest } from '../utils/cloudFeatures';

vi.mock('./tracking', () => ({ trackMotion: vi.fn() }));
globalThis.IS_REACT_ACT_ENVIRONMENT = true;

let root: Root | undefined;
let container: HTMLDivElement;

beforeEach(() => {
  container = document.createElement('div');
  document.body.append(container);
  root = createRoot(container);
  vi.stubGlobal(
    'fetch',
    vi.fn(async (input: string, init?: RequestInit) => {
      if (input.includes('/motion-api/phase1/call') && init?.method === 'POST') {
        const body = JSON.parse(String(init.body));
        if (body?.arguments?.action === 'scenario' && body?.arguments?.scenario?.command === 'list') {
          return Response.json({
            runs: [
              {
                id: '11111111-1111-1111-1111-111111111111',
                scenarioId: 'black-friday',
                title: 'Holiday Tote Campaign',
                createdAt: 1000,
                updatedAt: 2000,
                archivedAt: null,
                revision: 2,
                activeStepId: 'product-images',
                poolCount: 3,
                doneSteps: 1,
                pendingJobs: 0,
              },
            ],
            nextOffset: null,
          });
        }
      }
      return Response.json({ models: [], status: { providers: [] } });
    }),
  );
});

afterEach(() => {
  act(() => root?.unmount());
  root = undefined;
  container.remove();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

function baseProps(overrides: Partial<CreativeNavigationProps> = {}): CreativeNavigationProps {
  return {
    onChooseStudio: vi.fn(),
    specialty: null,
    destination: null,
    motionActive: false,
    onNavigate: vi.fn(),
    currentPage: 'explore',
    onOpenPage: vi.fn(),
    trackingPage: 'explore',
    scenarioActive: null,
    onOpenScenario: vi.fn(),
    onOpenScenarioHub: vi.fn(),
    ...overrides,
  };
}

async function renderNav(overrides: Partial<CreativeNavigationProps> = {}) {
  const props = baseProps(overrides);
  await act(async () => {
    root!.render(
      <I18nProvider initialLocale="en">
        <div data-motion-studio="">
          <CreativeNavigation {...props} />
        </div>
      </I18nProvider>,
    );
  });
  return props;
}

it('omits the Workflows top-nav tab and places Image directly after Explore', async () => {
  await renderNav();
  const slots = [...container.querySelectorAll<HTMLElement>('.om-creative-strip > [data-nav-slot]')];
  const labels = slots.map(slot => {
    const btn = slot.querySelector<HTMLButtonElement>('button:not([aria-expanded])');
    return btn?.getAttribute('aria-label') ?? btn?.textContent?.trim();
  });
  expect(labels[0]).toBe('Explore');
  expect(labels[1]).toBe('Image');
  expect(labels).not.toContain('Workflows');
});

it('sets aria-current="page" on Ads Studio for hub and active scenario routes', async () => {
  await renderNav({ currentPage: null, scenarioActive: 'hub' });
  const adsBtn = container.querySelector<HTMLButtonElement>('button[aria-label="Ads Studio"]')!;
  expect(adsBtn.getAttribute('aria-current')).toBe('page');

  await renderNav({ currentPage: null, scenarioActive: 'ai-influencer' as ScenarioId });
  expect(container.querySelector<HTMLButtonElement>('button[aria-label="Ads Studio"]')?.getAttribute('aria-current')).toBe('page');
});

it('renders Ads Studio with its dedicated icon first under More Studio and hides Marketing Studio from nav', async () => {
  vi.stubGlobal('ResizeObserver', class { observe() {} disconnect() {} });
  vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockImplementation(() =>
    ({ width: 100, height: 32, top: 0, left: 0, right: 100, bottom: 32, x: 0, y: 0, toJSON: () => ({}) }) as DOMRect);
  Object.defineProperty(HTMLElement.prototype, 'clientWidth', {
    configurable: true,
    get() { return this.classList?.contains('om-creative-navigation') ? 5000 : 0; },
  });
  try {
    const props = await renderNav();
    const moreBtn = [...container.querySelectorAll<HTMLButtonElement>('button')].find(btn => btn.textContent?.trim() === 'More Studio')!;
    await act(async () => moreBtn.click());
    const moreStudios = document.querySelector<HTMLElement>('.om-nav-more-studios')!;
    expect(moreStudios).not.toBeNull();
    const studioButtons = [...moreStudios.querySelectorAll<HTMLButtonElement>('button')];
    const studioLabels = studioButtons.map(btn => btn.getAttribute('aria-label'));
    expect(studioLabels[0]).toBe('Ads Studio');
    expect(studioLabels).not.toContain('Marketing Studio');
    expect(studioButtons[0].querySelector('svg')?.dataset.remixIcon).toBe('ads-studio-line');
    await act(async () => studioButtons[0].click());
    expect(props.onChooseStudio).toHaveBeenCalledWith(expect.objectContaining({ id: 'ads', title: 'Ads Studio' }));
  } finally {
    Reflect.deleteProperty(HTMLElement.prototype, 'clientWidth');
  }
});

it('deduplicates recent runs per sub-workflow and caps the mega-menu recent strip to 2 items with overflow count', () => {
  const mk = (id: string, scenarioId: ScenarioId, title: string, updatedAt: number, archivedAt: number | null = null) => ({
    id,
    scenarioId,
    title,
    createdAt: updatedAt - 1000,
    updatedAt,
    archivedAt,
    revision: 1,
    activeStepId: 'brief',
    poolCount: 0,
    doneSteps: 0,
    pendingJobs: 0,
  });

  const { visible, hiddenCount } = selectMegaMenuRecentRuns([
    mk('r1', 'black-friday', 'Black Friday Latest', 5000),
    mk('r2', 'black-friday', 'Black Friday Older Duplicate', 4500),
    mk('r3', 'motion-full-chain', 'Motion Film Draft', 4000),
    mk('r4', 'design-full-chain', 'Landing Page Draft', 3500),
    mk('r5', 'ai-influencer', 'Creator Episode', 3000),
    mk('r6', 'gemini-4-neon', 'Archived Neon', 2500, 2600),
  ]);

  expect(visible.map(r => r.id)).toEqual(['r1', 'r3']);
  expect(hiddenCount).toBe(3);
});

function studioSlotLabels() {
  const slots = [...container.querySelectorAll<HTMLElement>('.om-creative-strip > [data-nav-slot]')];
  const start = slots.findIndex(slot => slot.hasAttribute('data-studio-start'));
  return slots.slice(start).map(slot => slot.querySelector<HTMLButtonElement>('button')?.getAttribute('aria-label'));
}

it('leads the studio group with Game Studio then Motion Studio and keeps every other studio after them', async () => {
  await renderNav();
  const labels = studioSlotLabels();
  expect(labels.slice(0, 3)).toEqual(['Game Studio', 'Motion Studio', 'Design Studio']);
  expect(labels.filter(label => label === 'Game Studio' || label === 'Motion Studio')).toHaveLength(2);
  expect(labels).toContain('Cinema Studio');
});

it('leads with Motion Studio when Game Studio is turned off for the runtime', async () => {
  setCloudFeatureOverridesForTest({ gameStudio: false });
  try {
    await renderNav();
    const labels = studioSlotLabels();
    expect(labels.slice(0, 2)).toEqual(['Motion Studio', 'Design Studio']);
    expect(labels).not.toContain('Game Studio');
  } finally {
    setCloudFeatureOverridesForTest(null);
  }
});

it('keeps Game, Motion and Design in the wide primary row and moves Cinema Studio under More Studio', async () => {
  vi.stubGlobal('ResizeObserver', class { observe() {} disconnect() {} });
  vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockImplementation(() =>
    ({ width: 100, height: 32, top: 0, left: 0, right: 100, bottom: 32, x: 0, y: 0, toJSON: () => ({}) }) as DOMRect);
  Object.defineProperty(HTMLElement.prototype, 'clientWidth', {
    configurable: true,
    get() { return this.classList?.contains('om-creative-navigation') ? 5000 : 0; },
  });
  try {
    await renderNav();
    const slots = [...container.querySelectorAll<HTMLElement>('.om-creative-strip > [data-nav-slot]')];
    const start = slots.findIndex(slot => slot.hasAttribute('data-studio-start'));
    const label = (slot: HTMLElement) => slot.querySelector<HTMLButtonElement>('button')?.getAttribute('aria-label');
    const studios = slots.slice(start);
    // Every non-studio destination fits; the studio group is capped at three in the primary row.
    expect(slots.slice(0, start).every(slot => !slot.hasAttribute('data-stowed'))).toBe(true);
    expect(studios.filter(slot => !slot.hasAttribute('data-stowed')).map(label)).toEqual(['Game Studio', 'Motion Studio', 'Design Studio']);
    expect(studios.filter(slot => slot.hasAttribute('data-stowed')).map(label)[0]).toBe('Ads Studio');
    expect(studios.find(slot => label(slot) === 'Cinema Studio')?.hasAttribute('data-stowed')).toBe(true);
  } finally {
    Reflect.deleteProperty(HTMLElement.prototype, 'clientWidth');
  }
});
