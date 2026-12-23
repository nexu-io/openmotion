// Desktop-only pin. The browser Connect Script has a separate origin-based policy.
export const CLOUD_STUDIO = 'https://open-design.ai/studio/';
export const CLOUD_ORIGIN = new URL(CLOUD_STUDIO).origin;
const mount = '/studio';

// Explicit document roots. A new backend or user-content path must never inherit IPC.
const CLOUD_PAGES = new Set([
  'explore', 'create', 'motion', 'cinema', 'design', 'sound', 'audio', 'studios',
  'scenarios', 'game', 'agent', 'super-agent', 'skills', 'models', 'model-hub',
  'assets', 'brand-kit', 'settings', 'mcp-setup', 'templates', 'editor', '404',
]);

export function isCloudDocument(raw: string): boolean {
  if (/[\\%\x00-\x20]|(?:^|\/)\.{1,2}(?:\/|$)/.test(raw.split(/[?#]/, 1)[0]!)) return false;
  try {
    const url = new URL(raw);
    if (url.origin !== CLOUD_ORIGIN || url.username || url.password || url.protocol !== 'https:') return false;
    if (url.pathname === mount || url.pathname === mount + '/') return true;
    if (!url.pathname.startsWith(mount + '/') || url.pathname.includes('//')) return false;
    const path = url.pathname.slice(mount.length + 1);
    return CLOUD_PAGES.has(path.split('/')[0]!) && /^[\w/-]+$/.test(path) &&
      !/^settings\/billing(?:\/|$)/i.test(path);
  } catch {
    return false;
  }
}

export function cloudTarget(path?: string): string {
  if (!path?.startsWith('/') || path.startsWith('//')) return CLOUD_STUDIO;
  const raw = CLOUD_ORIGIN + (/^\/studio(?:[/?#]|$)/.test(path) ? path : mount + path);
  return isCloudDocument(raw) ? new URL(raw).href : CLOUD_STUDIO;
}

export function isCloudLoginPage(url: URL): boolean {
  return (url.origin === CLOUD_ORIGIN && /^\/studio\/auth\/(login|callback)$/.test(url.pathname)) ||
    (url.origin === 'https://amr-api.open-design.ai' && url.pathname === '/api/auth/oauth2/authorize');
}

export function isCloudLogout(request: { method: string; statusCode: number; url: string }): boolean {
  if (request.method !== 'POST' || request.statusCode !== 200) return false;
  const url = new URL(request.url);
  return url.origin === CLOUD_ORIGIN && url.pathname === '/studio/auth/logout';
}

export class CloudDocumentTrust {
  private trusted = false;

  commit(url: string, sameDocument = false): void {
    this.trusted = (!sameDocument || this.trusted) && isCloudDocument(url);
  }

  get active(): boolean {
    return this.trusted;
  }
}
