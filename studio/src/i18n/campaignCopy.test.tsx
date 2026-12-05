// @vitest-environment happy-dom
import { act } from 'react';
import { createRoot } from 'react-dom/client';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { BLACK_FRIDAY_HERO_STARTS_AT } from '../motion/campaignAttribution';
import { BlackFridayTopBanner } from '../motion/BlackFridayTopBanner';
import { ExploreBlackFridayHero } from '../motion/ExploreBlackFridayHero';
import { MAGI2_MODAL_COUNTDOWN_CONTEXT, resolveMagi2ModalCopy } from '../motion/magi2LaunchModalConfig';
import { PricingEntry } from '../motion/PricingEntry';
import assetsUi from './assets-ui.json';
import campaignUi from './campaign-ui.json';
import entitlementUi from './entitlement-ui.json';
import { I18nProvider } from './I18n';
import { languages, translate } from './messages';
import modelHubUi from './model-hub-ui.json';

vi.mock('../motion/tracking', () => ({ trackMotion: vi.fn(async () => 'queued') }));
vi.mock('../motion/AccountSettings', () => ({ useAccountSummary: () => ({ account: null, error: false }) }));
globalThis.IS_REACT_ACT_ENVIRONMENT = true;

const blackFridayWording = /black[\s-]?friday|黑五|黑色星期五|黑色周五|ブラックフライデー|ブラフラ|블랙\s?프라이데이|블프|ч[её]рн\p{L}*\s+пятниц|viernes\s+negro|vendredi\s+noir|sexta(?:-feira)?\s+negra|venerd[ìi]\s+nero|(?:efsane|kara|muhteşem|şahane)\s+cuma/iu;

/** These name the theme of the video template collection, not the running campaign. */
const templateKeys = new Set(['Black Friday promo templates · Ready to use']);

/** The modules that hold campaign copy. Every message in them is checked, so new campaign copy is covered too. */
const campaignModules: Record<string, Record<string, Record<string, unknown>>> = {
  'campaign-ui.json': campaignUi,
  'assets-ui.json': assetsUi,
  'entitlement-ui.json': entitlementUi,
  'model-hub-ui.json': modelHubUi,
};

describe('year-end campaign copy', () => {
  afterEach(() => vi.useRealTimers());

  it.each(languages.map(language => language.locale))('has no Black Friday wording in the %s campaign messages', locale => {
    const offending: string[] = [];
    for (const [file, dictionaries] of Object.entries(campaignModules)) {
      for (const source of Object.keys(dictionaries['zh-CN'])) {
        if (templateKeys.has(source)) continue;
        // English has no dictionary: the source message is the copy.
        const shown = locale === 'en' ? source : JSON.stringify(dictionaries[locale]?.[source] ?? '');
        if (blackFridayWording.test(shown)) offending.push(`${file}: ${source} => ${shown}`);
      }
    }
    for (const arm of ['image_unlimited', 'annual_discount', 'magi2'] as const) {
      const copy = resolveMagi2ModalCopy(locale, (message, values, context) => translate(locale, message, values, context), arm);
      const shown = JSON.stringify(copy);
      if (blackFridayWording.test(shown)) offending.push(`launch modal ${arm}: ${shown}`);
    }
    const countdown = translate(locale, 'Ends in', {}, MAGI2_MODAL_COUNTDOWN_CONTEXT);
    if (blackFridayWording.test(countdown)) offending.push(`launch modal countdown: ${countdown}`);
    expect(offending).toEqual([]);
  });

  // Catches wording written straight into a component, which the dictionaries cannot show.
  it.each(languages.map(language => language.locale))('renders the banner, Pricing entry and Explore hero in %s without Black Friday wording', locale => {
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(BLACK_FRIDAY_HERO_STARTS_AT);
    const container = document.createElement('div');
    document.body.append(container);
    const root = createRoot(container);
    try {
      act(() => root.render(<I18nProvider initialLocale={locale}>
        <BlackFridayTopBanner trackingPage="explore" onClose={() => {}} />
        <PricingEntry trackingPage="studio" />
        <ExploreBlackFridayHero />
      </I18nProvider>));
      const labels = [...container.querySelectorAll('[aria-label], [title], [alt]')]
        .flatMap(element => ['aria-label', 'title', 'alt'].map(name => element.getAttribute(name) ?? ''));
      expect(container.querySelector('section[data-bf-hero]')).not.toBeNull();
      expect([container.textContent, ...labels].filter(text => blackFridayWording.test(text ?? ''))).toEqual([]);
    } finally {
      act(() => root.unmount());
      container.remove();
      localStorage.clear();
    }
  });
});
