import { createShellSdk, type MountContext, type ShellSdk } from "@opendesignai/shell-sdk";
import { ShellProvider, useShellSdk } from "@opendesignai/shell-sdk/react";
import { createContext, useContext, useMemo, type ReactNode } from "react";

const MotionEvents = createContext<ShellSdk["events"] | undefined>(undefined);

export function MotionShellProvider({
  context,
  children,
}: {
  context: MountContext;
  children: ReactNode;
}) {
  const events = useMemo(() => createShellSdk(context.bridge, []).events, [context.bridge]);
  return (
    <MotionEvents.Provider value={events}>
      <ShellProvider context={context}>{children}</ShellProvider>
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
