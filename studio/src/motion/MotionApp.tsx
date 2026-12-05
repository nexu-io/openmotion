import {
  isolatedPreviewOrigin,
  preparePreviewLease,
  type PreparedPreviewLease,
} from "../player/lib/previewLease";
import { useStudioHost } from "./StudioHost";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useInRouterContext, useLocation } from "react-router";
import { WorkspaceFrame } from "./navigation/WorkspaceFrame";
import { requestedProject, validWorkspaceProject, type WorkspaceRoute } from "./workspaceRouting";
import { parseProjectIdFromHash } from "../utils/projectRouting";
import { resolveWorkspaceRoute } from "./resolveWorkspaceRoute";
import { preloadMotionProjectEditor } from "./MotionProjectEditor";
import { trackMotion } from "@/shell/tracking";
import {
  workspaceHref,
  workspacePagePathname,
  workspacePathname,
  writeWorkspaceHistory,
} from "@/shell/history";
import {
  editorProjectIdFromPath,
  isNotFoundSpaPath,
  isStandaloneSpaPath,
} from "../../../shared/spa-routes";
import { prehydrateMotionRoute } from "./storage";
import { StudioRouterProvider } from "@/shell/router";
import { readWorkspacePage } from "./navigation/workspacePageRouting";
import type { AuthRecoveryDetail } from "@/shell/authDrafts";

import { MotionEditorEntry, type MotionRouteError } from "./MotionEditorEntry";

const noPendingSaves = async () => {};

function classifyRouteError(err: unknown): MotionRouteError {
  const apiErr = err as Error & {
    status?: number;
    authRecovery?: AuthRecoveryDetail;
  };
  const message = apiErr?.message || "Workspace connection failed";
  if (apiErr?.authRecovery?.kind === "auth_required") {
    return { kind: "auth_required", sessionExpired: Boolean(apiErr.authRecovery.sessionExpired) };
  }
  if (apiErr?.authRecovery?.kind === "auth_unavailable") {
    return { kind: "auth_unavailable" };
  }
  if (apiErr?.status === 404 && /not found in this workspace/i.test(message)) {
    return { kind: "workspace_not_found" };
  }
  return { kind: "generic", message };
}

/** Resolve the native service before mounting any editor that could read or save files. */
export function MotionApp({ mounted = false }: { mounted?: boolean }) {
  const inRouter = useInRouterContext();
  if (!inRouter) {
    return (
      <StudioRouterProvider>
        <MotionAppContent mounted={mounted} />
      </StudioRouterProvider>
    );
  }
  return <MotionAppContent mounted={mounted} />;
}

function MotionAppContent({ mounted }: { mounted: boolean }) {
  const host = useStudioHost();
  const routerLocation = useLocation();
  const pathname = workspacePagePathname(routerLocation);
  const [route, setRoute] = useState<{
    projectId: string | null;
    sessionId: string | null;
    opened?: WorkspaceRoute;
  }>(() => ({
    projectId:
      editorProjectIdFromPath(pathname) ??
      requestedProject(routerLocation.search, routerLocation.hash),
    sessionId: new URLSearchParams(routerLocation.search).get("session"),
  }));
  const { projectId, sessionId } = route;
  const notFoundPage = isNotFoundSpaPath(pathname, routerLocation.search, routerLocation.hash);
  const settingsPage =
    notFoundPage || isStandaloneSpaPath(pathname, routerLocation.search, routerLocation.hash);
  const [libraryOnly, setLibraryOnly] = useState(
    () =>
      readWorkspacePage(routerLocation.search, routerLocation.hash, pathname).templates &&
      projectId === null &&
      !sessionId,
  );
  const [ready, setReady] = useState<
    (WorkspaceRoute & { previewLease?: PreparedPreviewLease }) | null
  >(null);
  const previewScope = useMemo(() => {
    if (ready?.previewLease) return ready.previewLease;
    const id = ready?.artifact?.projectId;
    const origin = isolatedPreviewOrigin();
    return id && origin ? preparePreviewLease(id, origin) : undefined;
  }, [ready]);
  const [routeError, setRouteError] = useState<MotionRouteError | null>(null);
  const [attempt, retry] = useState(0);
  const onNavigate = useCallback((targetHref?: string, opened?: WorkspaceRoute) => {
    const target = new URL(targetHref ? workspaceHref(targetHref) : location.href, location.origin);
    const path = workspacePathname(target.pathname);
    const nextPage = readWorkspacePage(target.search, target.hash, path);
    setReady(null);
    setRouteError(null);
    setLibraryOnly(nextPage.templates);
    setRoute({
      projectId: editorProjectIdFromPath(path) ?? requestedProject(target.search, target.hash),
      sessionId: target.searchParams.get("session"),
      opened,
    });
  }, []);
  const view = useRef({ id: crypto.randomUUID(), started: performance.now(), sent: false });
  useEffect(() => {
    if (view.current.sent || (!ready && !routeError && !libraryOnly)) return;
    view.current.sent = true;
    const embedded = new URLSearchParams(location.search).get("embed") === "1";
    if (ready || libraryOnly)
      void trackMotion("page_view", {
        page_name: "studio",
        view_id: view.current.id,
        embedded,
        has_project: Boolean(ready?.artifact),
      });
    if (routeError && routeError.kind !== "auth_required") {
      void trackMotion("studio_load_result", {
        load_id: view.current.id,
        outcome: "failure",
        embedded,
        duration_ms: Math.min(86_400_000, Math.round(performance.now() - view.current.started)),
      });
    }
  }, [projectId, sessionId, ready, routeError, libraryOnly]);
  useEffect(() => {
    const onAccountChanged = () => {
      setRoute((previous) => (previous.opened ? { ...previous, opened: undefined } : previous));
      setReady(null);
      setRouteError(null);
      retry((value) => value + 1);
    };
    window.addEventListener("motion:account-changed", onAccountChanged);
    return () => window.removeEventListener("motion:account-changed", onAccountChanged);
  }, []);
  useEffect(() => {
    if (ready || settingsPage) return;
    const controller = new AbortController();
    let previewLease: PreparedPreviewLease | undefined;
    setRouteError(null);
    async function resolve() {
      const resolved =
        route.opened ??
        (await resolveWorkspaceRoute(projectId, sessionId, libraryOnly, controller.signal));
      if (!resolved || controller.signal.aborted) return;
      await prehydrateMotionRoute(
        resolved.artifact?.projectId ?? projectId,
        resolved.sessionId ?? sessionId,
      );
      if (controller.signal.aborted) return;
      if (resolved.artifact && !route.opened) {
        const url = new URL(location.href);
        const encodedProject = encodeURIComponent(resolved.artifact.projectId);
        url.pathname = workspaceHref(`/editor/${encodedProject}`);
        url.searchParams.delete("page");
        url.searchParams.delete("project");
        url.searchParams.set("session", resolved.sessionId);
        if (!url.hash.startsWith(`#project/${encodedProject}`))
          url.hash = `project/${encodedProject}`;
        writeWorkspaceHistory(url, true);
      }
      setReady({ ...resolved, previewLease });
    }
    void resolve().catch((err) => {
      if (controller.signal.aborted) return;
      controller.abort();
      setRouteError(classifyRouteError(err));
    });
    if (
      !route.opened &&
      projectId &&
      validWorkspaceProject(projectId) &&
      (sessionId === null || validWorkspaceProject(sessionId)) &&
      new URLSearchParams(location.search).get("templates") !== "1"
    ) {
      // Start the small route and grant requests before the editor chunks fill the connection.
      const origin = isolatedPreviewOrigin();
      if (origin) previewLease = preparePreviewLease(projectId, origin, controller.signal);
      preloadMotionProjectEditor();
      void host?.preloadEditorHost?.().catch(() => {}); // The mounted host retries the import.
    }
    return () => controller.abort();
  }, [route, attempt, libraryOnly, settingsPage, host]);
  const closeLibrary = () => {
    setLibraryOnly(false);
  };
  const onInvalidProject = useCallback((staleId: string) => {
    setRoute((previous) =>
      previous.projectId === staleId
        ? { ...previous, projectId: null, opened: undefined }
        : previous,
    );
    setReady((previous) => (previous?.artifact?.projectId === staleId ? null : previous));
    if (typeof window === "undefined") return;
    const url = new URL(location.href);
    if (
      !isStandaloneSpaPath(workspacePathname(url.pathname), url.search, url.hash) &&
      !isNotFoundSpaPath(workspacePathname(url.pathname), url.search, url.hash)
    ) {
      return;
    }
    let changed = false;
    if (url.searchParams.get("project") === staleId) {
      url.searchParams.delete("project");
      changed = true;
    }
    if (parseProjectIdFromHash(url.hash) === staleId) {
      url.hash = "";
      changed = true;
    }
    if (changed) {
      writeWorkspaceHistory(url, true);
    }
  }, []);
  const shellLoading = !ready && !routeError && !libraryOnly && !settingsPage;
  return (
    <WorkspaceFrame
      mounted={mounted}
      waitForSaves={noPendingSaves}
      projectId={ready?.artifact?.projectId ?? (routeError ? undefined : (projectId ?? undefined))}
      sessionId={libraryOnly ? undefined : (ready?.sessionId ?? sessionId ?? undefined)}
      onNavigate={onNavigate}
      onInvalidProject={onInvalidProject}
      blocked={shellLoading}
      onLibraryClose={libraryOnly ? closeLibrary : undefined}
    >
      <MotionEditorEntry
        ready={ready}
        previewScope={previewScope}
        routeError={routeError}
        shellLoading={shellLoading}
        libraryOnly={libraryOnly}
        settingsPage={settingsPage}
        retry={() => retry((value) => value + 1)}
      />
    </WorkspaceFrame>
  );
}
