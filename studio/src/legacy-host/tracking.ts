import {
  createHostBridge,
  hostErr,
  hostOk,
  provideCapability,
  SPEC_VERSION,
} from "@opendesignai/contracts";
import type { EventFields } from "../../../tracking/core.ts";
import type { StudioEvent, studioEvents } from "../../../tracking/events.ts";
import { studioUsageProperties } from "../../../tracking/studio-properties.ts";
import { tracker } from "../motion/shell/tracking";
import { flushMotionTracking, trackMotion } from "../legacy-shell/tracking/tracking";

declare const __STUDIO_VERSION__: string;

export const standaloneHostInfo = {
  hostKind: "openmotion-standalone",
  shellVersion: typeof __STUDIO_VERSION__ === "undefined" ? "dev" : __STUDIO_VERSION__,
  specVersion: SPEC_VERSION,
  product: "motion",
};

type Properties = EventFields<(typeof studioEvents)[StudioEvent]>;

function send(event: string, properties: object) {
  return trackMotion(event as StudioEvent, properties as Properties);
}

export const legacyTracking = provideCapability("tracking@1", {
  async track({ event, properties }) {
    switch (await send(event, properties ?? {})) {
      case "queued":
        return hostOk({ accepted: true });
      case "disabled":
        return hostOk({ accepted: false });
      case "invalid":
        return hostErr("INVALID_PARAMS", `${event} does not match the event registry`);
      case "duplicate":
        return hostErr("CONFLICT", `${event} was already queued`);
      case "full":
        return hostErr("QUOTA_EXCEEDED", "The tracking queue is full");
      default:
        return hostErr("EXEC_FAILED", "Tracking configuration is unavailable");
    }
  },
  async flush() {
    switch (await flushMotionTracking()) {
      case "accepted":
      case "empty":
        return hostOk(null);
      case "retry":
        return hostErr("BUSY", "The tracking endpoint asked to retry");
      case "disabled":
        return hostErr("UNSUPPORTED", "Tracking is off");
      default:
        return hostErr("EXEC_FAILED", "Queued events were dropped");
    }
  },
});

export function trackHostEvent(event: string, properties: Record<string, unknown> = {}) {
  const fields = studioUsageProperties(event, properties);
  if (!fields) return;
  void send(event, fields).catch(() => {
    // fail-open: reporting never interrupts the page
  });
}

export function connectLegacyTracking() {
  const host = createHostBridge({ info: standaloneHostInfo, providers: [legacyTracking] });
  const disconnect = tracker.connect(host);
  return () => {
    disconnect();
    host.dispose?.();
  };
}
