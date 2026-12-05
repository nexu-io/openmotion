import { Navigate, useLocation, type createBrowserRouter } from "react-router";
import { isEditorSpaPath } from "../../../shared/spa-routes";
import { findLandingScene } from "../../../shared/studio-catalog";
import { workspacePageHref } from "../motion/workspacePageRouting";

const WORKSPACE_ORIGIN = "http://workspace.local";

/**
 * Legacy `/?page=...` pages migrated to canonical semantic paths across
 * Phase 4a -> 4b -> 4c so outbound links and inbound `/` redirects stay
 * in lockstep with zero double-navigation.
 */
const MIGRATED_LEGACY_QUERY_PAGES = new Set([
  // Phase 4a — low-coupling standalone surfaces
  "brand-kit",
  "mcp",
  "model",
  "model-hub",
  "skills",
  // Phase 4b — creative studios domain
  "assets",
  "audio",
  "cinema",
  "create",
  "design",
  "scenarios",
  "scenario",
  "sound",
  "shorts",
  "marketing",
  "explainer",
  "3d",
  // Phase 4c — core surfaces
  "explore",
  "motion",
  "settings",
  "editor",
  "api",
]);

/**
 * Resolve a legacy root-path URL (`/?page=...`, bare `/`, or
 * `/?project=...#project/...`) to its canonical semantic path URL, preserving
 * orthogonal query parameters (`embed`, `hostChrome`, `templates`, `template`,
 * `project`, `session`, `tracking_context`, etc.) and the `#project/...` hash.
 *
 * Returns `null` when the URL is already canonical, incomplete, or a root
 * template/hostChrome overlay embed.
 */
export function resolveLegacyQueryRedirect(
  pathname: string,
  search: string,
  hash = "",
): string | null {
  const normalizedPath = pathname || "/";
  if (normalizedPath !== "/") return null;

  const query = new URLSearchParams(search);
  const rawPage = query.get("page");
  if (rawPage !== null) {
    if (!MIGRATED_LEGACY_QUERY_PAGES.has(rawPage)) return null;
    if (rawPage === "model" && !query.get("model")) return null;
    if (rawPage === "model-hub" && !query.get("hub")) return null;
    if (rawPage === "create" && !findLandingScene(query.get("scene"))) return null;
  } else if (query.get("templates") === "1" || query.get("hostChrome") === "1") {
    return null;
  }

  const current = `${normalizedPath}${search}${hash}`;
  const canonical = workspacePageHref(`${WORKSPACE_ORIGIN}${current}`, {});
  const parsedCanonical = new URL(canonical, WORKSPACE_ORIGIN);
  if (parsedCanonical.pathname === "/" || canonical === current) return null;
  return canonical;
}

export function initializeMountedBookmark(
  router: ReturnType<typeof createBrowserRouter>,
): string | undefined {
  const { pathname, search, hash, state, key } = router.state.location;
  const base = (router.basename ?? "/").replace(/\/$/, "");
  if (pathname !== base && pathname !== base + "/") return;
  if (!new URLSearchParams(search).has("page")) {
    if (state?.motionLanding === true || state?.motionLandingHref === search + hash) return;
    if (!isEditorSpaPath("/", search, hash)) return;
  }

  const target = resolveLegacyQueryRedirect("/", search, hash);
  if (!target) return key;
  const url = new URL(target, WORKSPACE_ORIGIN);
  const landing = url.pathname === "/motion";
  void router.navigate(landing ? "/" + url.search + url.hash : target, {
    replace: true,
    state: landing ? { ...state, motionLanding: true } : state,
  });
}

export function LegacyQueryRedirect() {
  const { pathname, search, hash, state } = useLocation();
  const target = resolveLegacyQueryRedirect(pathname, search, hash);
  return target ? <Navigate to={target} replace state={state} /> : null;
}
