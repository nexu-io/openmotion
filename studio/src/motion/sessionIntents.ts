import { isInAppPath, type AuthFailure, type PendingIntent } from "@opendesignai/contracts";
import type { AuthPendingDraft } from "./runtime/authRecoveryStore";
import { getSessionClient } from "./sessionSdk";

type DraftInput = Omit<AuthPendingDraft, "savedAt" | "returnTo" | "idempotencyKey"> & {
  returnTo?: string;
  idempotencyKey?: string;
};

export type ResumableDraft = Omit<AuthPendingDraft, "savedAt">;

const motionActions = {
  create_project: true,
  start_session: true,
  use_template: true,
  open_template_project: true,
  open_editor: true,
  save_edit: true,
  generic: true,
} satisfies Record<AuthPendingDraft["action"], true>;

export function readMotionDraft(intent: PendingIntent | null): ResumableDraft | null {
  if (!intent?.idempotencyKey || !Object.hasOwn(motionActions, intent.action)) return null;
  return {
    ...readIntentData(intent),
    action: intent.action as AuthPendingDraft["action"],
    returnTo: intent.returnTo,
    idempotencyKey: intent.idempotencyKey,
  };
}

export function readIntentData(intent: PendingIntent) {
  const { templateId, instruction, projectId, homeDraftSnapshot, autoResume } = intent.data ?? {};
  return {
    templateId: typeof templateId === "string" ? templateId : undefined,
    instruction: typeof instruction === "string" ? instruction : undefined,
    projectId: typeof projectId === "string" ? projectId : undefined,
    homeDraftSnapshot:
      typeof homeDraftSnapshot === "string" || homeDraftSnapshot === null
        ? homeDraftSnapshot
        : undefined,
    autoResume: autoResume === true,
  };
}

export function pendingIntent(input: DraftInput, previous?: PendingIntent | null): PendingIntent {
  const {
    action,
    idempotencyKey,
    returnTo,
    templateId,
    instruction,
    projectId,
    homeDraftSnapshot,
    autoResume,
  } = input;
  const target = returnTo ?? location.pathname + location.search + location.hash;
  const sameIntent =
    previous?.action === action &&
    previous.data?.templateId === templateId &&
    previous.data?.instruction === instruction &&
    previous.data?.projectId === projectId;
  return {
    action,
    returnTo: isInAppPath(target) ? target : "/",
    idempotencyKey:
      idempotencyKey ?? (sameIntent ? previous?.idempotencyKey : undefined) ?? crypto.randomUUID(),
    data: {
      ...(templateId === undefined ? {} : { templateId }),
      ...(instruction === undefined ? {} : { instruction }),
      ...(projectId === undefined ? {} : { projectId }),
      ...(homeDraftSnapshot === undefined ? {} : { homeDraftSnapshot }),
      ...(autoResume === undefined ? {} : { autoResume }),
    },
  };
}

export async function readPendingIntent() {
  const result = await getSessionClient()?.readPendingIntent();
  return result?.ok ? result.data.intent : null;
}

export async function savePendingDraft(input: DraftInput) {
  const client = getSessionClient();
  const result = await client?.readPendingIntent();
  await client?.savePendingIntent({
    intent: pendingIntent(input, result?.ok ? result.data.intent : null),
  });
}

export function clearPendingDraft() {
  return getSessionClient()?.clearPendingIntent();
}

export function reportAuthFailure(failure: AuthFailure) {
  const { status, code, message, returnTo } = failure;
  return getSessionClient()?.reportAuthFailure({ status, code, message, returnTo });
}

export type MotionAuthFailure = AuthFailure & {
  kind: "auth_required" | "auth_unavailable";
  sessionExpired?: boolean;
};

export function classifyAuthFailure(
  status: number,
  payload: Record<string, unknown>,
  message: string,
  code = payload.code,
): MotionAuthFailure | undefined {
  const errorCode = payload.errorCode;
  if (status === 503 && (errorCode === "auth_unavailable" || code === "AUTH_UNAVAILABLE")) {
    return { status, code: "auth_unavailable", kind: "auth_unavailable", message };
  }
  if (status === 401 && (errorCode === "auth_required" || code === "UNAUTHORIZED")) {
    return {
      status,
      code: "auth_required",
      kind: "auth_required",
      message,
      sessionExpired: payload.sessionExpired === true || /session expired|revoked/i.test(message),
    };
  }
  return undefined;
}
