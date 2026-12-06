// Copied from studio/src/motion/EntitlementTouchpointCards.tsx at cea784f2b.
import { Button } from "open-design-ui/button";
import { RemixIcon } from "../../icons/RemixIcons";
import { useI18n } from "@/shell/i18n";
import { openBillingUpgrade } from "../billingSdk";
import "./EntitlementTouchpointCards.css";
import {
  type EntitlementAttributionContext,
  type EntitlementHookId,
} from "../entitlementAttribution";
import { trackGateClick, useGateAttribution } from "./gateAttribution";
import { useBlackFridayActive } from "../campaign";
import offerStyles from "../GenerationOffer.module.css";

export function FreePlanGenerationGate({
  onOpenProviders,
  hookId = "studio_free_gate",
  attribution,
}: {
  onOpenProviders?: () => void;
  hookId?: EntitlementHookId;
  attribution?: EntitlementAttributionContext;
}) {
  const { t } = useI18n();
  const blackFriday = useBlackFridayActive();
  const { resolvedAttr, attrFields, nextClickEntry } = useGateAttribution(
    hookId,
    attribution,
    "plan_locked",
  );

  const openUpgradeModal = () => {
    const clickedEntryId = nextClickEntry();
    trackGateClick({
      page_name: "creative_studio",
      area: "entitlement_gate",
      element: "view_plans",
      hook_id: hookId,
      entry_id: clickedEntryId,
      ...attrFields,
    });
    void openBillingUpgrade({
      mode: "upgrade",
      hookId,
      entryId: clickedEntryId,
      attribution: resolvedAttr,
    });
  };

  if (blackFriday) {
    const isImage = resolvedAttr.modality === "image";
    const title = t(
      isImage
        ? "7 days of unlimited flagship image generation"
        : "Black Friday: up to 50% off your first year",
    );
    const details = t(
      isImage ? "Annual Pro & Max · Up to 50% off" : "Enjoy this offer with Plus or higher",
    );
    return (
      <section
        className={`om-entitlement-gate ${offerStyles.card}`}
        data-generation-offer="upgrade"
        role="status"
        aria-label={title}
      >
        <h3>{title}</h3>
        <p title={details}>{details}</p>
        <Button variant="plain" onClick={openUpgradeModal}>
          {t("Upgrade", undefined, "generation offer")}
          <RemixIcon name="arrow-right-up-line" size={12} />
        </Button>
        {onOpenProviders && (
          <div className="om-entitlement-gate-secondary">
            <Button
              variant="plain"
              className="om-entitlement-gate-secondary"
              onClick={onOpenProviders}
            >
              {t("Use own API key")}
            </Button>
          </div>
        )}
      </section>
    );
  }

  return (
    <div className="om-entitlement-gate" role="status">
      <div className="om-entitlement-gate-copy">
        <strong>{t("Upgrade to Plus for hosted media models")}</strong>
        <p className="om-muted">
          {t(
            "Your current plan does not include OpenDesign hosted image, video, or audio generation.",
          )}
        </p>
      </div>
      <div className="om-entitlement-gate-actions">
        <Button
          variant="plain"
          className="om-button h-auto"
          data-primary
          onClick={openUpgradeModal}
        >
          <RemixIcon name="sparkling-line" size={15} />
          {t("Upgrade to Plus")}
        </Button>
        {onOpenProviders && (
          <Button variant="plain" className="om-button h-auto" onClick={onOpenProviders}>
            {t("Use own API key")}
          </Button>
        )}
      </div>
    </div>
  );
}
