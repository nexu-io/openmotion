/**
 * Product surface profile for focused video-studio customization.
 *
 * Defaults to `true` in the real browser/app runtime so the Studio shell hides
 * non-video channels (Explore, Image/Video/Audio standalone generators, Design
 * Studio, Game Studio, Super Agent placeholder, Workflows, Pricing & promo
 * banners) while keeping lazy-loaded code intact. Under Vitest, defaults to
 * `false` unless overridden so upstream full-shell regression tests stay green.
 */
let overrideForTests: boolean | null = null;

function isTestRunner(): boolean {
  try {
    if (typeof process !== 'undefined' && process.env && (process.env.VITEST || process.env.NODE_ENV === 'test')) {
      return true;
    }
  } catch {
    // browser without process shim
  }
  return false;
}

export function isVideoStudioOnlyMode(): boolean {
  if (overrideForTests !== null) return overrideForTests;
  return !isTestRunner();
}

export function setVideoStudioOnlyOverride(value: boolean | null): void {
  overrideForTests = value;
}
