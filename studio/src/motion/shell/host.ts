import { isDesktopApp as isDesktopShell } from "../../utils/desktopHost";
import { runtimeMode } from "../hostRuntime";

export {
  exportDesktopDiagnosticBundle,
  getDesktopHostBridge,
  openExternalUrl,
  subscribeDesktopMenuActions,
  syncDesktopTheme,
  useDesktopChrome,
} from "../../utils/desktopHost";

export function isDesktopApp(): boolean {
  const mode = runtimeMode();
  return mode === undefined ? isDesktopShell() : mode === "desktop";
}
