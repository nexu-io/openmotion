import { useEffect, useState } from "react";
import { studioApiFetch } from "../../utils/studioApiFetch";

export const RUNTIME_CONFIG_TIMEOUT_MS = 8000;

let cachedCloudMode: boolean | null = null;
let declaration: { diskless: boolean } | null = null;
let inflightDetection: Promise<boolean> | null = null;
const listeners = new Set<(cloud: boolean) => void>();

function notify(cloud: boolean): void {
  for (const listener of listeners) {
    try {
      listener(cloud);
    } catch {
      // Ignore subscriber errors.
    }
  }
}

const cloudShellSignals = {
  session: '[content="cloud-diskless"]',
  fileSource: '[data-file-source="query"]',
  editorOpen: '[data-editor-open="1"]',
};

function runtimeMeta(selector: string): boolean {
  return (
    typeof document !== "undefined" &&
    Boolean(document.head?.querySelector(`meta[name="openmotion-runtime"]${selector}`))
  );
}

export function legacyPreviewOrigin(): string | undefined {
  return typeof document === "undefined" ? undefined :
    document.querySelector<HTMLMetaElement>('meta[name="openmotion-preview-origin"]')?.content;
}

export function hasCloudShellSignal(signal: keyof typeof cloudShellSignals): boolean {
  return declaration?.diskless ?? runtimeMeta(cloudShellSignals[signal]);
}

/** Fixes the mode for one mount; the returned function restores legacy detection. */
export function declareCloudDisklessMode(diskless: boolean): () => void {
  const current = { diskless };
  declaration = current;
  notify(diskless);
  return () => {
    if (declaration !== current) return;
    declaration = null;
    notify(getCachedCloudDisklessMode());
  };
}

/** Synchronous result of shell detection or the legacy config probe. */
export function getCachedCloudDisklessMode(): boolean {
  return declaration?.diskless ?? cachedCloudMode ?? (typeof document !== "undefined" && Boolean(
    legacyPreviewOrigin()
    || runtimeMeta('[content="cloud-diskless"]')
    || (typeof window !== "undefined"
      && (window as { __OPENMOTION_OBSERVABILITY__?: { deploymentMode?: unknown } })
        .__OPENMOTION_OBSERVABILITY__?.deploymentMode === "cloud-container"),
  ));
}

/**
 * Resolve cloud-diskless mode synchronously when known, or await an already
 * in-flight startup config probe (from `warmCloudDisklessMode()`) without
 * initiating an unrequested fetch.
 */
export function resolvePendingCloudDisklessMode(): Promise<boolean> {
  if (declaration) return Promise.resolve(declaration.diskless);
  if (cachedCloudMode !== null) return Promise.resolve(cachedCloudMode);
  if (getCachedCloudDisklessMode()) return Promise.resolve(true);
  if (inflightDetection) return inflightDetection;
  return Promise.resolve(false);
}

/** Explicitly mark cloud mode (used by tests or when a project response already confirmed cloud-diskless). */
export function setCachedCloudDisklessMode(value: boolean | null): void {
  cachedCloudMode = value;
  inflightDetection = null;
  if (value !== null && !declaration) notify(value);
}

/** Prefer the cloud shell declaration. Older and native shells use the config probe. */
export function ensureCloudDisklessMode(): Promise<boolean> {
  if (declaration) return Promise.resolve(declaration.diskless);
  if (cachedCloudMode !== null) return Promise.resolve(cachedCloudMode);
  if (getCachedCloudDisklessMode()) {
    setCachedCloudDisklessMode(true);
    return Promise.resolve(true);
  }
  if (inflightDetection) return inflightDetection;
  if (typeof window === "undefined" || typeof fetch !== "function") {
    cachedCloudMode = false;
    return Promise.resolve(false);
  }
  const probe = studioApiFetch("/__hyperframes_config")
    .then(async (res) => {
      if (!res.ok) return false;
      const data = (await res.json().catch(() => null)) as { mode?: unknown; diskless?: unknown } | null;
      return Boolean(data && (data.mode === "cloud-diskless" || data.diskless === true));
    })
    .catch(() => false);
  let deadline: ReturnType<typeof setTimeout> | undefined;
  inflightDetection = Promise.race([probe, new Promise<boolean>((resolve) => {
    deadline = setTimeout(resolve, RUNTIME_CONFIG_TIMEOUT_MS, false);
  })])
    .then((isCloud) => {
      clearTimeout(deadline);
      cachedCloudMode = isCloud;
      inflightDetection = null;
      if (!declaration) notify(isCloud);
      return isCloud;
    });
  return inflightDetection;
}

/** Kick off config detection lazily without blocking callers. */
export function warmCloudDisklessMode(): void {
  if (!declaration && cachedCloudMode === null && !inflightDetection) {
    void ensureCloudDisklessMode();
  }
}

export function subscribeCloudDisklessMode(listener: (cloud: boolean) => void): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

/** React hook returning current cloud-diskless status synchronously from cache and updating if config confirms cloud. */
export function useCloudDisklessMode(): boolean {
  const [isCloud, setIsCloud] = useState<boolean>(() => getCachedCloudDisklessMode());
  useEffect(() => {
    const known = declaration?.diskless ?? cachedCloudMode;
    if (known !== null) {
      setIsCloud(known);
    }
    return subscribeCloudDisklessMode((next) => setIsCloud(next));
  }, []);
  return isCloud;
}
