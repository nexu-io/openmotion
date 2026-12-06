import { createShellSdk, type MountContext, type ShellSdk } from "@opendesignai/shell-sdk";
import { ShellProvider, useShellSdk } from "@opendesignai/shell-sdk/react";
import { createContext, useContext, useMemo, type ReactNode } from "react";
import { StudioPendingEditsContext, type StudioPendingEdits } from "../utils/studioPendingEdits";
import { WorkspaceHistoryContext, type WorkspaceHistory } from "./runtime/workspaceHistory";
import {
  Magi2ModalSignalContext,
  type createMagi2ModalSignal,
} from "./campaign/magi2LaunchModalConfig";

const MotionEvents = createContext<ShellSdk["events"] | undefined>(undefined);

export function MotionShellProvider({
  context,
  children,
  scope,
}: {
  context: MountContext;
  children: ReactNode;
  scope?: {
    edits: StudioPendingEdits;
    history: WorkspaceHistory;
    modal: ReturnType<typeof createMagi2ModalSignal>;
  };
}) {
  const events = useMemo(() => createShellSdk(context.bridge, []).events, [context.bridge]);
  const app = <ShellProvider context={context}>{children}</ShellProvider>;
  return (
    <MotionEvents.Provider value={events}>
      {scope ? (
        <StudioPendingEditsContext.Provider value={scope.edits}>
          <WorkspaceHistoryContext.Provider value={scope.history}>
            <Magi2ModalSignalContext.Provider value={scope.modal}>
              {app}
            </Magi2ModalSignalContext.Provider>
          </WorkspaceHistoryContext.Provider>
        </StudioPendingEditsContext.Provider>
      ) : (
        app
      )}
    </MotionEvents.Provider>
  );
}

export function useMountedMotionEvents() {
  return useContext(MotionEvents);
}

export function useMotionShellSdk() {
  const mounted = useMountedMotionEvents();
  const sdk = useShellSdk();
  return sdk ?? (mounted ? null : undefined);
}
