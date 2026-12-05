import { useCallback, useEffect, useState } from "react";
import { safeLocalStorage } from "../../utils/safeStorage";
import type { ExploreFilters } from "../workspacePageRouting";

/**
 * Black Friday campaign links from OpenMotion to the OpenDesign Pricing page.
 *
 * Each link carries the cross-product attribution the Pricing page already reads (`od_entry_id`, `od_entry_source`,
 * `od_entry_at`) and keeps as the first touch through checkout, plus `od_origin=openmotion` and standard UTM fields for
 * the website's session source. The same `entry_id` is reported on the OpenMotion click, so a click can be joined to
 * the Pricing visit and payment that followed it. No account, installation or device data is placed in the address.
 */
export const BLACK_FRIDAY_CAMPAIGN = "black_friday_2026";

/**
 * When the campaign shows: the banner, the Pricing badge and the campaign fields on links and events. It runs from
 * 2026-11-21 18:00 to 2026-12-12 00:00 Beijing time, extended from 2026-12-05; the end is also the countdown's end.
 */
export const BLACK_FRIDAY_STARTS_AT = Date.parse("2026-11-21T18:00:00+08:00");
export const BLACK_FRIDAY_ENDS_AT = Date.parse("2026-12-12T00:00:00+08:00");
export function blackFridayActive(now = Date.now()) {
  return now >= BLACK_FRIDAY_STARTS_AT && now < BLACK_FRIDAY_ENDS_AT;
}

/**
 * Explore Black Friday hero takeover window: launches 2026-11-25 20:00 Beijing time and ends right after
 * 2026-12-11 23:59:59 Beijing time (2026-12-12 00:00:00+08:00), restoring the previous Explore layout afterwards.
 */
export const BLACK_FRIDAY_HERO_STARTS_AT = Date.parse("2026-11-25T20:00:00+08:00");
export const BLACK_FRIDAY_HERO_ENDS_AT = BLACK_FRIDAY_ENDS_AT;
export function blackFridayHeroActive(now = Date.now()) {
  return now >= BLACK_FRIDAY_HERO_STARTS_AT && now < BLACK_FRIDAY_HERO_ENDS_AT;
}

export const COUNTDOWN_CYCLE_SECONDS = 12 * 60 * 60; // 12h rolling cycle anchored at 2026-11-21 18:00 +08:00
export const COUNTDOWN_CYCLE_MS = COUNTDOWN_CYCLE_SECONDS * 1000;

export function readBlackFridayCountdownRemainingMs(
  now = Date.now(),
  forcePreview = false,
): number {
  const totalLeftMs = Math.max(0, BLACK_FRIDAY_ENDS_AT - now);
  if (!forcePreview && totalLeftMs <= 0) return 0;
  const inCycleMs =
    (((now - BLACK_FRIDAY_STARTS_AT) % COUNTDOWN_CYCLE_MS) + COUNTDOWN_CYCLE_MS) %
    COUNTDOWN_CYCLE_MS;
  const cycleRemainingMs = COUNTDOWN_CYCLE_MS - inCycleMs;
  return !forcePreview && totalLeftMs > 0
    ? Math.min(cycleRemainingMs, totalLeftMs)
    : cycleRemainingMs;
}

export function readBlackFridayCountdown(now = Date.now()) {
  const remainingMs = readBlackFridayCountdownRemainingMs(now, false);
  if (remainingMs <= 0) {
    return { hours: "00", minutes: "00", seconds: "00", datetime: "PT00H00M00S" };
  }
  const remaining = Math.floor((remainingMs - 1) / 1000);
  const hours = Math.floor(remaining / 3600);
  const minutes = Math.floor((remaining % 3600) / 60);
  const seconds = remaining % 60;
  const hh = String(hours).padStart(2, "0");
  const mm = String(minutes).padStart(2, "0");
  const ss = String(seconds).padStart(2, "0");
  return {
    hours: hh,
    minutes: mm,
    seconds: ss,
    datetime: `PT${hh}H${mm}M${ss}S`,
  };
}

// A dismissed banner stays hidden for the rest of that local calendar day and returns the next day.
const DISMISSED_ON_KEY = "openmotion.black-friday-banner.dismissed-on";
function localDay(now: Date) {
  return `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, "0")}-${String(now.getDate()).padStart(2, "0")}`;
}
// Kept in memory as well, so a dismissal holds for the day in this page even when storage is unavailable.
let dismissedOnInPage: string | null = null;
export function bannerDismissedToday(now = new Date()) {
  const today = localDay(now);
  if (dismissedOnInPage === today) return true;
  try {
    return safeLocalStorage()?.getItem(DISMISSED_ON_KEY) === today;
  } catch {
    return false;
  }
}
export function dismissBannerToday(now = new Date()) {
  dismissedOnInPage = localDay(now);
  try {
    safeLocalStorage()?.setItem(DISMISSED_ON_KEY, dismissedOnInPage);
  } catch {
    // fail-open: The in-page dismissal still applies when storage is unavailable.
  }
}
/** Test hook: forget an in-page dismissal. */
export function resetBannerDismissal() {
  dismissedOnInPage = null;
}

/**
 * Re-reads a time-dependent condition every minute, so an open page picks up the campaign start and end and a new day
 * without reloading. React skips the update while the value is unchanged.
 */
export function useMinuteCondition(read: () => boolean, enabled: boolean) {
  const [value, setValue] = useState(() => enabled && read());
  useEffect(() => {
    if (!enabled) return;
    setValue(read());
    const timer = window.setInterval(() => setValue(read()), 60_000);
    return () => window.clearInterval(timer);
  }, [read, enabled]);
  return [enabled && value, setValue] as const;
}
const readBlackFridayActive = () => blackFridayActive();
export const useBlackFridayActive = (enabled: boolean) =>
  useMinuteCondition(readBlackFridayActive, enabled)[0];
const readBlackFridayHeroActive = () => blackFridayHeroActive();
export function useExploreCampaign(filters: ExploreFilters, enabled: boolean) {
  const [active, setActive] = useMinuteCondition(readBlackFridayHeroActive, enabled);
  const expire = useCallback(() => setActive(false), [setActive]);
  return { showHero: active && !filters.community && !filters.medium, expire };
}
export type ExploreCampaign = ReturnType<typeof useExploreCampaign>;
export const shouldShowBlackFridayBanner = () => blackFridayActive() && !bannerDismissedToday();
