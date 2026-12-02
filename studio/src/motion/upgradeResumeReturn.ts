import { isEntitlementHookId } from '../../../shared/entitlement-hooks';
import type { EntitlementAttributionContext, EntitlementHookId, EntitlementModalRequest } from './entitlementModalBus';
import type { ResumePlansDelivery } from './upgradeResumePlans';

/**
 * "Came back without upgrading" check for the sign-in upgrade resume.
 *
 * After a guest signs in from an upgrade surface, the account on Free or Go is sent to the OpenDesign plans dialog
 * (upgradeResumePlans.ts). When the guest comes back to OpenMotion and the refreshed account is still Free or Go, the
 * in-app upgrade modal opens once for the same surface and entry id, so the upgrade step is not lost a second time.
 *
 * The check is saved when the plans dialog opens and taken (removed) at the first return, whatever the outcome:
 * - a refresh that fails, or a plan that is unknown, Plus or above -> nothing is shown;
 * - still Free or Go -> the upgrade modal, once.
 *
 * Stored in localStorage because a same-tab plans visit unloads the page: the in-memory checkout-return marker is gone
 * when the guest navigates back, so a reloaded page checks on mount instead of on focus. Only the hook id, entry id,
 * gate attribution, delivery and a timestamp are stored.
 */
export const RESUME_RETURN_KEY = 'openmotion.upgrade-resume-return.v1';
/** Long enough for a checkout attempt; an older check is dropped silently. */
export const RESUME_RETURN_TTL_MS = 60 * 60_000;

type ReturnDelivery = Extract<ResumePlansDelivery, 'same_tab' | 'external' | 'new_tab'>;

export interface ResumeReturnCheck {
  readonly hookId: EntitlementHookId;
  readonly entryId?: string;
  readonly attribution?: EntitlementAttributionContext;
  readonly delivery: ReturnDelivery;
  readonly savedAt: number;
}

const DELIVERIES: ReadonlySet<string> = new Set<ReturnDelivery>(['same_tab', 'external', 'new_tab']);

let inMemoryCheck: ResumeReturnCheck | null = null;
// True when the last save could not reach storage; only then is the in-memory copy the record. Otherwise storage is
// the shared source, so a check another tab already took is not taken again here.
let storageWriteFailed = false;

export function rememberResumeReturnCheck(request: EntitlementModalRequest, delivery: ReturnDelivery, now = Date.now()): void {
  const check: ResumeReturnCheck = {
    hookId: request.hookId,
    ...(request.entryId ? { entryId: request.entryId } : {}),
    ...(request.attribution ? { attribution: request.attribution } : {}),
    delivery,
    savedAt: now,
  };
  inMemoryCheck = check;
  try {
    window.localStorage.setItem(RESUME_RETURN_KEY, JSON.stringify(check));
    storageWriteFailed = false;
  } catch {
    // The in-memory copy still covers a return to this page (desktop or a new tab).
    storageWriteFailed = true;
  }
}

function parseCheck(raw: string | null): ResumeReturnCheck | null {
  if (!raw) return null;
  try {
    const value = JSON.parse(raw) as Partial<ResumeReturnCheck>;
    if (typeof value?.hookId !== 'string' || !isEntitlementHookId(value.hookId)) return null;
    if (typeof value.delivery !== 'string' || !DELIVERIES.has(value.delivery)) return null;
    if (typeof value.savedAt !== 'number' || !Number.isFinite(value.savedAt)) return null;
    const attribution = value.attribution && typeof value.attribution === 'object' ? value.attribution : undefined;
    const entryId = typeof value.entryId === 'string' ? value.entryId : undefined;
    return {
      hookId: value.hookId,
      ...(entryId ? { entryId } : {}),
      ...(attribution ? { attribution } : {}),
      delivery: value.delivery as ReturnDelivery,
      savedAt: value.savedAt,
    };
  } catch {
    return null;
  }
}

function readCheck(): ResumeReturnCheck | null {
  try {
    return storageWriteFailed ? inMemoryCheck : parseCheck(window.localStorage.getItem(RESUME_RETURN_KEY));
  } catch {
    return inMemoryCheck;
  }
}

export function clearResumeReturnCheck(): void {
  inMemoryCheck = null;
  storageWriteFailed = false;
  try {
    window.localStorage.removeItem(RESUME_RETURN_KEY);
  } catch {
    // Nothing to clear.
  }
}

/** Whether a live check was saved by a plans visit that unloaded this page, so a fresh page load is the return. */
export function hasSameTabResumeReturn(now = Date.now()): boolean {
  const check = readCheck();
  return Boolean(check && check.delivery === 'same_tab' && isFresh(check, now));
}

function isFresh(check: ResumeReturnCheck, now: number): boolean {
  return now - check.savedAt <= RESUME_RETURN_TTL_MS && now >= check.savedAt - 60_000;
}

/** Take the saved check once: it is removed whatever the caller then decides. Expired checks return null. */
export function takeResumeReturnCheck(now = Date.now()): ResumeReturnCheck | null {
  const check = readCheck();
  if (check) clearResumeReturnCheck();
  return check && isFresh(check, now) ? check : null;
}

/**
 * The upgrade modal request for a return, or null when nothing should show. `plan` is the normalized plan from the
 * refreshed account summary; undefined means the refresh failed or billing was unavailable.
 */
export function resumeReturnRequest(check: ResumeReturnCheck, plan: string | undefined): EntitlementModalRequest | null {
  if (plan !== 'free' && plan !== 'go') return null;
  return {
    mode: 'upgrade',
    hookId: check.hookId,
    ...(check.entryId ? { entryId: check.entryId } : {}),
    attribution: { ...check.attribution, gateReason: 'resumed_after_signin', userPlan: plan },
  };
}
