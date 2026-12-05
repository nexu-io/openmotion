import type { MouseEvent } from "react";
import { useI18n } from "../../i18n/I18n";
import { isDesktopApp, openBillingAndRefreshOnFocus } from "../../utils/platformHost";
import { campaignPricingUrl, pricingLinkTargetProps } from "../campaignAttribution";
import { markExternalCheckoutPending } from "../entitlementModalBus";
import type { reportHubClick } from "../exploreTracking";
import { BLACK_FRIDAY_CAMPAIGN } from "./campaignWindow";

export function ModelHubCampaignLink({
  entryId,
  onRotateEntryId,
  onClaim,
  children,
}: {
  entryId: string;
  onRotateEntryId: () => void;
  onClaim: (fields: Parameters<typeof reportHubClick>[3]) => void;
  children: string;
}) {
  const { locale } = useI18n();
  const href = () => campaignPricingUrl(locale, "openmotion_bf_hub", entryId);
  const claimOffer = (event: MouseEvent<HTMLAnchorElement>) => {
    markExternalCheckoutPending("bf_hub", entryId);
    onClaim({
      campaignId: BLACK_FRIDAY_CAMPAIGN,
      hookId: "bf_hub",
      entryId,
      interactionMethod: event.detail === 0 ? "keyboard" : "pointer",
    });
    const targetUrl = href();
    event.currentTarget.href = targetUrl;
    window.setTimeout(onRotateEntryId, 0);
    if (isDesktopApp() && (event.button === 0 || event.button === 1)) {
      event.preventDefault();
      void openBillingAndRefreshOnFocus(targetUrl);
    }
  };
  return (
    <a
      className="om-hub-promo-pill"
      href={href()}
      {...pricingLinkTargetProps()}
      onClick={claimOffer}
      onAuxClick={(event) => {
        if (event.button === 1) claimOffer(event);
      }}
    >
      {children}
    </a>
  );
}
