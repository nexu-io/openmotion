import type { GatewayStatus, Model, GenerationJob, GenerateInput } from '../../../shared/gateway';
import { getPrivateCacheEpoch, subscribePrivateCacheInvalidation } from './swrCache';
import { classifyAuthHttpError, notifyAuthRecovery } from './authRecoveryStore';
import { publishDeploymentGatewayMode } from './deploymentGatewayMode';
export type { GatewayStatus, Model, GenerationJob, GenerateInput, Modality, GeneratedAsset } from '../../../shared/gateway';

/** Server-side media gateway backing this deployment (`MODEL_GATEWAY_MODE`). */
export type GatewayMode = 'opendesign' | 'mock' | 'openrouter';

function gatewayModeOf(value: unknown): GatewayMode | undefined {
  return value === 'opendesign' || value === 'mock' || value === 'openrouter' ? value : undefined;
}

type ModelList = { models: Model[]; mode?: GatewayMode };

export type CloudApiError = Error & {
  status?: number;
  code?: string;
  errorCode?: string;
  applied?: boolean;
};

const GATEWAY_CACHE_TTL_MS = 5_000;
const cacheEnabled = typeof process === 'undefined' || (!process.env?.VITEST && process.env?.NODE_ENV !== 'test');

let cacheGeneration = 0;
let cachedGateway: { value: { status: GatewayStatus; models: Model[]; mode?: GatewayMode }; expiresAt: number } | null = null;
let inflightModels: Promise<ModelList> | null = null;
let inflightGateway: Promise<{ status: GatewayStatus; models: Model[]; mode?: GatewayMode }> | null = null;
let gatewayListenerRegistered = false;

export function invalidateGatewayCache(): void {
  cacheGeneration++;
  cachedGateway = null;
  inflightModels = null;
  inflightGateway = null;
}

subscribePrivateCacheInvalidation(invalidateGatewayCache);

function ensureGatewayInvalidationListener(): void {
  if (gatewayListenerRegistered || typeof window === 'undefined') return;
  gatewayListenerRegistered = true;
  window.addEventListener('motion:gateway-changed', invalidateGatewayCache);
  window.addEventListener('motion:account-changed', invalidateGatewayCache);
}

export async function gatewayRequest<T>(
  path: string,
  method = 'GET',
  body?: unknown,
  options?: { suppressAuthRecovery?: boolean },
): Promise<T> {
  if (method.toUpperCase() !== 'GET' && method.toUpperCase() !== 'HEAD') invalidateGatewayCache();
  const response = await fetch('/motion-api/' + path, {
    method,
    headers: body === undefined ? undefined : { 'Content-Type': 'application/json' },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  let data: Record<string, unknown> = {};
  try {
    data = (await response.json()) as Record<string, unknown>;
  } catch {
    // Non-JSON response body.
  }
  if (!response.ok) {
    const message = typeof data.error === 'string'
      ? data.error
      : data.error && typeof data.error === 'object' && typeof (data.error as { message?: unknown }).message === 'string'
        ? String((data.error as { message: string }).message)
        : `Model gateway request failed (${response.status})`;
    const code = typeof data.code === 'string'
      ? data.code
      : data.error && typeof data.error === 'object' && typeof (data.error as { code?: unknown }).code === 'string'
        ? String((data.error as { code: string }).code)
        : undefined;
    const error = new Error(message) as CloudApiError;
    error.status = response.status;
    if (code) error.code = code;
    if (typeof data.errorCode === 'string') error.errorCode = data.errorCode;
    if (data.applied === false) error.applied = false;
    const authRecovery = classifyAuthHttpError(response.status, data, message);
    const isMutating = method.toUpperCase() !== 'GET' && method.toUpperCase() !== 'HEAD';
    if (
      authRecovery &&
      (authRecovery.kind === 'auth_unavailable' || (isMutating && !options?.suppressAuthRecovery))
    ) {
      notifyAuthRecovery(authRecovery);
    }
    throw error;
  }
  return data as T;
}

export async function loadModels(options?: { refresh?: boolean }): Promise<Model[]> {
  return (await loadModelList(options)).models;
}

/** Pages through `/models`, keeping the deployment gateway mode it reports. */
function loadModelList(options?: { refresh?: boolean }): Promise<ModelList> {
  ensureGatewayInvalidationListener();
  if (!options?.refresh && inflightModels) return inflightModels;
  const epoch = getPrivateCacheEpoch();
  const run = (async () => {
    const models: Model[] = [];
    let mode: GatewayMode | undefined;
    let offset: number | null = 0;
    do {
      const query = new URLSearchParams({ offset: String(offset) });
      if (options?.refresh) query.set('refresh', 'true');
      const page: { models?: Model[]; mode?: unknown; nextOffset?: number | null } = await gatewayRequest(`models?${query.toString()}`);
      if (epoch !== getPrivateCacheEpoch()) throw new DOMException('Aborted', 'AbortError');
      if (Array.isArray(page.models)) models.push(...page.models);
      mode ??= gatewayModeOf(page.mode);
      offset = typeof page.nextOffset === 'number' ? page.nextOffset : null;
    } while (offset !== null && models.length < 5000);
    return { models, ...(mode ? { mode } : {}) };
  })();
  if (!options?.refresh) inflightModels = run;
  return run.finally(() => {
    if (inflightModels === run) inflightModels = null;
  });
}

function normalizeStatus(raw: Partial<GatewayStatus> | null | undefined): GatewayStatus {
  return {
    providers: Array.isArray(raw?.providers) ? raw.providers : [],
    agents: Array.isArray(raw?.agents) ? raw.agents : [],
    routes: raw?.routes && typeof raw.routes === 'object' ? raw.routes : {},
    capabilities: Array.isArray(raw?.capabilities) ? raw.capabilities : [],
    ...(typeof raw?.consoleUrl === 'string' && raw.consoleUrl ? { consoleUrl: raw.consoleUrl } : {}),
  };
}

export async function loadGateway(options?: { refresh?: boolean }): Promise<{ status: GatewayStatus; models: Model[]; mode?: GatewayMode }> {
  ensureGatewayInvalidationListener();
  const refresh = Boolean(options?.refresh);
  if (refresh) {
    invalidateGatewayCache();
  } else {
    if (cacheEnabled && cachedGateway && cachedGateway.expiresAt > Date.now()) {
      return cachedGateway.value;
    }
    if (inflightGateway) return inflightGateway;
  }
  const suffix = refresh ? '?refresh=true' : '';
  const generation = cacheGeneration;
  const epoch = getPrivateCacheEpoch();
  const current = () => { if (epoch !== getPrivateCacheEpoch()) throw new DOMException('Aborted', 'AbortError'); };
  const loadCapabilities = () => { current(); return gatewayRequest<Partial<GatewayStatus>>('models/capabilities'); };
  const loadFallbackModels = () => { current(); return loadModelList(refresh ? { refresh: true } : undefined); };
  const run = Promise.all([
    gatewayRequest<Partial<GatewayStatus>>(`models/status${suffix}`)
      .then(res => (Array.isArray(res?.providers) ? res : loadCapabilities().catch(() => res)))
      .catch(loadCapabilities),
    gatewayRequest<{ models?: Model[]; mode?: GatewayMode }>(`models/catalog${suffix}`)
      .then(async (res): Promise<ModelList> => {
        if (Array.isArray(res?.models)) return res as ModelList;
        const fallback = await loadFallbackModels();
        return { models: fallback.models, mode: gatewayModeOf(res?.mode) ?? fallback.mode };
      })
      // A rejected catalog still learns the deployment gateway mode from the `/models` fallback.
      .catch(loadFallbackModels),
  ]).then(([rawStatus, catalog]) => {
    current();
    const result = {
      status: normalizeStatus(rawStatus),
      models: Array.isArray(catalog.models) ? catalog.models : [],
      mode: gatewayModeOf(catalog.mode),
    };
    if (result.mode) publishDeploymentGatewayMode(result.mode);
    if (cacheEnabled && generation === cacheGeneration) {
      cachedGateway = { value: result, expiresAt: Date.now() + GATEWAY_CACHE_TTL_MS };
    }
    return result;
  });
  inflightGateway = run;
  return run.finally(() => {
    if (inflightGateway === run) inflightGateway = null;
  });
}
/** Shared entry point for future property panels and other editor consumers. */
export function generateAsset(input: GenerateInput) {
  return gatewayRequest<{ job: GenerationJob }>('models/generate', 'POST', input);
}
