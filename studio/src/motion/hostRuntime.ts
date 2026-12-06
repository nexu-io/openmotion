import type { RuntimeEnv } from "@opendesignai/contracts";
import { workspacePathname } from "@/shell/history";
import { declareCloudDisklessMode, legacyPreviewOrigin } from "@/shell/runtime";
import { MOTION_RUNTIME_CONFIG_ROUTE, isEditorSpaPath } from "../../../shared/spa-routes";
import { prefetchEditorBootstrap } from "../utils/editorOpeningValidation";
import { studioApiFetch } from "../utils/studioApiFetch";
import { requestedProject, validWorkspaceProject } from "./workspaceRouting";

type RuntimeDescriptor = { previewOrigin: string | null };
type HostedRuntime = {
  descriptor?: RuntimeDescriptor;
  request?: Promise<RuntimeDescriptor | Error>;
};

let mountedEnv: RuntimeEnv | undefined;
let hosted: HostedRuntime | undefined;

function requestDescriptor(runtime: HostedRuntime): Promise<RuntimeDescriptor | Error> {
  runtime.request ??= studioApiFetch(MOTION_RUNTIME_CONFIG_ROUTE)
    .then(async (response) => {
      if (!response.ok) throw new Error(`Motion runtime descriptor returned ${response.status}`);
      const { previewOrigin } = (await response.json()) as { previewOrigin?: unknown };
      return {
        previewOrigin: typeof previewOrigin === "string" ? new URL(previewOrigin).origin : null,
      };
    })
    .then(
      (descriptor) => {
        runtime.descriptor = descriptor;
        return descriptor;
      },
      (error: unknown) => {
        runtime.request = undefined;
        return error instanceof Error ? error : new Error(String(error));
      },
    );
  return runtime.request;
}

const storedId = (id: string | null): id is string =>
  !!id && id !== "project" && validWorkspaceProject(id);

function directEditorProject(): string | null {
  const pathname = workspacePathname();
  const { search, hash } = location;
  const query = new URLSearchParams(search);
  const projectId = requestedProject(search, hash, pathname);
  const sessionId = query.get("session");
  return isEditorSpaPath(pathname, search, hash) &&
    storedId(projectId) &&
    (sessionId === null || storedId(sessionId)) &&
    query.get("templates") !== "1"
    ? projectId
    : null;
}

export function runtimeMode(): RuntimeEnv["mode"] | undefined {
  return mountedEnv?.mode;
}

export function isolatedPreviewOrigin(): string | undefined {
  if (!hosted) return legacyPreviewOrigin();
  return hosted.descriptor?.previewOrigin ?? undefined;
}

/** Undefined once the preview origin is known; otherwise settles when the host's descriptor does. */
export function pendingHostRuntime(): Promise<void> | undefined {
  if (!hosted || hosted.descriptor) return;
  return requestDescriptor(hosted).then((result) => {
    if (result instanceof Error) throw result;
  });
}

export function afterHostRuntime(callback: () => void): void {
  if (!hosted || hosted.descriptor) return callback();
  void requestDescriptor(hosted).then((result) => {
    if (!(result instanceof Error)) callback();
  });
}

export function connectHostRuntime(env: RuntimeEnv, product: boolean): () => void {
  mountedEnv = env;
  if (!product) {
    return () => {
      if (mountedEnv === env) mountedEnv = undefined;
    };
  }
  const diskless: unknown = env.features.diskless;
  if (typeof diskless !== "boolean" && import.meta.env.DEV) {
    console.warn("features.diskless is not set; Motion runs as diskless.");
  }
  const restoreMode = declareCloudDisklessMode(diskless !== false);
  const runtime: HostedRuntime = {};
  hosted = runtime;
  void requestDescriptor(runtime);
  const projectId = directEditorProject();
  const releaseBootstrap = projectId ? prefetchEditorBootstrap(projectId) : undefined;
  return () => {
    releaseBootstrap?.();
    if (hosted === runtime) hosted = undefined;
    if (mountedEnv === env) mountedEnv = undefined;
    restoreMode();
  };
}
