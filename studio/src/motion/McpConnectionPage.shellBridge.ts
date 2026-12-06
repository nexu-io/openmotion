import { openBillingUpgrade } from "./billingSdk";
import { isDesktopApp } from "@/shell/host";
import { requestSignIn, useStandaloneSession } from "./sessionSdk";
import { workspacePathname } from "@/shell/history";
import { readWorkspacePage, type WorkspacePage } from "./navigation/workspacePageRouting";

export { translate, useI18n, useRouteDocumentTitle } from "@/shell/i18n";
export { useCloudFeatureEnabled } from "@/shell/features";
export { useCommunityLink } from "@/shell/community";
export { SettingsError, SettingsLoading } from "./billing/settingsPrimitives";
export type { WorkspacePage } from "./navigation/workspacePageRouting";
export type { WorkspaceChrome } from "@/shell/chrome";
export { useAccountSummary } from "@/shell/session";
export { useCloudWebMode } from "./billingSdk";

export function useMcpSignIn(
  cloudWeb: boolean,
  changeRoute: (patch: Partial<WorkspacePage>) => void,
) {
  const standalone = useStandaloneSession();
  return () => {
    if (!standalone) {
      void requestSignIn({ hookId: "mcp_oauth" });
      return;
    }
    const fallback = () =>
      changeRoute({ settings: "account", assets: false, skills: false, templates: false });
    if (cloudWeb && !isDesktopApp())
      void openBillingUpgrade({ mode: "guest", hookId: "mcp_oauth" }, fallback);
    else fallback();
  };
}

export function readCurrentWorkspacePage(pathname = workspacePathname()) {
  return readWorkspacePage(location.search, location.hash, pathname);
}
