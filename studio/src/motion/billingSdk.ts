import type {
  BillingSummary,
  CheckoutRequest,
  ResolutionTier,
  UpgradeRequest,
} from "@opendesignai/contracts";
import { useEffect, useState } from "react";
import { useCloudDisklessMode, getCachedCloudDisklessMode } from "./runtime/cloudRuntime";
import { getShellSdk, isStandaloneSession, useHostedDisklessMode, useShellSdk } from "./sessionSdk";

export function useCloudWebMode() {
  const local = useCloudDisklessMode();
  return useHostedDisklessMode() ?? local;
}

export { getCachedCloudDisklessMode as isCloudWebMode };

export function useBillingAvailable() {
  return Boolean(useShellSdk());
}

export async function openBillingUpgrade(request: UpgradeRequest, fallback?: () => void) {
  const result = await getShellSdk()?.billing.openUpgrade(
    isStandaloneSession()
      ? request
      : {
          ...request,
          entryId: request.entryId ?? crypto.randomUUID(),
          attribution: { placement: request.hookId, ...request.attribution },
        },
  );
  if (result?.ok && result.data.opened) return true;
  fallback?.();
  return false;
}

export function openBillingCheckout(request: CheckoutRequest) {
  return getShellSdk()?.billing.openCheckout({
    ...request,
    entryId: request.entryId ?? crypto.randomUUID(),
    attribution: { placement: request.hookId, ...request.attribution },
  });
}

export function useBillingSummary(enabled = true): BillingSummary | undefined {
  const billing = useShellSdk()?.billing;
  const [snapshot, setSnapshot] = useState<{ billing: typeof billing; summary?: BillingSummary }>();
  useEffect(() => {
    if (!billing || !enabled) return;
    let current = true;
    let changed = false;
    const unsubscribe = billing.on("summaryChanged", (summary) => {
      changed = true;
      setSnapshot({ billing, summary });
    });
    void billing.getSummary().then((result) => {
      if (current && !changed) {
        setSnapshot({ billing, summary: result.ok ? result.data : undefined });
      }
    });
    return () => {
      current = false;
      unsubscribe();
    };
  }, [billing, enabled]);
  return enabled && snapshot?.billing === billing ? snapshot?.summary : undefined;
}

export function useResolutionCap(
  enabled: boolean,
  modelId: string | undefined,
  summary: BillingSummary | undefined,
): ResolutionTier | undefined {
  const billing = useShellSdk()?.billing;
  const [result, setResult] = useState<{
    billing: typeof billing;
    modelId: string | undefined;
    summary: BillingSummary | undefined;
    cap: ResolutionTier | null;
  }>();
  useEffect(() => {
    if (!billing || !enabled || summary?.available === false) return;
    let current = true;
    void billing.getResolutionCap({ modelId }).then((response) => {
      if (current) {
        setResult({ billing, modelId, summary, cap: response.ok ? response.data.cap : null });
      }
    });
    return () => {
      current = false;
    };
  }, [billing, enabled, modelId, summary]);
  if (
    !enabled ||
    !result ||
    result.billing !== billing ||
    result.modelId !== modelId ||
    result.summary !== summary
  ) {
    return undefined;
  }
  return result.cap ?? undefined;
}
