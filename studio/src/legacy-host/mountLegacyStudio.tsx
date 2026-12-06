import { lazy, StrictMode, Suspense, useSyncExternalStore, type ReactNode } from "react";
import { createReactRootErrorHandlers } from "@openmotion/observability/browser";
import type { MountHandle } from "@opendesignai/contracts";
import { ShowThemeToggle } from "../components/ThemeToggle";
import { mount } from "../motion/App";
import { ModelSettingsOutlet } from "../motion/modelSettingsOutlet";
import { LegacySettingsBinding } from "../motion/shell/legacySettings";
import { createLegacyHost } from "./bridge";
import { watchLegacyStorage } from "./storage";
import { LegacyStudioSlots } from "./LegacyStudioSlots";

const ModelSettings = lazy(() =>
  import("../legacy-shell/settings/ModelSettings").then(({ ModelSettings }) => ({
    default: ModelSettings,
  })),
);

export function mountLegacyStudio(
  el: HTMLElement,
  inspector?: ReactNode,
  beforeRender?: () => void,
): MountHandle & { ready: Promise<void> } {
  let settingsOpen = false;
  const listeners = new Set<() => void>();
  const subscribe = (listener: () => void) => {
    listeners.add(listener);
    return () => {
      listeners.delete(listener);
    };
  };
  const getSettingsOpen = () => settingsOpen;
  const setSettingsOpen = (open: boolean) => {
    settingsOpen = open;
    for (const listener of listeners) listener();
  };

  function ModelsSettingsBinding() {
    return useSyncExternalStore(subscribe, getSettingsOpen) ? (
      <Suspense fallback={null}>
        <ModelSettings onClose={() => setSettingsOpen(false)} />
      </Suspense>
    ) : null;
  }

  const { context, bindSettings, dispose } = createLegacyHost(() => setSettingsOpen(true));
  let disposed = false;
  const release = () => {
    if (disposed) return;
    disposed = true;
    dispose();
  };
  try {
    const motion = mount(el, context, {
      rootOptions: createReactRootErrorHandlers(),
      watchStorage: watchLegacyStorage,
      beforeRender,
      wrapRoot: (app) => (
        <StrictMode>
          <LegacySettingsBinding.Provider value={bindSettings}>
            <ShowThemeToggle.Provider value>
              <ModelSettingsOutlet.Provider value={<ModelsSettingsBinding />}>
                <LegacyStudioSlots>{app}</LegacyStudioSlots>
              </ModelSettingsOutlet.Provider>
            </ShowThemeToggle.Provider>
          </LegacySettingsBinding.Provider>
        </StrictMode>
      ),
      overlay: inspector,
    });
    return {
      ready: motion.ready.catch((error: unknown) => {
        release();
        throw error;
      }),
      async unmount() {
        try {
          await motion.unmount();
        } finally {
          release();
        }
      },
    };
  } catch (error) {
    release();
    throw error;
  }
}
