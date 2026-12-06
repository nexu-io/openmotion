export { templateRepositoryUrl } from "./runtime/githubRepository";
export { useI18n } from "@/shell/i18n";
export { useOptionalWorkspaceChrome } from "./runtime/WorkspaceChromeContext";
export { useAccountSummary } from "@/shell/session";
import { openBillingUpgrade } from "./billingSdk";
export { useCloudWebMode } from "./billingSdk";

export function openTemplateSignIn() {
  void openBillingUpgrade({ mode: "guest", hookId: "template_use" });
}
