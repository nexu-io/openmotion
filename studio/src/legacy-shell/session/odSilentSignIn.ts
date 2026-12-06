import { motionPortalContainer, motionPortalSignal } from "../../utils/motionDomTarget";
import { useSyncExternalStore } from "react";
import { isDesktopApp } from "../runtime/platformHost";
import { isCloudWebMode } from "../../motion/runtime/entitlementModalBus";

/**
 * Background OpenDesign session sync for hosted Studio.
 *
 * Hosted Studio signs in through the OpenDesign account service. When the first account read of a page load
 * finds a signed-out visitor, Studio keeps the page visible, shows a syncing avatar, holds Google One Tap and
 * runs one `prompt=none` sign-in in a hidden same-origin frame:
 *
 * - With an OpenDesign session the frame's callback sets the Studio session cookie, so the next account read
 *   is signed in and the avatar appears without navigating the page.
 * - Without one (or after {@link OD_SILENT_SIGNIN_TIMEOUT_MS}) Studio shows its normal signed-out state, and
 *   Google One Tap may prompt as before.
 *
 * Product accounts stay decoupled: signing out of Studio opts this browser out of both the sync and One Tap
 * until the user signs in again.
 */

/** Set after a confirmed Studio sign-out; cleared by the next signed-in account summary. */
export const OD_SILENT_SIGNIN_OPT_OUT_KEY = "om_od_silent_signin_opt_out" as const;
/** Lightweight same-origin landing page for the hidden frame (served by the auth routes). */
export const OD_SILENT_SIGNIN_COMPLETE_PATH = "/auth/silent-complete" as const;
export const OD_SILENT_SIGNIN_TIMEOUT_MS = 5000;
const AUTOMATED_AGENT_RE = /bot|crawler|spider|crawling|headless|lighthouse/i;

let initialResolutionHandled = false;
let inflight: Promise<void> | null = null;
const listeners = new Set<() => void>();

function notify(): void {
  for (const listener of listeners) listener();
}

function readStorage(key: string): string | null | undefined {
  try {
    return window.localStorage.getItem(key);
  } catch {
    return undefined;
  }
}

function writeStorage(key: string, value: string | null): void {
  try {
    if (value === null) window.localStorage.removeItem(key);
    else window.localStorage.setItem(key, value);
  } catch {
    // Ignore storage unavailability; the sync simply runs again next time.
  }
}

function isEligibleEnvironment(): boolean {
  if (typeof window === "undefined" || typeof document === "undefined") return false;
  if (window.parent !== window) return false;
  if (isDesktopApp()) return false;
  if (!isCloudWebMode()) return false;
  const nav = window.navigator as Navigator & { webdriver?: boolean };
  if (nav.webdriver || AUTOMATED_AGENT_RE.test(nav.userAgent ?? "")) return false;
  return true;
}

/** True after the user signed out of Studio and has not signed in again. */
export function isOdSilentSignInOptedOut(): boolean {
  if (typeof window === "undefined") return false;
  return readStorage(OD_SILENT_SIGNIN_OPT_OUT_KEY) === "1";
}

export function silentSignInFrameUrl(): string {
  const params = new URLSearchParams({
    returnTo: OD_SILENT_SIGNIN_COMPLETE_PATH,
    prompt: "none",
    hook_id: "silent_sync",
  });
  return `/auth/login?${params.toString()}`;
}

/** Loads the silent sign-in in a hidden frame; settles when the frame finishes or the timeout elapses. */
export const odSilentSignInFrame = {
  run(url: string, timeoutMs: number): Promise<void> {
    return new Promise((resolve) => {
      const target = motionPortalContainer();
      const signal = motionPortalSignal(target);
      const frame = target.ownerDocument.createElement("iframe");
      frame.hidden = true;
      frame.tabIndex = -1;
      frame.title = "OpenDesign session sync";
      frame.setAttribute("aria-hidden", "true");
      let timer: number | undefined;
      const finish = () => {
        window.clearTimeout(timer);
        signal?.removeEventListener("abort", finish);
        frame.remove();
        resolve();
      };
      // Redirect hops never fire `load`; it fires once the frame reaches the final landing (or an error) page.
      frame.addEventListener("load", finish, { once: true });
      signal?.addEventListener("abort", finish, { once: true });
      timer = window.setTimeout(finish, timeoutMs);
      frame.src = url;
      target.appendChild(frame);
    });
  },
};

/**
 * Called when the account summary reports a signed-out visitor. On the first resolution of an eligible page
 * load it starts the background sync and returns a promise that settles when the caller should read the
 * account again. Returns null when Studio should publish the signed-out state right away.
 */
export function startOdSilentSignInIfEligible(): Promise<void> | null {
  if (inflight) return inflight;
  if (initialResolutionHandled) return null;
  initialResolutionHandled = true;
  if (!isEligibleEnvironment() || isOdSilentSignInOptedOut()) return null;
  inflight = odSilentSignInFrame
    .run(silentSignInFrameUrl(), OD_SILENT_SIGNIN_TIMEOUT_MS)
    .finally(() => {
      inflight = null;
      notify();
    });
  notify();
  return inflight;
}

/** Records the first account resolution of this page so later 401s (expired sessions) never start a sync. */
export function markOdSilentSignInResolved(): void {
  initialResolutionHandled = true;
}

/** A signed-in summary re-enables the sync for the next time this browser is signed out of Studio. */
export function resetOdSilentSignInAfterSignIn(): void {
  if (typeof window === "undefined") return;
  writeStorage(OD_SILENT_SIGNIN_OPT_OUT_KEY, null);
}

/** Called ONLY after `/auth/logout` succeeds: signing out of Studio must not sign the user back in. */
export function optOutOfOdSilentSignIn(): void {
  if (typeof window === "undefined") return;
  writeStorage(OD_SILENT_SIGNIN_OPT_OUT_KEY, "1");
}

export function isOdSilentSignInPending(): boolean {
  return inflight !== null;
}

function subscribe(listener: () => void): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

export function useOdSilentSignInPending(): boolean {
  return useSyncExternalStore(subscribe, isOdSilentSignInPending, () => false);
}

/** Test hook: restore module state between isolated tests. */
export function resetOdSilentSignInForTest(): void {
  initialResolutionHandled = false;
  inflight = null;
  listeners.clear();
}
