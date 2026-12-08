// @vitest-environment jsdom
import { afterEach, beforeEach, expect, it, vi } from 'vitest';

const env = vi.hoisted(() => ({ cloud: true, desktop: false }));
vi.mock('./entitlementModalBus', () => ({ isCloudWebMode: () => env.cloud }));
vi.mock('../utils/platformHost', () => ({ isDesktopApp: () => env.desktop }));

import {
  isOdSilentSignInOptedOut,
  isOdSilentSignInPending,
  markOdSilentSignInResolved,
  OD_SILENT_SIGNIN_OPT_OUT_KEY,
  OD_SILENT_SIGNIN_TIMEOUT_MS,
  odSilentSignInFrame,
  optOutOfOdSilentSignIn,
  resetOdSilentSignInAfterSignIn,
  resetOdSilentSignInForTest,
  silentSignInFrameUrl,
  startOdSilentSignInIfEligible,
} from './odSilentSignIn';

const originalRun = odSilentSignInFrame.run;

beforeEach(() => {
  env.cloud = true;
  env.desktop = false;
  resetOdSilentSignInForTest();
  window.localStorage.clear();
});

afterEach(() => {
  odSilentSignInFrame.run = originalRun;
  vi.useRealTimers();
  document.body.innerHTML = '';
  document.head.querySelector('meta[name="openmotion-oidc-silent-signin"]')?.remove();
});

it('publishes signed-out state immediately when self-hosted runtime disables provider iframe sync', () => {
  const meta = document.createElement('meta');
  meta.name = 'openmotion-oidc-silent-signin';
  meta.content = 'disabled';
  document.head.appendChild(meta);
  odSilentSignInFrame.run = vi.fn(() => Promise.resolve());
  expect(startOdSilentSignInIfEligible()).toBeNull();
  expect(isOdSilentSignInPending()).toBe(false);
  expect(odSilentSignInFrame.run).not.toHaveBeenCalled();
});

it('targets a prompt=none sign-in that lands on the lightweight same-origin page', () => {
  const target = new URL(silentSignInFrameUrl(), 'https://apps.example.test');
  expect(target.pathname).toBe('/auth/login');
  expect(target.searchParams.get('prompt')).toBe('none');
  expect(target.searchParams.get('hook_id')).toBe('silent_sync');
  expect(target.searchParams.get('returnTo')).toBe('/auth/silent-complete');
});

it('runs one background sync on the first signed-out resolution and shares it with concurrent reads', async () => {
  let settle!: () => void;
  const run = vi.fn(() => new Promise<void>(resolve => { settle = resolve; }));
  odSilentSignInFrame.run = run;

  const first = startOdSilentSignInIfEligible();
  expect(first).not.toBeNull();
  expect(isOdSilentSignInPending()).toBe(true);
  expect(startOdSilentSignInIfEligible()).toBe(first);
  expect(run).toHaveBeenCalledTimes(1);
  expect(run).toHaveBeenCalledWith(silentSignInFrameUrl(), OD_SILENT_SIGNIN_TIMEOUT_MS);

  settle();
  await first;
  expect(isOdSilentSignInPending()).toBe(false);
  // The page already had its one attempt; later 401s publish signed-out directly.
  expect(startOdSilentSignInIfEligible()).toBeNull();
});

it('never syncs after the first resolution, so an expired session mid-work keeps the page as is', () => {
  odSilentSignInFrame.run = vi.fn(() => Promise.resolve());
  markOdSilentSignInResolved();
  expect(startOdSilentSignInIfEligible()).toBeNull();
  expect(odSilentSignInFrame.run).not.toHaveBeenCalled();
});

it('keeps Studio signed out after a manual sign-out until the user signs in again', () => {
  odSilentSignInFrame.run = vi.fn(() => Promise.resolve());
  optOutOfOdSilentSignIn();
  expect(isOdSilentSignInOptedOut()).toBe(true);
  expect(startOdSilentSignInIfEligible()).toBeNull();

  resetOdSilentSignInAfterSignIn();
  resetOdSilentSignInForTest();
  expect(window.localStorage.getItem(OD_SILENT_SIGNIN_OPT_OUT_KEY)).toBeNull();
  expect(startOdSilentSignInIfEligible()).not.toBeNull();
});

it('skips local Studio and the desktop shell', () => {
  odSilentSignInFrame.run = vi.fn(() => Promise.resolve());
  env.cloud = false;
  expect(startOdSilentSignInIfEligible()).toBeNull();
  resetOdSilentSignInForTest();
  env.cloud = true;
  env.desktop = true;
  expect(startOdSilentSignInIfEligible()).toBeNull();
  expect(odSilentSignInFrame.run).not.toHaveBeenCalled();
});

it('loads a hidden frame and settles on load or after the timeout, removing the frame', async () => {
  vi.useFakeTimers();
  const pending = originalRun('/auth/silent-complete', 5000);
  const frame = document.body.querySelector('iframe')!;
  expect(frame).not.toBeNull();
  expect(frame.hidden).toBe(true);
  expect(frame.getAttribute('aria-hidden')).toBe('true');
  vi.advanceTimersByTime(5000);
  await pending;
  expect(document.body.querySelector('iframe')).toBeNull();

  const loaded = originalRun('/auth/silent-complete', 5000);
  document.body.querySelector('iframe')!.dispatchEvent(new Event('load'));
  await loaded;
  expect(document.body.querySelector('iframe')).toBeNull();
});
