/**
 * DSH Go surface detection, mirroring dsh-bottom-info-bar's public contract:
 *   1. <html data-dsh-app-layout="drawer|desktop"> (DSH Go web phone layout)
 *   2. <html data-dsh-go-island> (whole-page WebView island)
 *   3. location.hash containing "dsh-go-island=" or window.DshGoIsland
 * Desktop DSH has none of these signals and keeps its existing layout.
 */
export function dshGoSurfaceEnabled(
  doc: Document | undefined = typeof document !== "undefined" ? document : undefined,
  win: Window | undefined = typeof window !== "undefined" ? window : undefined,
): boolean {
  try {
    if (!doc || !doc.documentElement) return false;
    const root = doc.documentElement;
    if (root.getAttribute("data-dsh-app-layout") !== null) return true;
    if (root.getAttribute("data-dsh-go-island") !== null) return true;
    let island = false;
    try { island = !!(win && typeof (win as unknown as { DshGoIsland?: unknown }).DshGoIsland !== "undefined"); } catch { island = false; }
    if (!island && win && win.location) {
      island = String(win.location.hash || "").includes("dsh-go-island=");
    }
    if (island) {
      try { root.setAttribute("data-dsh-go-island", "1"); } catch { /* JS detection still applies */ }
      return true;
    }
    return false;
  } catch { return false; }
}

/**
 * Normalize the hash / DshGoIsland channel into the same data-dsh-go-island
 * attribute CSS uses, so a page loaded through an island is styled and
 * behaves like the drawer surface even before any component mounts.
 */
export function installDshGoSurfaceSignal(): boolean {
  if (typeof document === "undefined") return false;
  const enabled = dshGoSurfaceEnabled();
  // dshGoSurfaceEnabled already writes the attribute for hash / DshGoIsland.
  return enabled;
}
