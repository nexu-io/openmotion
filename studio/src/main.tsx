import "./styles/standalone.css";
import { Suspense } from "react";
import type { MountHandle } from "@opendesignai/contracts";
import { initBrowserObservability } from "@openmotion/observability/browser";
import { mountLegacyStudio } from "./legacy-host/mountLegacyStudio";
import "./styles/legacyShell.css";
import { trackHostEvent } from "./legacy-host/tracking";
import {
  errorProps,
  isCompositionAssetError,
  isExtensionOnlyStack,
} from "./utils/rejectionTelemetry";
import { prefetchPreviewForHash } from "./utils/previewPrefetch";
import { initializeDiagnostics, recordBrowserDiagnostic } from './motion/runtime/diagnostics';
import { bindEmbeddedStudioTheme } from './utils/studioTheme';
import { bindDesktopHost } from './legacy-shell/runtime/platformHost';
import { bootstrapStudioPairingFromHash } from './legacy-shell/runtime/localConnectBridge';
import { resolvePendingCloudDisklessMode, warmCloudDisklessMode } from './motion/runtime/cloudRuntime';
import { lazyWithChunkReload } from './utils/chunkReload';
import { ensureLocaleLoaded, isLocaleLoaded, readLocale } from './legacy-shell/i18n/I18n';

warmCloudDisklessMode();

initBrowserObservability();

const entryLifetime = new AbortController();
const listenerOptions = { signal: entryLifetime.signal };

const ComponentInspector = new URLSearchParams(location.search).get('debug') === 'ui'
  ? lazyWithChunkReload(() => import('./legacy-shell/components/ComponentInspector'))
  : null;

const unbindHostTheme = bindEmbeddedStudioTheme();
const unbindDesktopHost = bindDesktopHost();
let stopDiagnostics: (() => void) | undefined;
let studio: MountHandle | undefined;

import.meta.hot?.dispose(async () => {
  entryLifetime.abort();
  try {
    await studio?.unmount();
  } finally {
    stopDiagnostics?.();
    unbindDesktopHost();
    unbindHostTheme();
  }
});

void bootstrapStudioPairingFromHash();

prefetchPreviewForHash(window.location.hash);
window.addEventListener(
  "hashchange",
  () => prefetchPreviewForHash(window.location.hash),
  listenerOptions,
);

const ERROR_CAP = 50;
let errorCount = 0;
let rejectionCount = 0;
let errorCapSent = false;
let rejectionCapSent = false;

window.addEventListener("error", (event) => {
  if (event.message?.includes("ResizeObserver loop")) {
    event.stopImmediatePropagation();
    event.preventDefault();
    return;
  }

  errorCount++;
  if (errorCount > ERROR_CAP) {
    if (!errorCapSent) {
      errorCapSent = true;
      trackHostEvent("error_cap_reached", { count: errorCount });
    }
    return;
  }

  trackHostEvent("unhandled_error", {
    ...errorProps(event.error),
    error_message: event.message,
    filename: event.filename,
    lineno: event.lineno,
    colno: event.colno,
  });
  recordBrowserDiagnostic('unhandled_error', event.message, event.error?.stack);
}, listenerOptions);

let filteredAssetErrorCount = 0;
let filteredAbortCount = 0;
// Bounded so a hostile extension cannot grow it; a novel abort message still surfaces once.
const seenAbortMessages = new Set<string>();
const MAX_SEEN_ABORT_MESSAGES = 20;

// fallow-ignore-next-line complexity
window.addEventListener("unhandledrejection", (event) => {
  const props = errorProps(event.reason);
  if (isCompositionAssetError(props.error_message, props.error_name)) {
    filteredAssetErrorCount++;
    if (filteredAssetErrorCount === 1 || filteredAssetErrorCount % 100 === 0) {
      trackHostEvent("composition_asset_error_filtered", {
        error_message: props.error_message.slice(0, 200),
        error_name: props.error_name,
        total_filtered: filteredAssetErrorCount,
      });
    }
    return;
  }
  // An AbortError rejection is a cancellation we asked for, not a failure. Our own
  // fetch chains handle it; the unhandled copies come from browser extensions that
  // wrap window.fetch and derive a promise from each request without a rejection
  // handler, so they reject with our abort reason whenever a thumbnail lease is
  // released mid-fetch. Filtered before the cap so a scroll burst cannot exhaust
  // ERROR_CAP and silence the session's real rejections. Sampled per distinct
  // message, so an abort we have not seen before (e.g. our own "Aborted") is
  // recorded once instead of drowning in the extension flood.
  if (props.error_name === "AbortError") {
    filteredAbortCount++;
    const message = props.error_message.slice(0, 200);
    const novel =
      !seenAbortMessages.has(message) && seenAbortMessages.size < MAX_SEEN_ABORT_MESSAGES;
    if (novel) seenAbortMessages.add(message);
    if (novel || filteredAbortCount % 100 === 0) {
      trackHostEvent("abort_rejection_filtered", {
        error_message: message,
        total_filtered: filteredAbortCount,
      });
    }
    return;
  }
  // Not ours: an extension's own promise. Dropped before the cap so it cannot silence ours.
  if (isExtensionOnlyStack(props.stack_trace)) return;

  rejectionCount++;
  if (rejectionCount > ERROR_CAP) {
    if (!rejectionCapSent) {
      rejectionCapSent = true;
      trackHostEvent("rejection_cap_reached", { count: rejectionCount });
    }
    return;
  }

  trackHostEvent("unhandled_promise_rejection", props);
  recordBrowserDiagnostic('unhandled_rejection', props.error_message, props.stack_trace ?? '');
}, listenerOptions);

async function startStudio() {
  const initialLocale = readLocale();
  await Promise.all([
    isLocaleLoaded(initialLocale) ? undefined : ensureLocaleLoaded(initialLocale).catch(() => {}),
    resolvePendingCloudDisklessMode(),
  ]);
  if (entryLifetime.signal.aborted) return;
  studio = mountLegacyStudio(
    document.getElementById("root")!,
    ComponentInspector && <Suspense fallback={null}><ComponentInspector /></Suspense>,
    () => {
      stopDiagnostics = initializeDiagnostics();
      trackHostEvent("session_start");
    },
  );
}
void startStudio();
