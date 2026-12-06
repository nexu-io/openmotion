import type { ComponentProps, ReactNode } from "react";
import { StudioConnectionToast } from "../components/StudioConnectionToast";
import { StandaloneHeaderActions, StandaloneHeaderBrand } from "../motion/ApplicationChrome";
import { useAccountSummary } from "../motion/AccountSettings";
import { Magi2LaunchModal } from "../motion/campaign";
import { AuthRecoveryNotice } from "../motion/authRecovery";
import { DesktopUpdatePrompt } from "../motion/DesktopUpdatePrompt";
import { EntitlementModalHost } from "../motion/EntitlementModalHost";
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
    import("../motion/SettingsCenter").then(({ SettingsCenter }) => ({ default: SettingsCenter })),
  ),
  notFoundPage: lazyPage("notFound", () =>
    import("../motion/NotFoundPage").then(({ NotFoundPage }) => ({ default: NotFoundPage })),
  ),
};

export function LegacyStudioSlots({ children }: { children: ReactNode }) {
  return (
    <StandaloneSlotsContext.Provider value={slots}>{children}</StandaloneSlotsContext.Provider>
  );
}
