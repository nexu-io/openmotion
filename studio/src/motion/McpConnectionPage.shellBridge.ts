import { hasEntitlementModalListeners, openEntitlementModal } from "@/shell/billing";
import { isDesktopApp } from "@/shell/host";
import { requestSignIn, useStandaloneSession } from "./sessionSdk";
import { workspacePathname } from "@/shell/history";
import { readWorkspacePage } from "./navigation/workspacePageRouting";

export { translate, useI18n, useRouteDocumentTitle } from "@/shell/i18n";
export { useCloudFeatureEnabled } from "@/shell/features";
export { useCommunityLink } from "@/shell/community";
export { SettingsError, SettingsLoading } from "@/shell/settings";
export type { WorkspacePage } from "./navigation/workspacePageRouting";
export type { WorkspaceChrome } from "@/shell/chrome";
export { useAccountSummary } from "@/shell/session";
export { useCloudWebMode } from "@/shell/billing";

export function useMcpSignIn(cloudWeb: boolean) {
  const standalone = useStandaloneSession();
  return () => {
    if (!standalone) {
      void requestSignIn({ hookId: "mcp_oauth" });
      return true;
    }
    if (!cloudWeb || isDesktopApp() || !hasEntitlementModalListeners()) return false;
    openEntitlementModal({ mode: "guest", hookId: "mcp_oauth" });
    return true;
  };
}

export function readCurrentWorkspacePage(pathname = workspacePathname()) {
  return readWorkspacePage(location.search, location.hash, pathname);
}
