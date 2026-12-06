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
): MountHandle {
  const { context, dispose } = createLegacyHost();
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
      async unmount() {
        try {
          await motion.unmount();
        } finally {
          dispose();
        }
      },
    };
  } catch (error) {
    dispose();
    throw error;
  }
}
