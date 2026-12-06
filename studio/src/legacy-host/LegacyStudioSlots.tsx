import type { ComponentProps, ReactNode } from "react";
import { StudioConnectionToast } from "../legacy-shell/components/StudioConnectionToast";
import { StandaloneHeaderActions, StandaloneHeaderBrand } from "../motion/shell/applicationChrome";
import { useAccountSummary } from "../legacy-shell/settings/AccountSettings";
import { Magi2LaunchModal } from "../motion/campaign";
import { AuthRecoveryNotice } from "../legacy-shell/session/authRecovery";
import { DesktopUpdatePrompt } from "../legacy-shell/chrome/DesktopUpdatePrompt";
import { EntitlementModalHost } from "../legacy-shell/billing/EntitlementModalHost";
import { StandaloneSlotsContext } from "../motion/StandaloneSlotsContext";
import { lazyPage } from "../motion/router/lazyPages";
import { WorkspaceGoogleOneTap } from "./WorkspaceGoogleOneTap";

export function LegacyMagi2Modal(props: ComponentProps<typeof Magi2LaunchModal>) {
  const { account } = useAccountSummary({ eager: false });
  return <Magi2LaunchModal {...props} consoleUrl={account?.consoleUrl} />;
}

const slots = {
  headerBrand: StandaloneHeaderBrand,
  headerActions: StandaloneHeaderActions,
  frameOverlays: ({ reconnecting }: { reconnecting: boolean }) => (
    <>
      <StudioConnectionToast reconnecting={reconnecting} />
      <DesktopUpdatePrompt />
    </>
  ),
  googleOneTap: WorkspaceGoogleOneTap,
  authNotice: AuthRecoveryNotice,
  entitlementHost: EntitlementModalHost,
  magi2Modal: LegacyMagi2Modal,
  settingsPage: lazyPage("settings", () =>
    import("../legacy-shell/settings/SettingsCenter").then(({ SettingsCenter }) => ({
      default: SettingsCenter,
    })),
  ),
  notFoundPage: lazyPage("notFound", () =>
    import("../legacy-shell/chrome/NotFoundPage").then(({ NotFoundPage }) => ({
      default: NotFoundPage,
    })),
  ),
};

export function LegacyStudioSlots({ children }: { children: ReactNode }) {
  return (
    <StandaloneSlotsContext.Provider value={slots}>{children}</StandaloneSlotsContext.Provider>
  );
}
