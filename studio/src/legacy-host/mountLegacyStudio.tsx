import { StrictMode, type ReactNode } from "react";
import { createReactRootErrorHandlers } from "@openmotion/observability/browser";
import type { MountHandle } from "@opendesignai/contracts";
import { ShowThemeToggle } from "../components/ThemeToggle";
import { mount } from "../motion/App";
import { createLegacyHost } from "./bridge";
import { watchLegacyStorage } from "./storage";

export function mountLegacyStudio(
  el: HTMLElement,
  inspector?: ReactNode,
  beforeRender?: () => void,
): MountHandle & { ready: Promise<void> } {
  const { context, dispose } = createLegacyHost();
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
          <ShowThemeToggle.Provider value>{app}</ShowThemeToggle.Provider>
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
