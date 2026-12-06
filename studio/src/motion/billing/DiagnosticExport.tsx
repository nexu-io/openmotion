import { requestDiagnosticArchive } from "../gatewayClient";
import { Button } from "open-design-ui/button";
import * as tracking from "../pageTracking";
import { useRef, useState } from "react";
import { useI18n } from "@/shell/i18n";
import {
  browserDiagnostics,
  nextDiagnosticRequest,
  recordBrowserDiagnostic,
} from "../runtime/diagnostics";
import { useToast } from "../../hooks/useToast";
import { StudioToastViewport } from "../../components/StudioToastViewport";
import { RemixIcon } from "../../icons/RemixIcons";
import { exportDesktopDiagnosticBundle } from "@/shell/host";
import { useCloudWebMode } from "../billingSdk";
import { useMotionPortalContainer } from "../../utils/motionDom";

export function useDiagnosticExportAvailable() {
  return !useCloudWebMode();
}

export function DiagnosticExport({ desktop = false }: { desktop?: boolean } = {}) {
  const { t } = useI18n();
  const pending = useRef(false);
  const [busy, setBusy] = useState(false);
  const toast = useToast();
  const container = useMotionPortalContainer();
  async function download() {
    if (pending.current) return;
    pending.current = true;
    setBusy(true);
    if (desktop) {
      try {
        const result = await exportDesktopDiagnosticBundle();
        if (result.ok) {
          toast.showToast(t("Diagnostic logs exported"), "info", "feedback");
        } else if (!result.canceled) {
          toast.showToast(
            result.error ||
              t("Could not export diagnostics. Use the command line if Studio cannot connect."),
            "error",
            "feedback",
          );
        }
      } catch (error) {
        toast.showToast(
          error instanceof Error
            ? error.message
            : t("Could not export diagnostics. Use the command line if Studio cannot connect."),
          "error",
          "feedback",
        );
      } finally {
        pending.current = false;
        setBusy(false);
      }
      return;
    }
    const request = nextDiagnosticRequest(),
      start = performance.now();
    recordBrowserDiagnostic("activity_diagnostic_export", `request=${request} outcome=started`);
    let status = 0;
    try {
      const response = await requestDiagnosticArchive(browserDiagnostics());
      status = response.status;
      if (!response.ok)
        throw new Error(
          "Could not export diagnostics. Use the command line if Studio cannot connect.",
        );
      const blob = await response.blob();
      recordBrowserDiagnostic(
        "activity_diagnostic_export",
        `request=${request} outcome=archive_received status=${status} bytes=${blob.size} durationMs=${Math.round(performance.now() - start)}`,
      );
      const url = URL.createObjectURL(blob),
        link = container.ownerDocument.createElement("a");
      link.href = url;
      link.download =
        response.headers.get("Content-Disposition")?.match(/filename="([\w.-]+\.zip)"/)?.[1] ||
        "openmotion-diagnostics.zip";
      try {
        container.append(link);
        link.click();
        toast.showToast("Download started. Check your browser downloads.", "info", "feedback");
        recordBrowserDiagnostic(
          "activity_diagnostic_export",
          `request=${request} outcome=download_triggered durationMs=${Math.round(performance.now() - start)}`,
        );
        tracking.reportDiagnosticExport("success", performance.now() - start);
      } finally {
        link.remove();
        setTimeout(() => URL.revokeObjectURL(url), 1000);
      }
    } catch {
      recordBrowserDiagnostic(
        "diagnostic_export_failed",
        `request=${request} status=${status} durationMs=${Math.round(performance.now() - start)}`,
      );
      tracking.reportDiagnosticExport(
        status === 429 ? "rate_limited" : "failure",
        performance.now() - start,
      );
      toast.showToast(
        status === 429
          ? "Please wait 30 seconds before exporting diagnostics again."
          : "Could not export diagnostics. Use the command line if Studio cannot connect.",
        "error",
        "feedback",
      );
    } finally {
      pending.current = false;
      setBusy(false);
    }
  }
  return (
    <div className="om-card-stack">
      <Button
        variant="ghost"
        className="om-button h-auto"
        type="button"
        onClick={() => {
          tracking.reportSettingsClick("diagnostics", "export_diagnostics");
          void download();
        }}
        disabled={busy}
      >
        <RemixIcon name="download-2-line" size={15} />
        {t(busy ? "Preparing diagnostics…" : "Export diagnostic ZIP")}
      </Button>
      <p className="om-muted">
        {t(
          "Saves logs on your device with sensitive values redacted. No upload. Review the ZIP before sharing.",
        )}
      </p>
      <StudioToastViewport {...toast} />
    </div>
  );
}
