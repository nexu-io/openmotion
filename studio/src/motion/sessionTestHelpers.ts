import { beforeEach } from "vitest";
import { createHostBridge, SPEC_VERSION } from "@opendesignai/contracts";
import { createLegacySession } from "../legacy-host/session";
import { connectMotionSession } from "./sessionSdk";

export function connectLegacySessionForTest() {
  const session = createLegacySession();
  const host = createHostBridge({
    info: { hostKind: "test", specVersion: SPEC_VERSION, shellVersion: "test", product: "motion" },
    providers: [session.provider, { id: "chrome@1", status: "degraded", methods: session.chrome }],
  });
  const unsubscribe = session.bind(host.emit);
  const disconnect = connectMotionSession(host.bridge, true);
  return () => {
    disconnect();
    unsubscribe();
    host.dispose?.();
  };
}

export function installLegacySessionTestHooks() {
  beforeEach(() => connectLegacySessionForTest());
}
