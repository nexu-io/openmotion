import { createElement, useCallback, useState, type ComponentType } from "react";
import { newCampaignEntryId } from "../campaignAttribution";
import type { ExploreFilters } from "./campaign.shellBridge";
import { BlackFridayTopBanner as TopBanner } from "./BlackFridayTopBanner";
import { Magi2LaunchModal as LaunchModal } from "./Magi2LaunchModal";
import { ModelHubCampaignLink as HubLink } from "./ModelHubCampaignLink";
import { campaignPlacement, useHostedCampaign } from "./hostedCampaign";
import {
  bannerDismissedToday,
  blackFridayActive as isActive,
  dismissBannerToday,
  shouldShowBlackFridayBanner,
  useBlackFridayActive as useActive,
  useExploreCampaign as useExplore,
  useMinuteCondition,
  type ExploreCampaign,
} from "./campaignWindow";

export {
  BLACK_FRIDAY_CAMPAIGN,
  BLACK_FRIDAY_STARTS_AT,
  BLACK_FRIDAY_ENDS_AT,
  BLACK_FRIDAY_HERO_STARTS_AT,
  BLACK_FRIDAY_HERO_ENDS_AT,
  resetBannerDismissal,
  type ExploreCampaign,
} from "./campaignWindow";

let enabled = false;

export function setCampaignsEnabled(value: boolean) {
  enabled = value;
}

export function campaignsEnabled() {
  return enabled;
}

export function blackFridayActive(now?: number) {
  return campaignsEnabled() && isActive(now);
}

export function useBlackFridayActive() {
  const hosted = useHostedCampaign(campaignPlacement.upgrade);
  const standalone = useActive(campaignsEnabled());
  return hosted === undefined ? standalone : Boolean(hosted);
}

export function useBlackFridayPromo() {
  const hosted = useHostedCampaign(campaignPlacement.hub);
  const standalone = useActive(campaignsEnabled());
  return hosted === undefined ? standalone : Boolean(hosted);
}

export function useExploreCampaign(filters: ExploreFilters, campaign?: ExploreCampaign) {
  const hosted = useHostedCampaign(campaignPlacement.hero);
  const end = hosted?.end;
  const [expired, setExpired] = useState<number>();
  const expire = useCallback(() => setExpired(end), [end]);
  const enabled = campaignsEnabled();
  const fallback = useExplore(filters, enabled);
  if (hosted !== undefined) {
    return {
      expire,
      showHero: Boolean(hosted) && end !== expired && !filters.community && !filters.medium,
    };
  }
  return enabled && campaign ? campaign : fallback;
}

const shouldShowHostedBanner = () => !bannerDismissedToday();

export function useBlackFridayBanner() {
  const hosted = useHostedCampaign(campaignPlacement.banner);
  const enabled = campaignsEnabled() || Boolean(hosted);
  const read = hosted ? shouldShowHostedBanner : shouldShowBlackFridayBanner;
  const [shown, setShown] = useMinuteCondition(read, enabled);
  const close = useCallback(() => {
    if (enabled) dismissBannerToday();
    setShown(false);
  }, [enabled, setShown]);
  const expire = useCallback(() => setShown(false), [setShown]);
  return { shown, close, expire };
}

export function useModelHubCampaignEntry() {
  const [entryId, setEntryId] = useState(newCampaignEntryId);
  const rotateEntryId = () => setEntryId(newCampaignEntryId());
  return [entryId, rotateEntryId] as const;
}

function campaignComponent<Props extends object>(
  Component: ComponentType<Props>,
  placement: Parameters<typeof useHostedCampaign>[0],
) {
  return function CampaignComponent(props: Props) {
    const hosted = useHostedCampaign(placement);
    return (hosted === undefined ? campaignsEnabled() : Boolean(hosted))
      ? createElement(Component, props)
      : null;
  };
}

export const BlackFridayTopBanner = campaignComponent(TopBanner, campaignPlacement.banner);
export const Magi2LaunchModal = campaignComponent(LaunchModal, campaignPlacement.modal);
export const ModelHubCampaignLink = campaignComponent(HubLink, campaignPlacement.hub);
