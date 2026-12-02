// @vitest-environment happy-dom
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { EntitlementModalHost } from './EntitlementModalHost';
import { consumeExternalCheckoutPending } from './entitlementModalBus';
import { clearUpgradeIntent, rememberUpgradeIntent } from './upgradeResume';
import {
  clearResumeReturnCheck,
  RESUME_RETURN_KEY,
  RESUME_RETURN_TTL_MS,
  rememberResumeReturnCheck,
  takeResumeReturnCheck,
} from './upgradeResumeReturn';

const state = vi.hoisted(() => ({ account: null as null | Record<string, unknown> }));
const mocks = vi.hoisted(() => ({
  open: vi.fn<(url: string) => Promise<string>>(async () => 'new_tab'),
  gateway: vi.fn<(path: string) => Promise<unknown>>(async () => ({ plan: 'free' })),
  trackMotion: vi.fn(),
}));

vi.mock('./AccountSettings', () => ({ useAccountSummary: () => ({ account: state.account }) }));
vi.mock('./gatewayClient', () => ({ gatewayRequest: (path: string) => mocks.gateway(path) }));
vi.mock('./useProviderDirectory', () => ({ notifyProvidersChanged: vi.fn() }));
vi.mock('./upgradeResumePlans', async importOriginal => ({
  ...(await importOriginal<typeof import('./upgradeResumePlans')>()),
  openResumePlans: (url: string) => mocks.open(url),
}));
vi.mock('./tracking', () => ({ trackMotion: mocks.trackMotion }));
vi.mock('./EntitlementPromoModal', () => ({
  EntitlementPromoModal: (props: { mode: string; hookId: string; entryId?: string; attribution?: { gateReason?: string; userPlan?: string } }) => (
    <div data-testid="modal" data-mode={props.mode} data-hook={props.hookId} data-entry={props.entryId}
      data-reason={props.attribution?.gateReason} data-plan={props.attribution?.userPlan} />
  ),
}));

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
let root: Root | undefined;
const ENTRY = '11111111-2222-4333-8444-555555555555';

afterEach(() => {
  act(() => root?.unmount());
  root = undefined;
  document.body.innerHTML = '';
  state.account = null;
  clearUpgradeIntent();
  clearResumeReturnCheck();
  consumeExternalCheckoutPending();
  mocks.open.mockReset().mockImplementation(async () => 'new_tab');
  mocks.gateway.mockReset().mockImplementation(async () => ({ plan: 'free' }));
  mocks.trackMotion.mockReset();
});

const flush = () => act(async () => { for (let i = 0; i < 5; i += 1) await new Promise(r => setTimeout(r, 0)); });

async function render() {
  const host = document.createElement('div');
  document.body.appendChild(host);
  root = createRoot(host);
  await act(async () => { root!.render(<EntitlementModalHost />); });
  await flush();
}
async function signInFrom(hookId: 'header_pricing' | 'bf_banner', plan: string) {
  rememberUpgradeIntent(hookId, undefined, { entryId: ENTRY });
  state.account = { state: 'signed-out', consoleUrl: '', authMode: 'oidc' };
  await render();
  state.account = { state: 'signed-in', plan, consoleUrl: 'https://open-design.ai/cloud', authMode: 'oidc' };
  await act(async () => { root!.render(<EntitlementModalHost />); });
  await flush();
}
async function comeBack() {
  await act(async () => { window.dispatchEvent(new Event('focus')); });
  await flush();
}
/** Let React and the lazily loaded tracking module settle until the assertion passes. */
async function until(assertion: () => void) {
  for (let i = 0; i < 50; i += 1) {
    try { assertion(); return; } catch { await act(async () => { await new Promise(r => setTimeout(r, 20)); }); }
  }
  assertion();
}
const modal = () => document.querySelector<HTMLElement>('[data-testid="modal"]');
const returnEvents = () => mocks.trackMotion.mock.calls.filter(([name, props]) => name === 'upgrade_resume_open' && props.delivery === 'return_no_upgrade');

describe('EntitlementModalHost reopens the upgrade step when a resumed guest comes back without upgrading', () => {
  it('opens the upgrade modal once with the original hook and entry when the refreshed plan is still Free', async () => {
    await signInFrom('header_pricing', 'free');
    expect(mocks.open).toHaveBeenCalledTimes(1);
    expect(modal()).toBeNull();

    await comeBack();
    expect(mocks.gateway).toHaveBeenCalledWith('account/summary?refresh=true');
    expect(modal()?.dataset).toMatchObject({ mode: 'upgrade', hook: 'header_pricing', entry: ENTRY, reason: 'resumed_after_signin', plan: 'free' });
    await until(() => expect(returnEvents()).toHaveLength(1));
    expect(returnEvents()[0][1]).toMatchObject({ hook_id: 'header_pricing', entry_id: ENTRY, destination: 'upgrade_modal', user_plan: 'free' });
    // The checkout-return refresh is still reported for the same entry.
    await until(() => expect(mocks.trackMotion).toHaveBeenCalledWith('entitlement_refresh_result', expect.objectContaining({ outcome: 'success', entry_id: ENTRY, plan_after: 'free' })));

    // Once per upgrade intent: a later return shows nothing new.
    await comeBack();
    await flush();
    expect(returnEvents()).toHaveLength(1);
    expect(takeResumeReturnCheck()).toBeNull();
  });

  it('also reopens it on Go', async () => {
    mocks.gateway.mockImplementation(async () => ({ plan: 'go' }));
    await signInFrom('bf_banner', 'go');
    await comeBack();
    expect(modal()?.dataset).toMatchObject({ hook: 'bf_banner', plan: 'go' });
    await until(() => expect(returnEvents()).toHaveLength(1));
  });

  it('shows nothing when the guest upgraded to Plus', async () => {
    await signInFrom('header_pricing', 'free');
    mocks.gateway.mockImplementation(async () => ({ plan: 'plus' }));
    await comeBack();
    expect(modal()).toBeNull();
    expect(returnEvents()).toHaveLength(0);
  });

  it('shows nothing when the refresh fails or billing is unavailable', async () => {
    await signInFrom('header_pricing', 'free');
    mocks.gateway.mockImplementation(async () => { throw new Error('offline'); });
    await comeBack();
    expect(modal()).toBeNull();
    expect(takeResumeReturnCheck()).toBeNull();

    rememberResumeReturnCheck({ mode: 'upgrade', hookId: 'header_pricing', entryId: ENTRY }, 'new_tab');
    mocks.gateway.mockImplementation(async () => ({ plan: 'free', billing: { unavailable: true } }));
    await comeBack();
    expect(modal()).toBeNull();
    expect(returnEvents()).toHaveLength(0);
  });

  it('does not arm the return check when the plans dialog could not open (the modal already showed)', async () => {
    mocks.open.mockImplementation(async () => 'popup_blocked');
    await signInFrom('header_pricing', 'free');
    expect(modal()).not.toBeNull();
    expect(takeResumeReturnCheck()).toBeNull();
  });

  it('checks on the next page load after a same-tab plans visit', async () => {
    mocks.open.mockImplementation(async () => 'same_tab');
    await signInFrom('header_pricing', 'free');
    expect(JSON.parse(window.localStorage.getItem(RESUME_RETURN_KEY) ?? 'null')).toMatchObject({ hookId: 'header_pricing', entryId: ENTRY, delivery: 'same_tab' });

    // Back from the plans dialog: the page loads again with no in-memory checkout marker.
    act(() => root?.unmount());
    consumeExternalCheckoutPending();
    mocks.gateway.mockClear();
    await render();
    expect(mocks.gateway).toHaveBeenCalledWith('account/summary?refresh=true');
    expect(modal()?.dataset).toMatchObject({ mode: 'upgrade', hook: 'header_pricing', entry: ENTRY, plan: 'free' });
    await until(() => expect(returnEvents()).toHaveLength(1));
  });

  it('ignores an expired check', async () => {
    rememberResumeReturnCheck({ mode: 'upgrade', hookId: 'header_pricing', entryId: ENTRY }, 'same_tab', Date.now() - RESUME_RETURN_TTL_MS - 1000);
    await render();
    expect(modal()).toBeNull();
    expect(mocks.gateway).not.toHaveBeenCalled();
  });

  it('does not take a check that another tab already took', async () => {
    rememberResumeReturnCheck({ mode: 'upgrade', hookId: 'header_pricing', entryId: ENTRY }, 'new_tab');
    // Another OpenMotion tab took it first.
    window.localStorage.removeItem(RESUME_RETURN_KEY);
    expect(takeResumeReturnCheck()).toBeNull();
  });

  it('keeps a modal that opened while the refresh was in flight and reports nothing for the return', async () => {
    await signInFrom('header_pricing', 'free');
    let resolve: (value: unknown) => void = () => {};
    mocks.gateway.mockImplementation(() => new Promise(r => { resolve = r; }));
    await comeBack();
    const { openEntitlementModal } = await import('./entitlementModalBus');
    // The other request and the refresh land in the same tick, before React renders.
    await act(async () => {
      openEntitlementModal({ mode: 'upgrade', hookId: 'studio_generate', entryId: '22222222-2222-4333-8444-555555555555' });
      resolve({ plan: 'free' });
    });
    await flush(); await flush();
    expect(modal()?.dataset).toMatchObject({ hook: 'studio_generate' });
    expect(returnEvents()).toHaveLength(0);
  });

  it('leaves a plain sign-in alone', async () => {
    state.account = { state: 'signed-in', plan: 'free', consoleUrl: 'https://open-design.ai/cloud', authMode: 'oidc' };
    await render();
    await comeBack();
    expect(mocks.gateway).not.toHaveBeenCalled();
    expect(modal()).toBeNull();
  });
});
