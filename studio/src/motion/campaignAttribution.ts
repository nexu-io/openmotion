import type { MouseEvent } from "react";
import { isDesktopApp } from "@/shell/host";
import { markNativeCheckoutPending } from "@/shell/pricing";
import type { EntitlementHookId } from "../../../shared/entitlement-hooks";
import { openBillingCheckout } from "./billingSdk";
import { getShellSdk, isStandaloneSession } from "./sessionSdk";

export {
  campaignPricingHref,
  campaignPricingUrl,
  pricingLinkTargetProps,
  REGISTERED_ENTRY_SOURCE,
} from "@/shell/pricing";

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
