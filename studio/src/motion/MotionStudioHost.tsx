import { EditorLayoutMenu } from "./EditorLayoutMenu";
import { StudioErrorBoundary } from "../components/StudioErrorBoundary";
import { I18nProvider, useI18n } from "@/shell/i18n";
import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useRef,
  useSyncExternalStore,
  type ReactNode,
} from "react";
import { useStudioShellContext } from "../contexts/StudioContext";
import { TimelineHistoryButtons } from "../components/TimelineHistoryButtons";
import { MotionHistoryPopover } from "./MotionHistoryPopover";
import { useStudioPendingEdits } from "../utils/studioPendingEdits";
import { useCloudDisklessMode } from "./runtime/cloudRuntime";
import { blocksProjectWork, readRenderStatus } from "../components/renders/renderQueueState";
import { useStudioAutosave } from "../hooks/useStudioAutosave";
import { StudioHostContext, type StudioHost } from "./StudioHost";
import { WorkspaceProjectNavigation } from "./navigation/WorkspaceProjectNavigation";
import { WorkspaceFrame, useOptionalWorkspaceChrome } from "./navigation/WorkspaceFrame";
import { useWorkspaceEdits } from "./shell/workspaceEdits";
import { MotionHistoryProvider, useMotionHistoryOperation } from "./MotionHistoryState";
import { MediaGatewayProvider } from "./MediaGatewayContext";
import { usePlayerStore } from "../player/store/playerStore";
import { workspacePresentation } from "../../../shared/workspace-url";
import { WorkspaceProject } from "./WorkspaceProject";
import { ProjectAgentAction } from "./ProjectAgentAction";
import { WorkspaceSaveStatus } from "./WorkspaceSaveStatus";
import {
  recordPerformanceMetric,
  setObservabilityContext,
} from "@openmotion/observability/browser";
import { trackMotion } from "@/shell/tracking";
import {
  installEditorTracking,
  openTemplateFields,
  projectFields,
  projectScaleFields,
  setProjectTemplate,
} from "./editorTracking";
import { OpenMotionAgentTools } from "./OpenMotionAgentTools";
import { bindThumbnailPageLifecycle } from "../player/lib/thumbnailPageLifecycle";

installEditorTracking(trackMotion);

function hasActiveBrowserLocalRender(jobs: unknown): boolean {
  if (!Array.isArray(jobs)) return false;
  return jobs.some((job) => {
    if (!job || typeof job !== "object") return false;
    const record = job as { browserLocal?: unknown; status?: unknown; workerActive?: unknown };
    if (record.browserLocal !== true) return false;
    const status = readRenderStatus(record.status);
    return status
      ? blocksProjectWork({
          status,
          workerActive: typeof record.workerActive === "boolean" ? record.workerActive : undefined,
        })
      : false;
  });
}

function subscribeToPendingEdits(
  edits: ReturnType<typeof useStudioPendingEdits>,
  listener: () => void,
) {
  const unsubscribe = edits.subscribeStudioEditSaving(listener);
  const onBlur = () => queueMicrotask(listener);
  document.addEventListener("focusin", listener);
  document.addEventListener("focusout", onBlur);
  return () => {
    unsubscribe();
    document.removeEventListener("focusin", listener);
    document.removeEventListener("focusout", onBlur);
  };
}

export function MotionEditorFrame({ children }: { children: ReactNode }) {
  const edits = useStudioPendingEdits();
  const { isStudioEditSaving, subscribeStudioEditSaving, hasStudioPendingEdits } = edits;
  const { t } = useI18n();
  const { projectId, waitForPendingDomEditSaves, writeBlockedReason, renderQueue } =
    useStudioShellContext();
  const cloudDiskless = useCloudDisklessMode();
  const historyOperation = useMotionHistoryOperation();
  const chrome = useOptionalWorkspaceChrome();
  const report = useWorkspaceEdits()?.report;
  useEffect(() => {
    if (chrome?.settingsOpen) usePlayerStore.getState().requestPlayback(false);
  }, [chrome?.settingsOpen]);
  const saving = useSyncExternalStore(
    subscribeStudioEditSaving,
    isStudioEditSaving,
    isStudioEditSaving,
  );
  const load = useRef({ id: crypto.randomUUID(), sent: false });
  // The workspace catalogue already says which template a project came from; exports are attributed to it.
  const templateId = chrome?.workspace.projects.find(
    (project) => project.id === projectId,
  )?.templateId;
  useEffect(() => {
    setProjectTemplate(templateId);
    return () => setProjectTemplate(undefined);
  }, [templateId]);
  useEffect(() => {
    setObservabilityContext({ projectId: projectId ?? null });
  }, [projectId]);
  useEffect(() => {
    if (load.current.sent) return;
    load.current.sent = true;
    setProjectTemplate(templateId);
    // Whatever is in memory right now; the timeline and file tree are usually still loading, so `unknown`.
    const player = usePlayerStore.getState();
    const loadDurationMs = Math.min(86_400_000, Math.round(performance.now()));
    const embedded = workspacePresentation(location.search).embedded;
    const project = projectFields(projectId);
    recordPerformanceMetric("openmotion.studio.load_ms", loadDurationMs, {
      unit: "millisecond",
      attributes: {
        embedded,
        ...(project.project_scope ? { project_scope: project.project_scope } : {}),
      },
    });
    void trackMotion("studio_load_result", {
      load_id: load.current.id,
      outcome: "success",
      embedded,
      duration_ms: loadDurationMs,
      ...project,
      ...projectScaleFields(player.timelineReady ? player.elements.length : undefined),
      ...openTemplateFields(),
    });
  }, []);
  // Cloud server-side exports run asynchronously on worker-render against an immutable frozen
  // snapshot, so keep autosave and project switching available unless an in-tab browser-local
  // WebCodecs render or a local-disk native render is active.
  const renderBlocksWorkspace =
    renderQueue.isRendering && (!cloudDiskless || hasActiveBrowserLocalRender(renderQueue.jobs));
  const blocked = renderBlocksWorkspace || historyOperation.busy || Boolean(writeBlockedReason);
  useStudioAutosave({
    projectId,
    blocked,
    flush: () => waitForPendingDomEditSaves({ blur: false }),
  });
  const saveState = t(
    historyOperation.busy
      ? "Updating version…"
      : renderQueue.isRendering
        ? "Rendering…"
        : writeBlockedReason
          ? "Needs attention"
          : saving
            ? "Saving…"
            : "",
  );
  const subscribe = useCallback(
    (listener: () => void) => subscribeToPendingEdits(edits, listener),
    [edits],
  );
  const dirty = useSyncExternalStore(subscribe, hasStudioPendingEdits, () => false) || saving;
  useLayoutEffect(
    () =>
      report?.({
        flush: waitForPendingDomEditSaves,
        blocked,
        dirty,
        saveState,
        message: writeBlockedReason || "",
      }),
    [report, waitForPendingDomEditSaves, blocked, dirty, saveState, writeBlockedReason],
  );
  const editor = (
    <MediaGatewayProvider>
      <HistoryRestoreFeedback />
      {children}
    </MediaGatewayProvider>
  );
  if (chrome) return editor;
  return (
    <WorkspaceFrame
      projectId={projectId}
      waitForSaves={waitForPendingDomEditSaves}
      blocked={blocked}
      dirty={dirty}
      message={writeBlockedReason || ""}
      saveState={saveState}
    >
      {editor}
    </WorkspaceFrame>
  );
}

function HistoryRestoreFeedback() {
  const { projectId, showToast } = useStudioShellContext();
  const status = useOptionalWorkspaceChrome()?.workspace.status;
  const shown = useRef(new Set<string>());
  useEffect(() => {
    const error = status?.historyRestoreError;
    if (status?.projectId !== projectId || !error || shown.current.has(error.requestId)) return;
    shown.current.add(error.requestId);
    showToast(error.message, "error");
  }, [projectId, status, showToast]);
  return null;
}

function WorkspaceHistoryActions() {
  const operation = useMotionHistoryOperation();
  return (
    <div className="motion-history-actions motion-header-history-actions">
      <div className="motion-history-actions">
        <TimelineHistoryButtons
          canUndo={operation.busy ? false : undefined}
          canRedo={operation.busy ? false : undefined}
        />
      </div>
      <MotionHistoryPopover />
    </div>
  );
}

function WorkspaceHeaderActions() {
  return (
    <>
      <WorkspaceProjectNavigation />
      <WorkspaceSaveStatus />
    </>
  );
}

const host: StudioHost = {
  mvpEditor: true,
  headerActions: <WorkspaceHeaderActions />,
  projectLabel: <WorkspaceProject />,
  communityAction: <></>,
  historyActions: <WorkspaceHistoryActions />,
  previewAction: <></>,
  windowMenu: <EditorLayoutMenu />,
  projectAction: <ProjectAgentAction />,
  themeToggle: false,

  AppFrame: MotionEditorFrame,
  desktopLink: false,
  feedback: false,
};

export function MotionEditorHost({ children }: { children: ReactNode }) {
  useEffect(() => {
    if (typeof window === "undefined" || typeof document === "undefined") return;
    return bindThumbnailPageLifecycle(window, document);
  }, []);
  return (
    <MotionHistoryProvider>
      <StudioHostContext.Provider value={host}>
        <OpenMotionAgentTools polyfillOnly />
        {children}
      </StudioHostContext.Provider>
    </MotionHistoryProvider>
  );
}

export function MotionStudioHost({ children }: { children: ReactNode }) {
  return (
    <I18nProvider>
      <MotionHistoryProvider>
        <StudioHostContext.Provider value={host}>
          <StudioErrorBoundary>
            <OpenMotionAgentTools />
            {children}
          </StudioErrorBoundary>
        </StudioHostContext.Provider>
      </MotionHistoryProvider>
    </I18nProvider>
  );
}
