import type { RuntimeEnv } from "@opendesignai/contracts";
import { workspacePathname } from "./runtime/workspaceHistory";
import {
  declareCloudDisklessMode,
  legacyPreviewOrigin,
  RUNTIME_CONFIG_TIMEOUT_MS,
} from "./runtime/cloudRuntime";
import { MOTION_RUNTIME_CONFIG_ROUTE, isEditorSpaPath } from "../../../shared/spa-routes";
import { prefetchEditorBootstrap } from "../utils/editorOpeningValidation";
import { studioApiFetch } from "../utils/studioApiFetch";
import { requestedProject, validWorkspaceProject } from "./workspaceRouting";

type RuntimeDescriptor = { previewOrigin: string | null };
type HostedRuntime = {
  controller?: AbortController;
  descriptor?: RuntimeDescriptor;
  request?: Promise<RuntimeDescriptor | Error>;
};

let mountedEnv: { env: RuntimeEnv } | undefined;
let hosted: HostedRuntime | undefined;
let disconnectActive: (() => void) | undefined;

function requestDescriptor(runtime: HostedRuntime): Promise<RuntimeDescriptor | Error> {
  if (runtime.request) return runtime.request;
  const controller = new AbortController();
  runtime.controller = controller;
  const timeout = setTimeout(() => {
    controller.abort(new DOMException("Motion runtime descriptor timed out", "TimeoutError"));
  }, RUNTIME_CONFIG_TIMEOUT_MS);
  runtime.request = studioApiFetch(MOTION_RUNTIME_CONFIG_ROUTE, { signal: controller.signal })
    .then(async (response) => {
      if (!response.ok) throw new Error(`Motion runtime descriptor returned ${response.status}`);
      const { previewOrigin } = (await response.json()) as { previewOrigin?: unknown };
      return {
        previewOrigin: typeof previewOrigin === "string" ? new URL(previewOrigin).origin : null,
      };
    })
    .finally(() => clearTimeout(timeout))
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

function directEditorProject(basePath?: string): string | null {
  const pathname = workspacePathname(location.pathname, basePath);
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
  return mountedEnv?.env.mode;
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
  const runtime = hosted;
  if (!runtime || runtime.descriptor) return callback();
  void requestDescriptor(runtime).then((result) => {
    if (hosted === runtime && !(result instanceof Error)) callback();
  });
}

export function connectHostRuntime(
  env: RuntimeEnv,
  product: boolean,
  basePath?: string,
): () => void {
  const previous = disconnectActive;
  const disconnect = product ? connectProduct(env, basePath) : connectEnv(env);
  let connected = true;
  const release = () => {
    if (!connected) return;
    connected = false;
    if (disconnectActive === release) disconnectActive = undefined;
    disconnect();
  };
  disconnectActive = release;
  previous?.();
  return release;
}

function connectEnv(env: RuntimeEnv): () => void {
  const mounted = { env };
  mountedEnv = mounted;
  return () => {
    if (mountedEnv === mounted) mountedEnv = undefined;
  };
}

function connectProduct(env: RuntimeEnv, basePath?: string): () => void {
  const releaseEnv = connectEnv(env);
  const diskless: unknown = env.features.diskless;
  if (typeof diskless !== "boolean" && import.meta.env.DEV) {
    console.warn("features.diskless is not set; Motion runs as diskless.");
  }
  const restoreMode = declareCloudDisklessMode(diskless !== false);
  const runtime: HostedRuntime = {};
  hosted = runtime;
  if (diskless === false) runtime.descriptor = { previewOrigin: null };
  else void requestDescriptor(runtime);
  const projectId = directEditorProject(basePath);
  const releaseBootstrap = projectId ? prefetchEditorBootstrap(projectId) : undefined;
  return () => {
    releaseBootstrap?.();
    if (hosted === runtime) hosted = undefined;
    runtime.controller?.abort();
    releaseEnv();
    restoreMode();
  };
}
