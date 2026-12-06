import { useEffect, useMemo, useRef } from "react";
import { newCampaignEntryId } from "../campaignAttribution";
import {
  entitlementAttributionFields,
  type EntitlementAttributionContext,
  type EntitlementHookId,
} from "../entitlementAttribution";

export function trackGateClick(
  payload: {
    page_name: "creative_studio" | "assets";
    area: "entitlement_gate";
    element: "sign_in" | "view_plans" | "select_model" | "open_pricing";
    hook_id: EntitlementHookId;
    entry_id?: string;
  } & ReturnType<typeof entitlementAttributionFields>,
) {
  if (typeof window === "undefined") return;
  void import("@/shell/tracking").then(({ trackMotion }) => trackMotion("ui_click", payload));
}

function trackGateImpression(
  payload: {
    page_name: "creative_studio" | "assets";
    area: "entitlement_gate";
    element: "banner";
    hook_id: EntitlementHookId;
    entry_id: string;
  } & ReturnType<typeof entitlementAttributionFields>,
) {
  if (typeof window === "undefined") return;
  void import("@/shell/tracking").then(({ trackMotion }) => trackMotion("surface_view", payload));
}

export function useGateAttribution(
  hookId: EntitlementHookId,
  attribution: EntitlementAttributionContext | undefined,
  defaultReason: EntitlementAttributionContext["gateReason"],
) {
  const {
    gateReason = defaultReason,
    modelId,
    modelProvider,
    modality,
    sceneId,
    studioId,
    userPlan,
  } = attribution ?? {};
  const resolvedAttr = useMemo(
    () => ({ gateReason, modelId, modelProvider, modality, sceneId, studioId, userPlan }),
    [gateReason, modelId, modelProvider, modality, sceneId, studioId, userPlan],
  );
  const entryId = useRef<string>(newCampaignEntryId());
  const attrFields = useMemo(() => entitlementAttributionFields(resolvedAttr), [resolvedAttr]);
  useEffect(() => {
    trackGateImpression({
      page_name: "creative_studio",
      area: "entitlement_gate",
      element: "banner",
      hook_id: hookId,
      entry_id: entryId.current,
      ...attrFields,
    });
  }, [hookId, attrFields]);
  function nextClickEntry() {
    const clicked = entryId.current;
    entryId.current = newCampaignEntryId();
    return clicked;
  }
  return { resolvedAttr, attrFields, nextClickEntry };
}
