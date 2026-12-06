import { createContext, useContext, useLayoutEffect, useState, type ReactNode } from "react";
import {
  Outlet,
  RouterProvider,
  createBrowserRouter,
  createMemoryRouter,
  parsePath,
  type RouteObject,
} from "react-router";
import { defaultWorkspaceHistory, type WorkspaceHistory } from "../runtime/workspaceHistory";
import { resolveMountedBookmark, LegacyQueryRedirect } from "./LegacyQueryRedirect";
import { getRouteDefinition, type WorkspaceRouteId } from "./routeRegistry";

export type AppRouteHandle = {
  id: WorkspaceRouteId;
  keepAlive: boolean;
  standalone: boolean;
  trackingPage: ReturnType<typeof getRouteDefinition>["trackingPage"];
};

function handleFor(id: WorkspaceRouteId): AppRouteHandle {
  const def = getRouteDefinition(id);
  return {
    id: def.id,
    keepAlive: def.keepAlive,
    standalone: def.standalone,
    trackingPage: def.trackingPage,
  };
}

function leaf(path: string, id: WorkspaceRouteId): RouteObject {
  return { path, caseSensitive: true, handle: handleFor(id), element: null };
}

function motionRoutes(mounted: boolean): RouteObject[] {
  return [
    {
      index: true,
      handle: handleFor(mounted ? "motion" : "explore"),
      element: mounted ? null : <LegacyQueryRedirect />,
    },
    leaf("explore", "explore"),
    leaf("explore/:community", "explore"),
    leaf("create/:scene", "studio"),
    leaf("motion", "motion"),
    leaf("cinema", "cinema"),
    leaf("cinema/:scene", "studio"),
    leaf("design", "design"),
    leaf("design/projects/:projectId", "design"),
    leaf("design/:scene", "design"),
    leaf("sound", "studio"),
    leaf("sound/:tab", "studio"),
    leaf("audio", "studio"),
    leaf("audio/:tab", "studio"),
    leaf("studios/:studioId", "skills"),
    leaf("studios/:studioId/:scene", "studio"),
    leaf("scenarios", "scenarios"),
    leaf("scenarios/:id", "scenario"),
    leaf("skills", "skills"),
    leaf("skills/:id", "skills"),
    leaf("model-hub", "model-hub"),
    leaf("model-hub/:id", "model-hub"),
    leaf("models/hub/:id", "model-hub"),
    leaf("models/:id", "model-overview"),
    leaf("models/*", "model-overview"),
    leaf("assets", "assets"),
    leaf("assets/:id", "assets"),
    leaf("brand-kit", "brand-kit"),
    leaf("brand-kit/:id", "brand-kit"),
    leaf("mcp-setup", "mcp"),
    leaf("mcp-setup/:client", "mcp"),
    leaf("templates", "templates"),
    leaf("editor", "editor"),
    leaf("editor/:projectId", "editor"),
  ];
}

export function createAppRouteObjects(
  shellElement: ReactNode,
  options?: Pick<AppRouterOptions, "notFound" | "product">,
): RouteObject[] {
  return [
    {
      path: "/",
      element: shellElement,
      children: [
        ...motionRoutes(Boolean(options?.product)),
        ...(options?.product
          ? [leaf("models/hub/*", "model-overview")]
          : [
              leaf("settings", "settings"),
              leaf("settings/:section", "settings"),
              leaf("404", "not-found"),
              leaf("*", "not-found"),
            ]),
      ],
    },
    ...(options?.product
      ? [
          ...["studios/game/*", "models/hub/*"].map((path) => ({
            path,
            caseSensitive: false,
            handle: handleFor("not-found"),
            element: options.notFound,
          })),
          { ...leaf("*", "not-found"), element: options.notFound },
        ]
      : []),
  ];
}

export type AppRouterOptions = {
  basename?: string;
  memory?: boolean;
  initialEntries?: string[];
  product?: boolean;
  notFound?: ReactNode;
};

export function createAppRouter(shellElement: ReactNode, options?: AppRouterOptions) {
  const routes = createAppRouteObjects(shellElement, options);
  const basename = options?.basename ?? "/";
  return options?.memory
    ? createMemoryRouter(routes, { basename, initialEntries: options.initialEntries ?? [basename] })
    : createBrowserRouter(routes, { basename });
}

type WorkspaceRouter = ReturnType<typeof createBrowserRouter>;

export function connectWorkspaceRouter(
  router: WorkspaceRouter,
  {
    memory = false,
    product = false,
    nativeHistoryFallback,
    chrome,
  }: Pick<AppRouterOptions, "memory" | "product"> & {
    nativeHistoryFallback?: boolean;
    chrome?: import("@opendesignai/shell-sdk").ShellSdk["chrome"];
  } = {},
  workspace = defaultWorkspaceHistory,
): () => void {
  const target = product && resolveMountedBookmark(router);
  if (target) {
    const { pathname, search = "", hash = "" } = parsePath(target);
    const landing = pathname === "/motion";
    const state = router.state.location.state;
    void router.navigate(landing ? "/" + search + hash : target, {
      replace: true,
      state: landing ? { ...state, motionLanding: true } : state,
    });
  }
  const memoryKeys: string[] = [router.state.location.key];
  let memoryIdx = 0;
  const unsubscribe = memory
    ? router.subscribe((state) => {
        const key = state.location.key;
        if (state.historyAction === "PUSH") {
          memoryKeys.splice(memoryIdx + 1, memoryKeys.length - (memoryIdx + 1), key);
          memoryIdx = memoryKeys.length - 1;
        } else if (state.historyAction === "REPLACE") {
          memoryKeys[memoryIdx] = key;
        } else {
          const found = memoryKeys.indexOf(key);
          if (found >= 0) memoryIdx = found;
        }
      })
    : null;

  const bridge: NonNullable<Parameters<WorkspaceHistory["registerWorkspaceHistoryBridge"]>[0]> = {
    basename: router.basename,
    product,
    nativeHistoryFallback,
    chrome,
    locationEvents: workspace.locationEvents,
    navigate: (to, options) =>
      typeof to === "number" ? router.navigate(to) : router.navigate(to, options),
    isLegacyRootEntry: () => product && resolveMountedBookmark(router) === null,
    getLocationState: () => router.state.location.state,
    getIndex: () => (memory ? memoryIdx : (history.state?.idx ?? 0)),
  };
  const unregister = workspace.registerWorkspaceHistoryBridge(bridge);
  const unregisterDefault =
    workspace === defaultWorkspaceHistory
      ? undefined
      : defaultWorkspaceHistory.registerWorkspaceHistoryBridge(bridge);

  return () => {
    unsubscribe?.();
    unregister();
    unregisterDefault?.();
    router.dispose();
  };
}

const ShellSlotContext = createContext<ReactNode>(null);

function ShellSlot() {
  const children = useContext(ShellSlotContext);
  return (
    <>
      {children}
      <Outlet />
    </>
  );
}

export function StudioRouterProvider({
  children,
  basename,
  memory,
  initialEntries,
  product,
}: AppRouterOptions & { children: ReactNode }) {
  const [router, setRouter] = useState<WorkspaceRouter | null>(null);

  useLayoutEffect(() => {
    const appRouter = createAppRouter(<ShellSlot />, {
      basename,
      memory,
      initialEntries,
      product,
      notFound: <ShellSlot />,
    });
    const disconnect = connectWorkspaceRouter(appRouter, { memory, product });
    setRouter(appRouter);
    return disconnect;
  }, [basename, memory, initialEntries, product]);

  return (
    <ShellSlotContext.Provider value={children}>
      {router && <RouterProvider router={router} />}
    </ShellSlotContext.Provider>
  );
}
