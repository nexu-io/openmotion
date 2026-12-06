export type { EntitlementHookId } from "../../../shared/entitlement-hooks";

export type EntitlementGateReason =
  | "guest_signin"
  | "plan_locked"
  | "insufficient_credits"
  | "quota_exhausted"
  | "resolution_locked"
  | "session_expired"
  | "other";

export interface EntitlementAttributionContext {
  modelId?: string;
  modelProvider?: string;
  modality?: "image" | "video" | "audio";
  studioId?: string;
  sceneId?: string;
  gateReason?: EntitlementGateReason;
  userPlan?: string;
}

const SLUG_RE = /^(?=.{1,64}$)[A-Za-z0-9]+(?:-[A-Za-z0-9]+)*$/;
const CODE_RE = /^[A-Za-z0-9_.-]{1,128}$/;

function cleanSlug(value?: string | null): string | undefined {
  if (!value) return undefined;
  const normalized = value
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9-]+/g, "-")
    .replace(/-+/g, "-")
    .replace(/^-|-$/g, "");
  return SLUG_RE.test(normalized) ? normalized : undefined;
}

function cleanCode(value?: string | null): string | undefined {
  if (!value) return undefined;
  const normalized = value
    .trim()
    .replace(/[^A-Za-z0-9_.-]+/g, "_")
    .slice(0, 128);
  return CODE_RE.test(normalized) ? normalized : undefined;
}

/** Convert optional attribution context into schema-safe tracking properties. */
export function entitlementAttributionFields(context?: EntitlementAttributionContext) {
  if (!context) return {};
  const modelId = cleanCode(context.modelId);
  const modelProvider = cleanSlug(context.modelProvider);
  const studioId = cleanSlug(context.studioId);
  const sceneId = cleanSlug(context.sceneId);
  const userPlan = cleanCode(context.userPlan?.toLowerCase());
  return {
    ...(context.gateReason ? { gate_reason: context.gateReason } : {}),
    ...(userPlan ? { user_plan: userPlan } : {}),
    ...(context.modality ? { modality: context.modality } : {}),
    ...(studioId ? { studio_id: studioId } : {}),
    ...(sceneId ? { scene_id: sceneId } : {}),
    ...(modelProvider ? { model_provider: modelProvider } : {}),
    ...(modelId ? { model_id: modelId } : {}),
  };
}
