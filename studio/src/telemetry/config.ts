// ---------------------------------------------------------------------------
// LocalStorage-backed config for studio telemetry.
// Anonymous ID + opt-out flag are stored per-browser-profile.
// Users opt out via DevTools:
//   localStorage.setItem('hyperframes-studio:telemetryDisabled','1') (then reload)
// ---------------------------------------------------------------------------

import { resolveStudioDistinctId } from "./distinctId";
import { motionLocalStorage, motionSessionStorage } from "../motion/storage";

const OPT_OUT_KEY = "hyperframes-studio:telemetryDisabled";
const NOTICE_KEY = "hyperframes-studio:telemetryNoticeShown";

/**
 * Anonymous telemetry id for `studio_*` and render events.
 *
 * Delegates to the single source of truth in `distinctId.ts` so this id is
 * identical to the one used for `studio:*` events (utils/studioTelemetry.ts)
 * and, when the CLI launched Studio, to the CLI's own `config.anonymousId`.
 */
export function getAnonymousId(): string {
  return resolveStudioDistinctId();
}

function readStoredFlag(key: string): boolean {
  return motionLocalStorage.getItem(key) === "1";
}

export function isOptedOut(): boolean {
  return readStoredFlag(OPT_OUT_KEY);
}

export function hasShownNotice(): boolean {
  return readStoredFlag(NOTICE_KEY);
}

export function markNoticeShown(): void {
  void motionLocalStorage.setItem(NOTICE_KEY, "1");
}

// Session-scoped (cleared when the tab closes) so HMR remounts and
// route-level remounts within one tab don't refire `studio_session_start`.
const SESSION_FIRED_KEY = "hyperframes-studio:sessionStartFired";

export function hasFiredSessionStart(): boolean {
  return motionSessionStorage.getItem(SESSION_FIRED_KEY) === "1";
}

export function markSessionStartFired(): void {
  void motionSessionStorage.setItem(SESSION_FIRED_KEY, "1");
}
