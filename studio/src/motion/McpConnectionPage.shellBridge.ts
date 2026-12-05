import { workspacePathname } from "@/shell/history";
import { readWorkspacePage } from "./navigation/workspacePageRouting";

export { translate, useI18n, useRouteDocumentTitle } from "@/shell/i18n";
export { useCloudFeatureEnabled } from "@/shell/features";
export { useCommunityLink } from "@/shell/community";
export { SettingsError, SettingsLoading } from "@/shell/settings";
export type { WorkspacePage } from "./navigation/workspacePageRouting";
export type { WorkspaceChrome } from "@/shell/chrome";
export { useAccountSummary } from "@/shell/session";
export {
  hasEntitlementModalListeners,
  openEntitlementModal,
  useCloudWebMode,
} from "@/shell/billing";
export { isDesktopApp } from "@/shell/host";

export function readCurrentWorkspacePage() {
  return readWorkspacePage(location.search, location.hash, workspacePathname());
}
