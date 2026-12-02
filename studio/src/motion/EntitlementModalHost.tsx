import { Suspense, lazy, useEffect, useRef, useState } from 'react';
import { useAccountSummary } from './AccountSettings';
import { cancelAuthPendingIntent } from './authRecoveryStore';
import {
  consumeExternalCheckoutPending,
  entitlementAttributionFields,
  subscribeEntitlementModal,
  type EntitlementModalRequest,
} from './entitlementModalBus';
import { gatewayRequest } from './gatewayClient';
import { notifyProvidersChanged } from './useProviderDirectory';
import { clearUpgradeIntent, decideUpgradeResume, peekUpgradeIntent } from './upgradeResume';
import { canResumeToPlans, isSameTabPlansOpen, openResumePlans, resumePlansHref, SIGNIN_RESUME_INTERVAL, type ResumePlansDelivery } from './upgradeResumePlans';
import { markExternalCheckoutPending } from './entitlementModalBus';
import { clearResumeReturnCheck, hasSameTabResumeReturn, rememberResumeReturnCheck, resumeReturnRequest, takeResumeReturnCheck } from './upgradeResumeReturn';

// One shared load: a checkout return can report the refresh and the reopened upgrade step in the same tick.
let trackingModule: Promise<typeof import('./tracking')> | undefined;
const loadTracking = () => (trackingModule ??= import('./tracking'));

const LazyEntitlementPromoModal = lazy(() =>
  import('./EntitlementPromoModal').then(mod => ({ default: mod.EntitlementPromoModal })),
);

/**
 * Lightweight global host mounted in WorkspaceFrame:
 * 1. Lazily mounts U1 EntitlementPromoModal only when triggered (zero initial bundle overhead).
 * 2. Refreshes account billing & provider directory whenever the user returns to the window
 *    after clicking an external Pricing / Upgrade / Black Friday link.
 */
export function EntitlementModalHost() {
  const [request, setRequest] = useState<EntitlementModalRequest | null>(null);
  // Updated together with the state so a request made in the same tick (before React renders) is already visible.
  const requestRef = useRef<EntitlementModalRequest | null>(null);
  const showRequest = (next: EntitlementModalRequest | null) => {
    requestRef.current = next;
    setRequest(next);
  };

  useEffect(() => {
    return subscribeEntitlementModal(next => showRequest(next));
  }, []);

  // A guest who started signing in from an upgrade surface gets that upgrade step back once the account is known:
  // Free or Go go straight to the OpenDesign plans dialog with the original entry id (upgradeResumePlans.ts); the
  // in-app upgrade modal is only the fallback when the dialog cannot be opened. Plus and above drop it.
  const { account } = useAccountSummary({ eager: false });
  useEffect(() => {
    const intent = peekUpgradeIntent();
    if (!intent) return;
    const decision = decideUpgradeResume(account, intent);
    if (decision.action === 'wait') return;
    clearUpgradeIntent();
    if (decision.action !== 'resume') return;
    const resumed = decision.request;
    const finish = (delivery: ResumePlansDelivery) => {
      const toModal = delivery === 'popup_blocked' || delivery === 'unavailable';
      reportUpgradeResume(resumed, toModal ? 'upgrade_modal' : 'plans_dialog', delivery);
      if (toModal) {
        clearResumeReturnCheck();
        if (!requestRef.current) showRequest(resumed);
        return;
      }
      // Only a plans dialog that actually opened elsewhere can bring the guest back from checkout; a blocked or
      // unavailable open stays in the app, so it must not leave a checkout-return marker for the next focus.
      markExternalCheckoutPending(resumed.hookId, resumed.entryId, resumed.attribution);
      if (delivery === 'external' || delivery === 'new_tab') rememberResumeReturnCheck(resumed, delivery);
    };
    if (!canResumeToPlans(account)) {
      finish('unavailable');
      return;
    }
    // Coming back still on Free or Go reopens the upgrade step in-app once (upgradeResumeReturn.ts). Saved before
    // opening because a same-tab visit unloads this page; a desktop or new-tab open re-saves it with its delivery.
    if (isSameTabPlansOpen()) rememberResumeReturnCheck(resumed, 'same_tab');
    void openResumePlans(resumePlansHref(account, resumed)).then(finish, () => finish('popup_blocked'));
  }, [account]);

  useEffect(() => {
    const onReturn = () => {
      if (document.visibilityState !== 'visible') return;
      const pending = consumeExternalCheckoutPending();
      const returnCheck = takeResumeReturnCheck();
      if (!pending && !returnCheck) return;
      void (async () => {
        // A guest sent to the plans dialog after sign-in who comes back still on Free or Go gets the in-app upgrade
        // modal once. A failed refresh, an unknown plan, or Plus and above show nothing.
        const resumeAfterReturn = (plan: string | undefined) => {
          const next = returnCheck ? resumeReturnRequest(returnCheck, plan) : null;
          // Another modal opened while the refresh was in flight: it stays, and this one is neither shown nor reported.
          if (!next || requestRef.current) return;
          showRequest(next);
          reportUpgradeResume(next, 'upgrade_modal', 'return_no_upgrade');
        };
        const reportRefresh = (outcome: 'success' | 'failure', planAfter?: string) => {
          if (typeof window === 'undefined' || !pending) return;
          const attr = entitlementAttributionFields(pending.attribution);
          void loadTracking().then(({ trackMotion }) => trackMotion('entitlement_refresh_result', {
            outcome,
            ...(pending.hookId ? { hook_id: pending.hookId } : {}),
            ...(pending.entryId ? { entry_id: pending.entryId } : {}),
            ...(attr.user_plan ? { plan_before: attr.user_plan } : {}),
            ...(planAfter ? { plan_after: planAfter } : {}),
            ...attr,
          }));
        };
        try {
          const summary = await gatewayRequest<{
            plan?: string | null;
            billingUnavailable?: boolean;
            billing?: { plan?: string | null; unavailable?: boolean } | null;
          }>('account/summary?refresh=true');
          notifyProvidersChanged();
          window.dispatchEvent(new Event('motion:account-changed'));
          const unavailable = Boolean(summary?.billing?.unavailable || summary?.billingUnavailable);
          const rawPlan = summary?.plan ?? summary?.billing?.plan;
          const normalized = typeof rawPlan === 'string' && rawPlan.trim()
            ? rawPlan.trim().toLowerCase().replace(/\s+/g, '_')
            : undefined;
          const isPlaceholder = !normalized || normalized === 'cloud' || normalized === 'unknown';
          if (unavailable || isPlaceholder) {
            reportRefresh('failure');
            resumeAfterReturn(undefined);
          } else {
            reportRefresh('success', normalized);
            resumeAfterReturn(normalized);
          }
        } catch {
          reportRefresh('failure');
          resumeAfterReturn(undefined);
        }
      })();
    };
    // A same-tab plans visit unloads this page, so the return is the next page load (or a back-forward cache restore).
    if (hasSameTabResumeReturn()) onReturn();
    const onPageShow = (event: PageTransitionEvent) => { if (event.persisted) onReturn(); };
    window.addEventListener('focus', onReturn);
    document.addEventListener('visibilitychange', onReturn);
    window.addEventListener('pageshow', onPageShow);
    return () => {
      window.removeEventListener('focus', onReturn);
      document.removeEventListener('visibilitychange', onReturn);
      window.removeEventListener('pageshow', onPageShow);
    };
  }, []);

  if (!request) return null;

  return (
    <Suspense fallback={null}>
      <LazyEntitlementPromoModal
        open
        mode={request.mode}
        hookId={request.hookId}
        entryId={request.entryId}
        attribution={request.attribution}
        returnTo={request.returnTo}
        onClose={() => {
          // Dismissing the guest sign-in prompt cancels the login intent saved by the click.
          if (request.mode === 'guest') {
            cancelAuthPendingIntent();
            clearUpgradeIntent();
          }
          showRequest(null);
        }}
      />
    </Suspense>
  );
}

function reportUpgradeResume(
  request: EntitlementModalRequest,
  destination: 'plans_dialog' | 'upgrade_modal',
  delivery: ResumePlansDelivery | 'return_no_upgrade',
) {
  const attr = entitlementAttributionFields(request.attribution);
  void loadTracking().then(({ trackMotion }) => trackMotion('upgrade_resume_open', {
    page_name: 'studio',
    hook_id: request.hookId,
    ...(request.entryId ? { entry_id: request.entryId } : {}),
    destination,
    delivery,
    ...(destination === 'plans_dialog' ? { billing_interval: SIGNIN_RESUME_INTERVAL } : {}),
    ...attr,
  }));
}
