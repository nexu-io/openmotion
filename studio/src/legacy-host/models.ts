import { hostErr, hostOk, provideCapability, type ModelCatalog } from "@opendesignai/contracts";
import { loadGateway, type CloudApiError } from "../motion/gatewayClient";

export const legacyModels = provideCapability("models@1", {
  async listModels({ kind, refresh }) {
    try {
      const { models, status, defaults, mode } = await loadGateway({ refresh });
      const entries = models
        .filter((model) => !kind || model.modality === kind)
        .map(({ id, provider, modelId, label, modality }) => ({
          id,
          provider,
          modelId,
          label,
          kind: modality,
          enabled: true,
        }));
      return hostOk<ModelCatalog>({
        status: entries.length > 0 ? "ready" : "empty",
        gateway: mode,
        models: entries,
        defaults: defaults ?? status.routes,
      });
    } catch (error) {
      const failure = error as CloudApiError;
      if (failure?.status === 401)
        return hostOk<ModelCatalog>({ status: "auth-required", models: [], defaults: {} });
      return hostErr("EXEC_FAILED", failure?.message ?? "Could not load the model catalog");
    }
  },
});
