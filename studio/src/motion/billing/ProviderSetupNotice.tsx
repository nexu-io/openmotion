import { Button } from "open-design-ui/button";
import { useState, type MouseEvent, type ReactNode } from "react";
import type { GatewayStatus, Model, ProviderState } from "../../../../shared/gateway";
import { useI18n } from "@/shell/i18n";
import { RemixIcon } from "../../icons/RemixIcons";
import { openBillingCheckout } from "../billingSdk";
import { useStandaloneSession } from "../sessionSdk";
import { buildSubscriptionUrl } from "../runtime/accountOffer";
import { markExternalCheckoutPending as markNativeCheckoutPending } from "../runtime/entitlementModalBus";
import * as tracking from "../pageTracking";

export function ProviderSetupNotice({
  message,
  children,
}: {
  message: string;
  children: ReactNode;
}) {
  return (
    <div className="om-creation-setup om-provider-setup" role="status">
      <RemixIcon name="information-line" size={18} />
      <p className="om-muted">{message}</p>
      <div className="om-control-row">{children}</div>
    </div>
  );
}

export function isUnifiedCloudGateway(providers: readonly ProviderState[] | undefined): boolean {
  return Boolean(
    providers?.length &&
    providers.every(
      (provider) => provider.id === "opendesign" && provider.credentialSource === "environment",
    ),
  );
}

export function isCloudEmptyCatalog(
  gateway: { status: GatewayStatus; models: Model[]; mode?: "opendesign" | "mock" } | undefined,
  compatibleCount: number,
): boolean {
  if (!gateway || compatibleCount > 0) return false;
  const providers = gateway.status.providers;
  if (!providers.some((provider) => provider.id === "opendesign")) return false;
  return providers.every((provider) => !provider.available);
}

export function CloudEmptyModelsNotice({
  consoleUrl,
  boxed = false,
  mediaIncluded = false,
  syncing = false,
  onSyncModels,
  onOpenSubscription,
}: {
  consoleUrl?: string;
  boxed?: boolean;
  mediaIncluded?: boolean;
  syncing?: boolean;
  onSyncModels?: () => void;
  onOpenSubscription: () => void;
}) {
  const { t } = useI18n();
  const standalone = useStandaloneSession();
  const [entryId, setEntryId] = useState(() => crypto.randomUUID());
  const href =
    standalone && !mediaIncluded
      ? buildSubscriptionUrl(consoleUrl, undefined, { entryId })
      : undefined;
  const message = t(
    mediaIncluded
      ? "No media models available yet. Check your OpenDesign plan or sync models in Settings."
      : "Your OpenDesign workspace currently has no available image, video or audio models. Upgrade to Plus to unlock multimodal generation, then sync models.",
  );
  const openUpgrade = (event: MouseEvent) => {
    tracking.reportSettingsClick("provider_detail", "view_plans", { entry_id: entryId });
    setEntryId(crypto.randomUUID());
    if (
      href &&
      (event.button === 1 || event.ctrlKey || event.metaKey || event.shiftKey || event.altKey)
    ) {
      markNativeCheckoutPending("studio_free_gate", entryId);
      return;
    }
    event.preventDefault();
    void openBillingCheckout({
      url: href,
      hookId: "studio_free_gate",
      entryId,
      attribution: { placement: "provider_detail" },
    });
  };
  const upgradeLabel = (
    <>
      <RemixIcon name="sparkling-line" size={15} />
      {t("Upgrade to Plus")}
      <RemixIcon name="external-link-line" size={14} />
    </>
  );
  const actions = (
    <>
      {mediaIncluded ? (
        onSyncModels && (
          <Button
            type="button"
            variant="ghost"
            className="om-button h-auto"
            data-primary
            disabled={syncing}
            onClick={onSyncModels}
          >
            <RemixIcon
              name={syncing ? "loader-4-line" : "refresh-line"}
              size={15}
              className={syncing ? "animate-spin motion-reduce:animate-none" : undefined}
            />
            {t("Sync models")}
          </Button>
        )
      ) : href ? (
        <a
          className="om-button"
          data-primary
          href={href}
          target="_blank"
          rel="noreferrer"
          onClick={openUpgrade}
          onAuxClick={(event) => {
            if (event.button === 1) openUpgrade(event);
          }}
        >
          {upgradeLabel}
        </a>
      ) : (
        <Button
          type="button"
          variant="plain"
          className="om-button h-auto"
          data-primary
          onClick={openUpgrade}
        >
          {upgradeLabel}
        </Button>
      )}
      <Button
        type="button"
        variant="ghost"
        className="om-button h-auto"
        onClick={onOpenSubscription}
      >
        {t("Check account & plan")}
      </Button>
    </>
  );
  if (boxed) {
    return (
      <div data-empty-models="true">
        <ProviderSetupNotice message={message}>{actions}</ProviderSetupNotice>
      </div>
    );
  }
  return (
    <div className="om-creation-setup" role="status" data-empty-models="true">
      <RemixIcon name="information-line" size={18} />
      <p className="om-muted">{message}</p>
      <div className="om-control-row">{actions}</div>
    </div>
  );
}
