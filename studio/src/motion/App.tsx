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
import { readIconTokens } from "../styles/iconTokens";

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
    (basename !== "/" &&
      window.location.pathname !== basename &&
      !window.location.pathname.startsWith(basename + "/")) ||
    /^\/studios\/game(?:\/|$)/i.test(pathname) ||
    (/^\/models\/hub\/[^/]+\/?$/i.test(pathname) && !pathname.startsWith("/models/hub/"))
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

export function mount(el: HTMLElement, ctx: MountContext): MountHandle {
  setCampaignsEnabled(false);
  const router = createAppRouter(<MountedMotion basename={ctx.basePath} />, {
    basename: ctx.basePath,
    product: true,
    notFound: <MotionNotFound />,
  });
  const disconnect = connectWorkspaceRouter(router);
  let root: Root | undefined;
  function unmount() {
    try {
      root?.unmount();
    } finally {
      disconnect();
    }
  }

  try {
    root = createRoot(el);
    root.render(
      <IconContext.Provider value={readIconTokens()}>
        <MotionAppShell>
          <RouterProvider router={router} />
        </MotionAppShell>
      </IconContext.Provider>,
    );
    return { unmount };
  } catch (error) {
    unmount();
    throw error;
  }
}
