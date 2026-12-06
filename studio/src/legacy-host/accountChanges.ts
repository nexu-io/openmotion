import type { CloudAccountSummary } from "../legacy-shell/settings/AccountSettings";

const listeners = new Set<(account?: CloudAccountSummary) => void>();

export function subscribeLegacyAccountChanges(listener: (account?: CloudAccountSummary) => void) {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

export function notifyLegacyAccountChanged(account?: CloudAccountSummary) {
  for (const listener of listeners) listener(account);
}
