import { OPENROUTER_CREDIT_ERROR_MESSAGE, type GenerationJob } from '../../../shared/gateway';
import type { GatewayMode } from './gatewayClient';

export type JobBillingAction = 'topup' | 'upgrade';

const PLAN_ENTITLEMENT_ERROR_CODES = new Set([
  'tier_model_not_entitled',
  'tier_request_kind_not_entitled',
  'model_access_denied',
]);

export function formatGenerationJobError(
  error: string | undefined,
  t: (key: string) => string,
): string | undefined {
  if (!error) return undefined;
  if (error.startsWith('SAVE_NOT_AVAILABLE:')) {
    return t('The retained files are missing, changed or unreadable. Saving cannot be retried. No new generation was requested.');
  }
  if (error.startsWith('CODEX_IMAGE_PROXY_AUTH_REQUIRED:')) {
    return t('The local Codex proxy requires its own authentication. In Codex settings, select the configured proxy provider and check its endpoint and credentials. Signing in again alone will not fix a missing proxy key. Your original asset is unchanged; no automatic retry was made.');
  }
  if (error.startsWith('CODEX_IMAGE_AUTH_REQUIRED:')) {
    return t('The configured Codex image service rejected authorization. Check the active provider, endpoint and authentication in Codex settings; sign in again only if your account session has expired. Your original asset is unchanged; no automatic retry was made.');
  }
  if (error.startsWith('ASSET_MEDIA_RUNTIME_NOT_READY:')) {
    return t('Local media components are unavailable. Prepare or repair this installation, then submit again. No model request was made; your original asset is unchanged.');
  }
  return t(error);
}

export function jobErrorCode(job: GenerationJob): string | undefined {
  if (typeof job.errorCode === 'string' && job.errorCode) return job.errorCode;
  const err = job.result && typeof job.result === 'object' && !Array.isArray(job.result)
    ? (job.result as { error?: unknown }).error
    : undefined;
  if (err && typeof err === 'object' && !Array.isArray(err)) {
    const code = (err as { code?: unknown }).code;
    if (typeof code === 'string' && code) return code;
  }
  return undefined;
}

/**
 * In MODEL_GATEWAY_MODE=openrouter a credit failure belongs to the deployment's OpenRouter key: the operator adds
 * credits there, so it never maps to an OpenDesign balance top-up.
 */
export function isOpenRouterCreditFailure(job: GenerationJob, gatewayMode: GatewayMode | undefined): boolean {
  if (gatewayMode !== 'openrouter' || job.state !== 'failed') return false;
  const error = job.error ?? '';
  return jobErrorCode(job) === 'insufficient_balance'
    || error === OPENROUTER_CREDIT_ERROR_MESSAGE
    || /\b402\b|insufficient[\s_-]?(balance|credits?|funds)|out of credits|not enough credits/i.test(error);
}

/** Failure text for a job card, naming the deployment OpenRouter key for OpenRouter credit failures. */
export function formatJobFailure(
  job: GenerationJob,
  t: (key: string) => string,
  gatewayMode: GatewayMode | undefined,
): string | undefined {
  return isOpenRouterCreditFailure(job, gatewayMode)
    ? t(OPENROUTER_CREDIT_ERROR_MESSAGE)
    : formatGenerationJobError(job.error, t);
}

export function jobBillingAction(job: GenerationJob, gatewayMode?: GatewayMode): JobBillingAction | null {
  if (job.state !== 'failed') return null;
  // OpenRouter deployments bill the deployment key; OpenDesign top-ups and plans do not apply.
  if (gatewayMode === 'openrouter') return null;
  const code = jobErrorCode(job);
  if (code === 'insufficient_balance') return 'topup';
  if (code && PLAN_ENTITLEMENT_ERROR_CODES.has(code)) return 'upgrade';
  const error = job.error ?? '';
  if (error.startsWith('Your OpenDesign balance is too low')) return 'topup';
  if (error.startsWith('Your OpenDesign plan does not include this model.')) return 'upgrade';
  return null;
}
