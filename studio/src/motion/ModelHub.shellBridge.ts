import { isDesktopApp } from "@/shell/host";
export { GitHubLink } from "./billing/GitHubLink";
export { useI18n } from "@/shell/i18n";
export { ModelAvatar } from "./billing/settingsPrimitives";
export { useAccountSummary } from "@/shell/session";
import { openBillingUpgrade } from "./billingSdk";
export { useCloudWebMode } from "./billingSdk";
export { BackToExploreButton } from "./navigation/BackToExploreButton";

export function openHubSignIn(cloudWeb: boolean, fallback: () => void) {
  if (cloudWeb && !isDesktopApp())
    void openBillingUpgrade({ mode: "guest", hookId: "header_signin" }, fallback);
  else fallback();
}
