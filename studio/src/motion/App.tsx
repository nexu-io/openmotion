import { Suspense } from "react";
import { createRoot, type Root } from "react-dom/client";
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
      <MotionApp mounted />
      <Outlet />
    </>
  );
}

export function mount(el: HTMLElement, ctx: MountContext): MountHandle {
  setCampaignsEnabled(false);
  const router = createAppRouter(<MountedMotion basename={ctx.basePath} />, {
    basename: ctx.basePath,
    product: true,
    notFound: <MotionNotFound />,
  });
  const disconnect = connectWorkspaceRouter(router, { product: true });
  const mountRoot = el.ownerDocument.createElement("div");
  mountRoot.className = "om-root";
  mountRoot.style.height = "100%";
  mountRoot.dataset.motionUi = "";
  mountRoot.dataset.motionStudio = "";
  const unbindTheme = bindMountedStudioTheme(mountRoot);
  const unbindPreviewRoot = bindMountedPreviewRoot(mountRoot);
  let root: Root | undefined;
  function unmount() {
    try {
      root?.unmount();
    } finally {
      unbindTheme();
      unbindPreviewRoot();
      mountRoot.remove();
      disconnect();
    }
  }

  try {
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
