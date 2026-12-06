import { isDesktopApp as isDesktopShell } from "../../utils/platformHost";
import { runtimeMode } from "../hostRuntime";

export {
  exportDesktopDiagnosticBundle,
  getDesktopHostBridge,
  openBillingAndRefreshOnFocus,
  openExternalUrl,
  startDesktopBrowserLogin,
  subscribeDesktopMenuActions,
  syncDesktopTheme,
  useDesktopChrome,
} from "../../utils/platformHost";

export function isDesktopApp(): boolean {
  const mode = runtimeMode();
  return mode === undefined ? isDesktopShell() : mode === "desktop";
}
