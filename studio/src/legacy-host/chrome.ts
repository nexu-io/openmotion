import {
  hostErr,
  hostOk,
  isInAppPath,
  isPlainObject,
  provideCapability,
  type CapabilityHandlers,
  type ChromeV1,
  type SettingsRequest,
  type ProjectRef,
} from "@opendesignai/contracts";
import {
  moveWorkspaceHistory,
  navigateWorkspaceHistory,
  workspaceHistoryIndex,
} from "@/shell/history";
import { isSpaRoutePath } from "../../../shared/spa-routes";
import { createLegacyLeave } from "./leave";

export function createLegacyChrome(
  emitLeave: (request: ChromeV1["events"]["leaveRequested"]) => void,
  emitProject: (value: { project: ProjectRef | null }) => void,
) {
  let openSettings: ((request: SettingsRequest) => void) | undefined;
  let active: ProjectRef | null = null;
  let allowedUnloadUntil = 0;
  const leave = createLegacyLeave(emitLeave, (message) => window.confirm(message));
  const beforeUnload = (event: BeforeUnloadEvent) => {
    if (Date.now() < allowedUnloadUntil) {
      allowedUnloadUntil = 0;
      return;
    }
    if (leave.close()) return;
    event.preventDefault();
    event.returnValue = true;
  };

  function navigateDocument(to: string, replace = false) {
    allowedUnloadUntil = Date.now() + 1_000;
    try {
      if (replace) window.location.replace(to);
      else window.location.assign(to);
    } catch (error) {
      allowedUnloadUntil = 0;
      throw error;
    }
  }

  async function navigate(to: string, replace?: boolean) {
    if (!(await leave.request())) return hostErr("ABORTED", "Navigation cancelled");
    if (isSpaRoutePath(new URL(to, location.origin).pathname))
      await navigateWorkspaceHistory(to, replace);
    else navigateDocument(to, replace);
    return hostOk(null);
  }

  window.addEventListener("beforeunload", beforeUnload);
  return {
    navigate,
    methods: {
      navigate: ({ to, replace }) =>
        isInAppPath(to)
          ? navigate(to, replace)
          : hostErr("INVALID_PARAMS", "Expected an in-app path"),
      async back({ fallback = "/" }) {
        if (!isInAppPath(fallback)) return hostErr("INVALID_PARAMS", "Expected an in-app path");
        if (!(workspaceHistoryIndex() ?? 0)) return navigate(fallback);
        if (!(await leave.request())) return hostErr("ABORTED", "Navigation cancelled");
        moveWorkspaceHistory(-1);
        return hostOk(null);
      },
      openSettings(request) {
        if (!openSettings) return hostErr("BUSY", "Studio is starting");
        openSettings(request);
        return hostOk(null);
      },
      setLeaveGuard({ guard, id }) {
        if (
          (guard !== null && (typeof guard?.message !== "string" || !guard.message)) ||
          (id !== undefined && (typeof id !== "string" || !id))
        ) {
          return hostErr("INVALID_PARAMS", "Invalid leave guard");
        }
        leave.set(guard, id);
        return hostOk(null);
      },
      confirmLeave(params: unknown) {
        const requestId = isPlainObject(params) ? params.requestId : undefined;
        if (typeof requestId !== "string" || !requestId)
          return hostErr("INVALID_PARAMS", "Missing leave request ID");
        return leave.confirm(requestId)
          ? hostOk(null)
          : hostErr("CONFLICT", "Leave request ended");
      },
    } satisfies Omit<CapabilityHandlers<ChromeV1>, "requestSignIn" | "setTitle">,
    projects: provideCapability("projects@1", {
      getActive: () => hostOk({ project: active }),
      setActive({ project }) {
        if (
          project !== null &&
          (typeof project?.id !== "string" ||
            !project.id ||
            (project.href !== undefined && !isInAppPath(project.href)))
        ) {
          return hostErr("INVALID_PARAMS", "Invalid active project");
        }
        if (
          active?.id !== project?.id ||
          active?.title !== project?.title ||
          active?.href !== project?.href
        ) {
          active = project;
          emitProject({ project });
        }
        return hostOk(null);
      },
    }),
    bindSettings(open: NonNullable<typeof openSettings>) {
      openSettings = open;
      return () => {
        if (openSettings === open) openSettings = undefined;
      };
    },
    dispose() {
      leave.dispose();
      window.removeEventListener("beforeunload", beforeUnload);
    },
  };
}
