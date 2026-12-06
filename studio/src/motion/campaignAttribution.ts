import type { MouseEvent } from "react";
import { isDesktopApp } from "@/shell/host";
import { markExternalCheckoutPending as markNativeCheckoutPending } from "./runtime/entitlementModalBus";
import type { EntitlementHookId } from "../../../shared/entitlement-hooks";
import { openBillingCheckout } from "./billingSdk";
import { getShellSdk, isStandaloneSession } from "./sessionSdk";

export {
  campaignPricingHref,
  campaignPricingUrl,
  pricingLinkTargetProps,
  REGISTERED_ENTRY_SOURCE,
} from "./runtime/legacyPricingLinks";

export function newCampaignEntryId() {
  return crypto.randomUUID();
}

export function openCampaignCheckout(
  event: MouseEvent<HTMLAnchorElement>,
  hookId: EntitlementHookId,
  entryId: string,
  campaignId?: string,
) {
  const standalone = isStandaloneSession();
  const nativeLink =
    !getShellSdk() ||
    (!isDesktopApp() &&
      (event.defaultPrevented ||
        event.button !== 0 ||
        event.ctrlKey ||
        event.metaKey ||
        event.shiftKey ||
        event.altKey));
  if (standalone && nativeLink) {
    markNativeCheckoutPending(hookId, entryId);
    return;
  }
  event.preventDefault();
  void openBillingCheckout({
    url: standalone ? event.currentTarget.href : undefined,
    hookId,
    entryId,
    attribution: { campaignId, placement: hookId },
  });
}
