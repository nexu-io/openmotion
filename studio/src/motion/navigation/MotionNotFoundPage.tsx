import { useContext } from "react";
import { Button } from "open-design-ui/button";
import { useI18n } from "@/shell/i18n";
import { StandaloneSlotsContext } from "../StandaloneSlotsContext";

export function MotionNotFoundPage({ onExplore }: { onExplore: () => void }) {
  const { notFoundPage: StandaloneNotFound } = useContext(StandaloneSlotsContext);
  const { t } = useI18n();
  if (StandaloneNotFound) return <StandaloneNotFound onExplore={onExplore} />;
  return (
    <section className="om-not-found">
      <div className="om-not-found-content">
        <span className="om-not-found-code" aria-hidden="true">
          404
        </span>
        <h1 className="om-not-found-title">{t("Page not found")}</h1>
        <div className="om-not-found-actions">
          <Button variant="primary" size="lg" className="om-not-found-action" onClick={onExplore}>
            {t("Back to Explore")}
          </Button>
        </div>
      </div>
    </section>
  );
}
