import {
  hostErr,
  hostOk,
  parseEventTopic,
  provideCapability,
  type HostBridge,
} from "@opendesignai/contracts";
import { invalidateGatewayCache, subscribeGatewayAccountChange } from "../motion/gatewayClient";

export const legacyEvents = provideCapability(
  "events@1",
  {
    publish({ topic, payload }, host) {
      const parsed = parseEventTopic(topic);
      if (!parsed) return hostErr("INVALID_PARAMS", "Invalid event topic");
      if (parsed.namespace !== host.product)
        return hostErr("POLICY_DENIED", "Cannot publish outside the product namespace");
      if (topic === "motion:gateway-changed") emitCatalogChanged(host);
      const delivered = host.emit("events@1", topic, payload ?? null);
      return hostOk({ delivered });
    },
  },
  { acceptEvent: (topic) => parseEventTopic(topic) !== null },
);

function emitCatalogChanged(host: Pick<HostBridge, "emit">) {
  invalidateGatewayCache();
  host.emit("models@1", "catalogChanged", null);
}

export function bindLegacyAccountCatalog(host: HostBridge) {
  return subscribeGatewayAccountChange(() => host.emit("models@1", "catalogChanged", null));
}
