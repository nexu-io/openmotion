// Copied from studio/src/motion/EntitlementTouchpointCards.tsx at cea784f2b.
import { Button } from "open-design-ui/button";
import { RemixIcon } from "../../icons/RemixIcons";
import { useI18n } from "@/shell/i18n";
import { openBillingUpgrade } from "../billingSdk";
import "./EntitlementTouchpointCards.css";
import { trackGateClick } from "./gateAttribution";

export function AssetsGuestEmptyState() {
  const { t } = useI18n();
  return (
    <section
      className="om-assets-guest-empty"
      aria-label={t("Sign in to access your asset library")}
    >
      <div className="om-assets-guest-icon" aria-hidden="true">
        <RemixIcon name="folder-open-line" size={28} />
      </div>
      <h2 className="om-title">{t("Sign in to access your asset library")}</h2>
      <p className="om-muted">
        {t(
          "Your generated images, videos, audio clips, and reusable media stay synced across devices once you sign in.",
        )}
      </p>
      <Button
        variant="plain"
        className="om-button h-auto"
        data-primary
        onClick={() => {
          trackGateClick({
            page_name: "assets",
            area: "entitlement_gate",
            element: "sign_in",
            hook_id: "assets_empty",
          });
          void openBillingUpgrade({ mode: "guest", hookId: "assets_empty" });
        }}
      >
        <RemixIcon name="login-box-line" size={16} />
        {t("Sign in with OpenDesign")}
      </Button>
    </section>
  );
}
