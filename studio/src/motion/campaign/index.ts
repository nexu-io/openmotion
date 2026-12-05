import { createElement, useCallback, useState, type ComponentType } from "react";
import { newCampaignEntryId } from "../campaignAttribution";
import type { ExploreFilters } from "../workspacePageRouting";
import { BlackFridayTopBanner as TopBanner } from "./BlackFridayTopBanner";
import { ExploreBlackFridayHero as ExploreHero } from "./ExploreBlackFridayHero";
import { ExploreBlackFridaySpotlight as ExploreSpotlight } from "./ExploreBlackFridaySpotlight";
import { Magi2LaunchModal as LaunchModal } from "./Magi2LaunchModal";
import { ModelHubCampaignLink as HubLink } from "./ModelHubCampaignLink";
import {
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
  return useActive(campaignsEnabled());
}

export function useExploreCampaign(filters: ExploreFilters, campaign?: ExploreCampaign) {
  const enabled = campaignsEnabled();
  const fallback = useExplore(filters, enabled);
  return enabled && campaign ? campaign : fallback;
}

export function useBlackFridayBanner() {
  const enabled = campaignsEnabled();
  const [shown, setShown] = useMinuteCondition(shouldShowBlackFridayBanner, enabled);
  const close = useCallback(() => {
    if (enabled) dismissBannerToday();
    setShown(false);
  }, [enabled, setShown]);
  const expire = useCallback(() => setShown(false), [setShown]);
  return { shown, close, expire };
}

export function useModelHubCampaignEntry() {
  const [entryId, setEntryId] = useState(() => (campaignsEnabled() ? newCampaignEntryId() : ""));
  const rotateEntryId = () => {
    if (campaignsEnabled()) setEntryId(newCampaignEntryId());
  };
  return [entryId, rotateEntryId] as const;
}

function campaignComponent<Props extends object>(Component: ComponentType<Props>) {
  return (props: Props) => (campaignsEnabled() ? createElement(Component, props) : null);
}

export const BlackFridayTopBanner = campaignComponent(TopBanner);
export const ExploreBlackFridayHero =
  campaignComponent<NonNullable<Parameters<typeof ExploreHero>[0]>>(ExploreHero);
export const ExploreBlackFridaySpotlight = campaignComponent(ExploreSpotlight);
export const Magi2LaunchModal = campaignComponent(LaunchModal);
export const ModelHubCampaignLink = campaignComponent(HubLink);
