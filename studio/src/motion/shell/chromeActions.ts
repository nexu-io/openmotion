import type { SignInRequest } from "@opendesignai/contracts";
import { useShellSdk } from "@opendesignai/shell-sdk/react";
import { useCallback } from "react";
import { openExternalUrl } from "./host";
import { pendingIntent, readPendingIntent } from "../sessionIntents";
import { requestSignIn } from "../sessionSdk";

export type GuestSignInIntent = {
  action: "use_template" | "create_project" | "open_editor" | "open_template_project";
  templateId?: string;
  projectId?: string;
  instruction?: string;
  idempotencyKey?: string;
};

export function useShellChrome() {
  return useShellSdk()?.chrome;
}

export function useGuestSignIn() {
  const chrome = useShellChrome();
  return useCallback(
    async (draft: GuestSignInIntent) => {
      const hookId =
        draft.action === "use_template" || draft.action === "open_template_project"
          ? "template_use"
          : "header_signin";
      const previous = await readPendingIntent();
      const intent = pendingIntent({ ...draft, autoResume: true }, previous);
      return (chrome?.requestSignIn ?? requestSignIn)({
        mode: "guest",
        returnTo: intent.returnTo,
        hookId,
        intent,
      });
    },
    [chrome],
  );
}

export function useRequestSignIn() {
  const chrome = useShellChrome();
  return useCallback((request?: SignInRequest) => chrome?.requestSignIn(request), [chrome]);
}

export function useOpenProviderSettings() {
  const chrome = useShellChrome();
  return useCallback(() => void chrome?.openSettings({ section: "providers" }), [chrome]);
}

export function useOpenSubscriptionSettings() {
  const chrome = useShellChrome();
  return useCallback(() => void chrome?.openSettings({ section: "subscription" }), [chrome]);
}

export function usePricingNavigation() {
  const chrome = useShellChrome();
  return useCallback(
    (url: string) => {
      const target = new URL(url, location.href);
      if (target.origin === location.origin) {
        void chrome?.navigate({ to: target.pathname + target.search + target.hash });
      } else {
        void openExternalUrl(target.href);
      }
    },
    [chrome],
  );
}
