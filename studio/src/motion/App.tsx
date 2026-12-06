import { Suspense, type ReactNode } from "react";
import { createRoot, type Root, type RootOptions } from "react-dom/client";
import { IconContext } from "@phosphor-icons/react";
import type { MountContext, MountHandle } from "@opendesignai/contracts";
import { Outlet, RouterProvider, useLocation, useNavigate } from "react-router";
import { MotionApp } from "./MotionApp";
import { MotionAppShell } from "@/shell/frame";
import { setCampaignsEnabled } from "./campaign";
import { connectWorkspaceRouter, createAppRouter } from "@/shell/router";
import { LazyNotFoundPage } from "@/shell/pageLoader";
import { bindMountedPreviewRoot } from "../player/previewReloading";
import { readIconTokens } from "../styles/iconTokens";
import { bindMountedStudioTheme, StudioThemeRoot } from "../utils/studioTheme";
import { MotionDomScope } from "../utils/motionDom";

function MotionNotFound() {
  const navigate = useNavigate();
  return (
    <Suspense fallback={null}>
      <LazyNotFoundPage onExplore={() => void navigate("/explore", { replace: true })} />
    </Suspense>
  );
}

function MountedMotion({ basename }: { basename: string }) {
  const { pathname } = useLocation();
  if (
    basename !== "/" &&
    !(pathname === "/" && window.location.pathname === basename) &&
    !window.location.pathname.startsWith(basename + "/")
  ) {
    return <MotionNotFound />;
  }
  return (
    <>
      <MotionApp />
      <Outlet />
    </>
  );
}

type StandaloneMountOptions = {
  rootOptions: RootOptions;
  wrapRoot: (app: ReactNode) => ReactNode;
  overlay: ReactNode;
};

export function mount(
  el: HTMLElement,
  ctx: MountContext,
  standalone?: StandaloneMountOptions,
): MountHandle {
  const product = !standalone;
  setCampaignsEnabled(!product);
  const router = createAppRouter(<MountedMotion basename={ctx.basePath} />, {
    basename: ctx.basePath,
    product,
    notFound: <MotionNotFound />,
  });
  const disconnect = connectWorkspaceRouter(
    router,
    standalone ? { product: false, nativeHistoryFallback: false } : { product: true },
  );
  const mountRoot = standalone ? el : el.ownerDocument.createElement("div");
  let unbindMountRoot: (() => void) | undefined;
  if (!standalone) {
    mountRoot.className = "om-root";
    mountRoot.style.height = "100%";
    mountRoot.dataset.motionUi = "";
    mountRoot.dataset.motionStudio = "";
    const unbindTheme = bindMountedStudioTheme(mountRoot);
    const unbindPreviewRoot = bindMountedPreviewRoot(mountRoot);
    unbindMountRoot = () => {
      unbindTheme();
      unbindPreviewRoot();
      mountRoot.remove();
    };
  }
  let root: Root | undefined;
  function unmount() {
    try {
      root?.unmount();
    } finally {
      unbindMountRoot?.();
      disconnect();
    }
  }

  try {
    if (standalone) {
      root = createRoot(el, standalone.rootOptions);
      root.render(
        standalone.wrapRoot(
          <IconContext.Provider value={readIconTokens()}>
            <MotionDomScope>
              <MotionAppShell>
                <RouterProvider router={router} />
                {standalone.overlay}
              </MotionAppShell>
            </MotionDomScope>
          </IconContext.Provider>,
        ),
      );
      return { unmount };
    }
    el.append(mountRoot);
    root = createRoot(mountRoot);
    root.render(
      <StudioThemeRoot.Provider value={mountRoot}>
        <IconContext.Provider value={readIconTokens(mountRoot)}>
          <MotionDomScope hosted>
            <MotionAppShell languageRoot={mountRoot}>
              <RouterProvider router={router} />
            </MotionAppShell>
          </MotionDomScope>
        </IconContext.Provider>
      </StudioThemeRoot.Provider>,
    );
    return { unmount };
  } catch (error) {
    unmount();
    throw error;
  }
}
