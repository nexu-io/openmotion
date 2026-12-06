import { Suspense, type ReactNode } from "react";
import { createRoot, type Root, type RootOptions } from "react-dom/client";
import { IconContext } from "@phosphor-icons/react";
import { createShellSdk } from "@opendesignai/shell-sdk";
import type { MountContext, MountHandle } from "@opendesignai/contracts";
import { Outlet, RouterProvider, useLocation, useNavigate } from "react-router";
import { MotionApp } from "./MotionApp";
import { MotionShellProvider } from "./MotionShellProvider";
import { createStudioLoad, StudioLoadContext } from "./pageViews";
import { MotionAppShell } from "./runtime/MotionAppShell";
import { I18nProvider } from "@/shell/i18n";
import { tracker } from "@/shell/tracking";
import { setCampaignsEnabled } from "./campaign";
import { connectWorkspaceRouter, createAppRouter } from "./router/createAppRouter";
import { MotionNotFoundPage } from "./navigation/MotionNotFoundPage";
import { connectHostRuntime } from "./hostRuntime";
import { bindMountedPreviewRoot } from "../player/previewReloading";
import { connectMotionSession } from "./sessionSdk";
import { readIconTokens } from "../styles/iconTokens";
import { bindMountedStudioTheme, StudioThemeRoot } from "../utils/studioTheme";
import { MotionDomScope } from "../utils/motionDom";
import { startMotionStorage } from "./storage";
import { connectSwrCache } from "./swrCache";
import { createStudioPendingEdits } from "../utils/studioPendingEdits";
import { createWorkspaceHistory } from "./runtime/workspaceHistory";
import { createMagi2ModalSignal } from "./campaign/magi2LaunchModalConfig";

function MotionNotFound() {
  const navigate = useNavigate();
  return (
    <Suspense fallback={null}>
      <MotionNotFoundPage onExplore={() => void navigate("/explore", { replace: true })} />
    </Suspense>
  );
}

function MountedMotion({
  basename,
  load,
}: {
  basename: string;
  load: ReturnType<typeof createStudioLoad>;
}) {
  const { pathname } = useLocation();
  if (
    basename !== "/" &&
    !(pathname === "/" && window.location.pathname === basename) &&
    !window.location.pathname.startsWith(basename + "/")
  ) {
    return <MotionNotFound />;
  }
  return (
    <StudioLoadContext.Provider value={load}>
      <MotionApp mounted />
      <Outlet />
    </StudioLoadContext.Provider>
  );
}

type StandaloneMountOptions = {
  rootOptions: RootOptions;
  wrapRoot: (app: ReactNode) => ReactNode;
  overlay: ReactNode;
  watchStorage?: Parameters<typeof startMotionStorage>[1];
  beforeRender?: () => void;
};

export function mount(
  el: HTMLElement,
  ctx: MountContext,
  standalone?: StandaloneMountOptions,
): MountHandle & { ready: Promise<void> } {
  let rendered: MountHandle | undefined;
  let unmounting: Promise<void> | undefined;
  const storage = startMotionStorage(ctx.bridge, standalone?.watchStorage);
  const disconnectSwrCache = connectSwrCache(Boolean(standalone));
  const disconnectRuntime = connectHostRuntime(ctx.env, !standalone, ctx.basePath);
  function unmount() {
    return (unmounting ??= (async () => {
      try {
        rendered?.unmount();
      } finally {
        disconnectRuntime();
        disconnectSwrCache();
        await storage.unmount();
      }
    })());
  }
  const ready = storage.ready
    .then(() => {
      if (unmounting || !storage.isCurrent()) return;
      standalone?.beforeRender?.();
      rendered = renderMotion(el, ctx, standalone);
    })
    .catch(async (error: unknown) => {
      await unmount();
      throw error;
    });
  return { unmount, ready };
}

function renderMotion(
  el: HTMLElement,
  ctx: MountContext,
  standalone?: StandaloneMountOptions,
): MountHandle {
  const product = !standalone;
  setCampaignsEnabled(!product);
  const router = createAppRouter(
    <MountedMotion basename={ctx.basePath} load={createStudioLoad()} />,
    {
      basename: ctx.basePath,
      product,
      notFound: <MotionNotFound />,
    },
  );
  const mountRoot = standalone ? el : el.ownerDocument.createElement("div");
  let unbindMountRoot: (() => void) | undefined;
  if (!standalone) {
    mountRoot.className = "om-root";
    mountRoot.dataset.odProduct = "motion";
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
  const scope = {
    edits: createStudioPendingEdits(mountRoot),
    history: createWorkspaceHistory(),
    modal: createMagi2ModalSignal(),
  };
  let disconnect = () => router.dispose();
  let disconnectTracker: (() => void) | undefined;
  let disconnectSession: (() => void) | undefined;
  let root: Root | undefined;
  function unmount() {
    try {
      root?.unmount();
    } finally {
      scope.edits.dispose();
      unbindMountRoot?.();
      disconnectSession?.();
      disconnectTracker?.();
      disconnect();
    }
  }

  try {
    disconnect = connectWorkspaceRouter(
      router,
      { product, nativeHistoryFallback: false, chrome: createShellSdk(ctx.bridge, []).chrome },
      scope.history,
    );
    disconnectTracker = tracker.connect(ctx);
    disconnectSession = connectMotionSession(ctx.bridge, !product, ctx.env.features.diskless);
    if (standalone) {
      root = createRoot(el, standalone.rootOptions);
      root.render(
        standalone.wrapRoot(
          <MotionShellProvider context={ctx} scope={scope}>
            <I18nProvider>
              <IconContext.Provider value={readIconTokens()}>
                <MotionDomScope>
                  <MotionAppShell>
                    <RouterProvider router={router} />
                    {standalone.overlay}
                  </MotionAppShell>
                </MotionDomScope>
              </IconContext.Provider>
            </I18nProvider>
          </MotionShellProvider>,
        ),
      );
      return { unmount };
    }
    el.append(mountRoot);
    root = createRoot(mountRoot);
    root.render(
      <MotionShellProvider context={ctx} scope={scope}>
        <I18nProvider>
          <StudioThemeRoot.Provider value={mountRoot}>
            <IconContext.Provider value={readIconTokens(mountRoot)}>
              <MotionDomScope hosted>
                <MotionAppShell languageRoot={mountRoot}>
                  <RouterProvider router={router} />
                </MotionAppShell>
              </MotionDomScope>
            </IconContext.Provider>
          </StudioThemeRoot.Provider>
        </I18nProvider>
      </MotionShellProvider>,
    );
    return { unmount };
  } catch (error) {
    unmount();
    throw error;
  }
}
