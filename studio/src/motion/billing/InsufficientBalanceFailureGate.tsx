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

export function InsufficientBalanceFailureGate({
  hookId = "failure_card_topup",
  attribution,
}: {
  hookId?: EntitlementHookId;
  attribution?: EntitlementAttributionContext;
}) {
  const { t } = useI18n();
  const { resolvedAttr, attrFields, nextClickEntry } = useGateAttribution(
    hookId,
    attribution,
    "insufficient_credits",
  );

  return (
    <div className="om-entitlement-gate" data-tone="warning" role="alert">
      <div className="om-entitlement-gate-copy">
        <strong>{t("Not enough credits to generate")}</strong>
        <p className="om-muted">
          {t(
            "Your prompt and references are preserved with no charge. Add credits or lower settings to retry.",
          )}
        </p>
      </div>
      <div className="om-entitlement-gate-actions">
        <Button
          variant="plain"
          className="om-button h-auto"
          data-primary
          onClick={() => {
            const clickedEntryId = nextClickEntry();
            trackGateClick({
              page_name: "creative_studio",
              area: "entitlement_gate",
              element: "open_pricing",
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
          }}
        >
          <RemixIcon name="bank-card-line" size={15} />
          {t("Add credits")}
        </Button>
      </div>
    </div>
  );
}
