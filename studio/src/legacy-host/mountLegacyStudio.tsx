import { StrictMode, type ReactNode } from "react";
import { createReactRootErrorHandlers } from "@openmotion/observability/browser";
import type { MountHandle } from "@opendesignai/contracts";
import { ShowThemeToggle } from "../components/ThemeToggle";
import { mount } from "../motion/App";
import { createLegacyHost } from "./bridge";

export function mountLegacyStudio(el: HTMLElement, inspector?: ReactNode): MountHandle {
  const { context, LocaleBinding, dispose } = createLegacyHost();
  try {
    const motion = mount(el, context, {
      rootOptions: createReactRootErrorHandlers(),
      wrapRoot: (app) => (
        <StrictMode>
          <ShowThemeToggle.Provider value>{app}</ShowThemeToggle.Provider>
        </StrictMode>
      ),
      overlay: (
        <>
          <LocaleBinding />
          {inspector}
        </>
      ),
    });
    return {
      unmount() {
        try {
          motion.unmount();
        } finally {
          dispose?.();
        }
      },
    };
  } catch (error) {
    dispose?.();
    throw error;
  }
}
