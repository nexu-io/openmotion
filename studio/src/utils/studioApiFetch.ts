import { workspaceEditorProjectId } from "@/shell/history";
import { hasCloudShellSignal } from "@/shell/runtime";
import { STUDIO_API_SAME_ORIGIN_CREDENTIALS } from "../components/editor/manualEditingAvailability";
import { projectSourceReadUrl } from '../../../shared/project-source-url';
import { parseProjectIdFromHash } from './projectRouting';
import { diagnosticFetch } from '@/shell/diagnosticRequests';

const LOOPBACK_HOSTS = new Set(["localhost", "127.0.0.1", "[::1]"]);
const prefetched = new Map<string, Promise<Response | { error: unknown }>>();

function studioApiCredentials(): RequestCredentials {
  if (STUDIO_API_SAME_ORIGIN_CREDENTIALS) return "same-origin";
  const host = globalThis.location?.hostname;
  if (host && !LOOPBACK_HOSTS.has(host)) return "same-origin";
  // The cloud shell also authenticates with same-origin cookies when served locally.
  return hasCloudShellSignal("session") ? "same-origin" : "omit";
}

/** New cloud hosts advertise an extensionless route for current file responses.
 * A per-file GET always means "latest", even when the path happens to end in .svg. */
function hostedFileReadUrl(input: string, method = "GET"): string {
  if (!/^(GET|HEAD)$/i.test(method)) return input;
  const match = /^\/api\/projects\/([^/?#]+)\/files\/([^?#]+)(?:\?([^#]*))?$/.exec(input);
  if (!match || !hasCloudShellSignal("fileSource")) return input;
  try {
    const read = projectSourceReadUrl(decodeURIComponent(match[1]), decodeURIComponent(match[2]));
    return match[3] ? read + "&" + match[3] : read;
  } catch {
    return input; // Let the API return its normal error for malformed paths.
  }
}

/** Starts a GET that the next plain `studioApiFetch` of the same URL consumes, like a document preload. */
export function prefetchStudioApi(input: string): () => void {
  const target = hostedFileReadUrl(studioProjectUrl(input));
  const early = prefetched.get(target) ??
    diagnosticFetch(target, { credentials: studioApiCredentials() }).catch((error: unknown) => ({ error }));
  prefetched.set(target, early);
  return () => {
    if (prefetched.get(target) !== early) return;
    prefetched.delete(target);
    void early.then((response) => {
      if (response instanceof Response) void response.body?.cancel().catch(() => {});
    });
  };
}

export function studioApiFetch(input: RequestInfo | URL, init?: RequestInit): Promise<Response> {
  const target = typeof input === "string" ? hostedFileReadUrl(studioProjectUrl(input), init?.method) : input;
  const read = () => diagnosticFetch(target, { ...init, credentials: studioApiCredentials() });
  if (typeof target !== "string" || init?.method || init?.headers || init?.body) return read();
  const early = prefetched.get(target);
  if (!early) return read();
  prefetched.delete(target);
  return early.then((response) => (response instanceof Response ? response : read()));
}

export function studioProjectUrl(input: string, projectId?: string | null): string {
  if (!input.startsWith('/api/') || input === '/api/projects' || input.startsWith('/api/projects/')) return input;
  const location = globalThis.location;
  const id = projectId ?? (location && (workspaceEditorProjectId(location.pathname) ?? new URLSearchParams(location.search).get('project') ?? parseProjectIdFromHash(location.hash)));
  if (!id) return input;
  const url = new URL(input, 'http://studio.local');
  if (!url.searchParams.has('projectId')) url.searchParams.set('projectId', id);
  return url.pathname + url.search;
}
