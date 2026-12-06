import { useAccountSummary as useLegacyBillingAccount } from "../AccountSettings";
import { useAccountSummary } from "../sessionSdk";
export {
  buildLoginUrl,
  exceedsResolutionCap,
  imageResolutionCap,
  isInsufficientBalanceError,
  upgradePlan,
} from "../AccountSettings";
export { useAccountSummary, useLegacyBillingAccount };

export function useComposerAccount(eager: boolean) {
  const { account } = useLegacyBillingAccount({ eager: false });
  const { account: sessionAccount } = useAccountSummary({ eager });
  return { account, sessionAccount };
}
