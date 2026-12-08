// @vitest-environment jsdom
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import { I18nProvider } from '../i18n/I18n';
import { MotionStudioComposer } from './MotionStudioComposer';
import { getMotionPromptStarters, getMotionRandomInspirations, pickNextRandomInspiration } from './motionStudioPromptStarters';
import { reportCreativeClick } from './exploreTracking';
import { copyTextWithMethod } from '../utils/clipboard';

vi.mock('./exploreTracking', () => ({ reportCreativeClick: vi.fn() }));
vi.mock('./entitlementModalBus', () => ({ useCloudWebMode: () => true }));
vi.mock('../utils/clipboard', () => ({ copyTextWithMethod: vi.fn(async () => 'clipboard') }));

let host: HTMLDivElement, root: Root;
beforeEach(() => {
  (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
  vi.useFakeTimers();
  localStorage.clear();
  host = document.createElement('div'); document.body.append(host); root = createRoot(host);
});
afterEach(() => { act(() => root.unmount()); host.remove(); vi.useRealTimers(); vi.clearAllMocks(); });

const render = (locale = 'en') => act(async () => root.render(<I18nProvider initialLocale={locale}><MotionStudioComposer active /></I18nProvider>));
const textarea = () => host.querySelector<HTMLTextAreaElement>('.om-motion-composer-box textarea')!;
const cards = () => [...host.querySelectorAll<HTMLButtonElement>('.om-motion-starter-card')];

test('starter cards and the inspiration pool never share a prompt', () => {
  for (const locale of ['en', 'zh-CN']) {
    const starters = getMotionPromptStarters(locale);
    const pool = getMotionRandomInspirations(locale);
    expect(starters).toHaveLength(4);
    expect(pool).toHaveLength(10);
    expect(new Set(pool).size).toBe(10);
    for (const starter of starters) expect(pool).not.toContain(starter.prompt);
  }
});

test('random pick avoids the current text and the previous pick', () => {
  const pool = ['a', 'b', 'c'];
  for (let i = 0; i < 20; i++) expect(['c']).toContain(pickNextRandomInspiration(pool, 'a', 'b'));
  expect(pickNextRandomInspiration([], 'a')).toBeNull();
});

test('a starter card fills the composer, stays selected and hides the guide hand', async () => {
  await render();
  expect(cards()).toHaveLength(4);
  expect(host.querySelector('.om-motion-starter-hand')).not.toBeNull();
  await act(async () => cards()[1]!.click());
  const starter = getMotionPromptStarters('en')[1]!;
  expect(textarea().value).toBe(starter.prompt);
  expect(cards()[1]!.dataset.active).toBe('true');
  expect(cards()).toHaveLength(4);
  expect(host.querySelector('.om-motion-starter-hand')).toBeNull();
  expect(reportCreativeClick).toHaveBeenCalledWith('creative_studio', 'studio_bar', 'select_scene', expect.objectContaining({ studio: 'motion', navTarget: starter.id, position: 1 }));
});

test('the guide hand leaves on its own after five seconds', async () => {
  await render();
  await act(async () => { vi.advanceTimersByTime(5300); });
  expect(host.querySelector('.om-motion-starter-hand')).toBeNull();
});

test('the empty placeholder rotates through the inspiration pool every seven seconds', async () => {
  await render('zh-CN');
  const pool = getMotionRandomInspirations('zh-CN');
  expect(textarea().placeholder).toBe(pool[0]);
  await act(async () => { vi.advanceTimersByTime(7000); });
  expect(textarea().placeholder).toBe(pool[1]);
  expect(host.textContent).toContain('随机灵感');
});

test('Random inspiration fills a pool prompt and clears the card selection', async () => {
  await render();
  await act(async () => cards()[0]!.click());
  await act(async () => host.querySelector<HTMLButtonElement>('.om-motion-inspire-btn')!.click());
  expect(getMotionRandomInspirations('en')).toContain(textarea().value);
  expect(cards().some(card => card.dataset.active === 'true')).toBe(false);
});

test('copy hands the brief to the Agent with the OpenMotion instruction', async () => {
  await render();
  const submit = host.querySelector<HTMLButtonElement>('button[type="submit"]')!;
  expect(submit.disabled).toBe(true);
  await act(async () => cards()[0]!.click());
  await act(async () => submit.click());
  expect(copyTextWithMethod).toHaveBeenCalledWith(`Use OpenMotion to create an editable video for this request.\n\n${getMotionPromptStarters('en')[0]!.prompt}`);
  expect(host.textContent).toContain('Copied — next step in your local Agent');
});
