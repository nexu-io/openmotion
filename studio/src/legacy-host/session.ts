import { isEntitlementHookId } from "../../../shared/entitlement-hooks";
import {
  hostErr,
  hostOk,
  isInAppPath,
  provideCapability,
  type HostHandlerContext,
  type HostInvokeResult,
  type PendingIntent,
  type SessionAccount,
  type SignInRequest,
} from "@opendesignai/contracts";
import {
  buildLoginUrl,
  getCachedAccountSummary,
  refreshAccountSummary,
  type CloudAccountSummary,
} from "../legacy-shell/settings/AccountSettings";
import {
  classifyAuthHttpError,
  clearAuthPendingDraft,
  notifyAuthRecovery,
  readAuthPendingDraft,
  saveAuthPendingDraft,
  type AuthPendingDraft,
} from "../motion/runtime/authRecoveryStore";
import {
  hasEntitlementModalListeners,
  isCloudWebMode,
  openEntitlementModal,
} from "../motion/runtime/entitlementModalBus";
import { readIntentData } from "../motion/sessionIntents";
import { isDesktopApp, startDesktopBrowserLogin } from "../legacy-shell/runtime/platformHost";
import { subscribeLegacyAccountChanges } from "./accountChanges";

function toAccount(summary?: CloudAccountSummary | null): SessionAccount {
  const guestMode = isCloudWebMode();
  if (summary?.state === "signed-out") return { state: "signed-out", guestMode };
  if (summary?.state === "reauth-required") return { state: "reauth-required", guestMode };
  if (summary?.state !== "signed-in") return { state: "unavailable", guestMode };
  const { activeWorkspace, user } = summary;
  return {
    state: "signed-in",
    guestMode,
    user: {
      id: summary.userId ?? user?.email ?? "signed-in",
      name: user?.name ?? undefined,
      email: user?.email ?? undefined,
      avatarUrl: user?.avatarUrl,
    },
    workspace: activeWorkspace
      ? { id: activeWorkspace.id, name: activeWorkspace.name, role: activeWorkspace.role }
      : undefined,
  };
}

function saveIntent(intent: PendingIntent) {
  if (!isInAppPath(intent.returnTo) || typeof intent.action !== "string" || !intent.action) {
    return hostErr("INVALID_PARAMS", "Invalid pending intent");
  }
  saveAuthPendingDraft({
    ...readIntentData(intent),
    action: intent.action as AuthPendingDraft["action"],
    returnTo: intent.returnTo,
    idempotencyKey: intent.idempotencyKey,
  });
  return hostOk(null);
}

function readIntent(): PendingIntent | null {
  const draft = readAuthPendingDraft();
  if (!draft) return null;
  const {
    action,
    returnTo,
    idempotencyKey,
    templateId,
    instruction,
    projectId,
    homeDraftSnapshot,
    autoResume,
  } = draft;
  return {
    action,
    returnTo,
    idempotencyKey,
    data: {
      ...(templateId === undefined ? {} : { templateId }),
      ...(instruction === undefined ? {} : { instruction }),
      ...(projectId === undefined ? {} : { projectId }),
      ...(homeDraftSnapshot === undefined ? {} : { homeDraftSnapshot }),
      ...(autoResume === undefined ? {} : { autoResume }),
    },
  };
}

type SignInNavigation = (url: string) => Promise<HostInvokeResult<null>>;

async function requestSignIn(
  { mode, returnTo, intent, hookId, entryId }: SignInRequest,
  navigate?: SignInNavigation,
) {
  const target = returnTo ?? intent?.returnTo;
  if (target !== undefined && !isInAppPath(target)) {
    return hostErr("INVALID_PARAMS", "Invalid return path");
  }
  if (intent) {
    const saved = saveIntent(intent);
    if (!saved.ok) return saved;
  }
  if (mode === "guest" && isCloudWebMode() && !isDesktopApp() && hasEntitlementModalListeners()) {
    openEntitlementModal({
      mode: "guest",
      hookId: hookId && isEntitlementHookId(hookId) ? hookId : "header_signin",
      entryId,
      returnTo: target,
    });
    return hostOk({ started: true });
  }
  const loginUrl = buildLoginUrl(target, { hookId, entryId });
  if (isDesktopApp()) {
    const result = await startDesktopBrowserLogin({
      loginUrl,
      returnTo: target,
      navigate:
        navigate &&
        (async (url) => {
          const navigation = await navigate(url);
          if (!navigation.ok) throw new Error(navigation.error.message);
        }),
    });
    return result.ok
      ? hostOk({ started: true })
      : hostErr("INTERNAL_ERROR", result.error ?? "Sign-in failed");
  }
  if (navigate) {
    const navigation = await navigate(loginUrl);
    if (!navigation.ok) return navigation;
  } else window.location.assign(loginUrl);
  return hostOk({ started: true });
}

export function createLegacySession(openModelsSettings?: () => void, navigate?: SignInNavigation) {
  let pendingRead: Promise<CloudAccountSummary | undefined> | undefined;
  function refreshAccount(force = false) {
    if (force) {
      pendingRead = undefined;
      return refreshAccountSummary(true);
    }
    if (pendingRead) return pendingRead;
    const current = refreshAccountSummary(false).finally(() => {
      if (pendingRead === current) pendingRead = undefined;
    });
    pendingRead = current;
    return current;
  }

  const provider = provideCapability("session@1", {
    async getAccount({ refresh: force }) {
      if (force || !getCachedAccountSummary()) await refreshAccount(force);
      return hostOk(toAccount(getCachedAccountSummary()));
    },
    reportAuthFailure({ status, code, message, returnTo }) {
      if (returnTo !== undefined && !isInAppPath(returnTo)) {
        return hostErr("INVALID_PARAMS", "Invalid return path");
      }
      const detail = classifyAuthHttpError(status, { code, errorCode: code }, message);
      if (!detail) return hostOk({ handled: false });
      notifyAuthRecovery({ ...detail, returnTo, draft: readAuthPendingDraft() });
      return hostOk({ handled: true, kind: detail.kind, sessionExpired: detail.sessionExpired });
    },
    savePendingIntent: ({ intent }) => saveIntent(intent),
    readPendingIntent: () => hostOk({ intent: readIntent() }),
    clearPendingIntent: () => {
      clearAuthPendingDraft();
      return hostOk(null);
    },
  });

  return {
    provider,
    refreshAccount,
    chrome: {
      requestSignIn: (request: SignInRequest) => requestSignIn(request, navigate),
      openSettings: ({ section }: Record<string, unknown>) => {
        if (section !== "models" || !openModelsSettings) {
          return hostErr("UNSUPPORTED", "Settings section unavailable");
        }
        openModelsSettings();
        return hostOk(null);
      },
    },
    bind(emit: HostHandlerContext["emit"]) {
      return subscribeLegacyAccountChanges((summary) => {
        if (summary) {
          emit("session@1", "accountChanged", toAccount(summary));
          return;
        }
        pendingRead = undefined;
        void refreshAccountSummary(false, { notifyAccountChanged: true }).catch(() =>
          emit("session@1", "accountChanged", toAccount(getCachedAccountSummary())),
        );
      });
    },
  };
}
