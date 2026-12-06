import { useEffect, useMemo } from "react";
import type { ShellSdk } from "@opendesignai/shell-sdk";
import type { Modality, Model, ProviderState } from "../../../shared/gateway";
import { useMotionShellSdk } from "./MotionShellProvider";
import { useMotionEvents, usePublishMotionEvent } from "./motionEvents";
import { useSessionClient } from "./sessionSdk";
import {
  gatewayRequest,
  invalidateGatewayCache,
  loadGateway,
  type CloudApiError,
  type GatewayCatalog,
} from "./gatewayClient";

export const useNotifyProvidersChanged = () => usePublishMotionEvent("motion:gateway-changed");

async function readHostCatalog(models: NonNullable<ShellSdk["models"]>, refresh?: boolean) {
  const result = await models.listModels({ refresh });
  if (result.ok ? result.data.status === "auth-required" : result.error.code === "UNAUTHORIZED") {
    const error: CloudApiError = new Error("Sign in to load the model catalog");
    error.status = 401;
    throw error;
  }
  if (!result.ok) throw new Error(result.error.message);
  if (result.data.status === "unavailable") throw new Error("Model catalog is unavailable");
  return result.data;
}

type CatalogLoader = (options?: { refresh?: boolean }) => Promise<GatewayCatalog>;
const isMediaKind = (kind: string): kind is Modality =>
  kind === "image" || kind === "video" || kind === "audio";

export function useGatewayCatalog(): CatalogLoader | undefined {
  const sdk = useMotionShellSdk();
  return useMemo(() => {
    if (sdk === undefined) return (options) => (options ? loadGateway(options) : loadGateway());
    if (sdk === null) return undefined;
    const capability = sdk.models;
    return async (options) => {
      if (!capability) throw new Error("Model catalog is unavailable");
      const [catalog, details] = await Promise.all([
        readHostCatalog(capability, options?.refresh),
        loadGateway(options).catch(() => {
          // fail-open: the host catalog is usable when Motion's generation metadata is missing.
          return undefined;
        }),
      ]);
      const routes = catalog.defaults;
      const models: Model[] = [];
      const providers = new Map<string, ProviderState>();
      const modelDetails = new Map(details?.models.map((model) => [model.id, model]));
      for (const model of catalog.models) {
        if (!model.enabled || !isMediaKind(model.kind)) continue;
        const metadata = modelDetails.get(model.id);
        const executable =
          metadata?.provider === model.provider &&
          metadata.modelId === model.modelId &&
          metadata.modality === model.kind
            ? metadata
            : undefined;
        models.push({
          ...(executable ?? { source: "live", mode: "" }),
          id: model.id,
          provider: model.provider,
          modelId: model.modelId,
          label: model.label,
          modality: model.kind,
        });
        if (!providers.has(model.provider)) {
          const status = details?.status.providers.find(({ id }) => id === model.provider);
          if (status) {
            providers.set(model.provider, status);
          } else if (!details) {
            providers.set(model.provider, {
              id: model.provider,
              label: model.provider,
              enabled: true,
              configured: true,
              available: true,
              credentialSource: "none",
              verification: "unverified",
              reason: "",
            });
          }
        }
      }
      if (models.length === 0 && details) {
        for (const provider of details.status.providers) {
          providers.set(provider.id, { ...provider, available: false });
        }
      }
      return {
        status: {
          agents: [],
          capabilities: [],
          ...details?.status,
          providers: [...providers.values()],
          routes,
        },
        models,
        defaults: routes,
        mode: catalog.gateway === "custom" ? undefined : catalog.gateway,
      };
    };
  }, [sdk]);
}

export function useCatalogChanges(onChange: () => void) {
  const sdk = useMotionShellSdk();
  const fallbackSession = useSessionClient();
  const session = sdk === undefined ? fallbackSession : sdk?.session;
  const events = useMotionEvents();
  useEffect(() => {
    let notified = false;
    const refresh = () => {
      if (notified) return;
      notified = true;
      queueMicrotask(() => {
        notified = false;
      });
      invalidateGatewayCache();
      onChange();
    };
    const offEvent = events.on("motion:gateway-changed", refresh);
    const offCatalog = sdk?.models?.on("catalogChanged", refresh);
    const offAccount = session?.on("accountChanged", refresh);
    return () => {
      offEvent();
      offCatalog?.();
      offAccount?.();
    };
  }, [events, sdk, session, onChange]);
}

export function useSyncModels() {
  const sdk = useMotionShellSdk();
  const notify = useNotifyProvidersChanged();
  return async () => {
    if (sdk === undefined) await gatewayRequest("models/catalog?refresh=true", "GET");
    else if (sdk?.models) await readHostCatalog(sdk.models, true);
    else throw new Error("Model catalog is unavailable");
    notify();
  };
}
