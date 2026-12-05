// @vitest-environment happy-dom
import { StrictMode, act } from "react";
import { createRoot } from "react-dom/client";
import { createFakeHost } from "@opendesignai/contracts/testing";
import { afterEach, beforeAll, beforeEach, expect, it, vi } from "vitest";
import { StudioRouterProvider } from "../../router/createAppRouter";
import { preloadAllWorkspacePages } from "../../router/lazyPages";
import { setCachedCloudDisklessMode } from "../../utils/cloudRuntime";
import { navigateWorkspaceHistory } from "../../utils/workspaceHistory";
import { mount } from "../App";
import { resetBannerDismissal, setCampaignsEnabled } from "../campaign";
import { MotionApp } from "../MotionApp";
import { MotionAppShell } from "../MotionAppShell";
import { loadReportingTransport } from "../reporting";
import { trackMotion } from "../tracking";

vi.mock("../tracking", async (importOriginal) => ({
  ...(await importOriginal<typeof import("../tracking")>()),
  trackMotion: vi.fn(async () => "queued"),
}));

globalThis.IS_REACT_ACT_ENVIRONMENT = true;

beforeAll(async () => {
  await Promise.all([preloadAllWorkspacePages(), loadReportingTransport()]);
});

beforeEach(() => {
  setCachedCloudDisklessMode(false);
  setCampaignsEnabled(true);
  resetBannerDismissal();
  vi.mocked(trackMotion).mockClear();
  vi.spyOn(Date, "now").mockReturnValue(Date.parse("2026-11-22T10:00:00+08:00"));
  vi.stubGlobal(
    "fetch",
    vi.fn(async () => Response.json({ error: "Sign in required" }, { status: 401 })),
  );
});

afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  setCampaignsEnabled(false);
  history.replaceState(null, "", "/");
});

it.each([
  { name: "standalone", basePath: "/", mounted: false },
  { name: "mounted at /", basePath: "/", mounted: true },
  { name: "mounted at /motion", basePath: "/motion", mounted: true },
])("renders and tracks Motion navigation in $name", async ({ basePath, mounted }) => {
  const href = (path: string) => (basePath === "/" ? path : basePath + path);
  history.replaceState(null, "", basePath === "/" ? "/motion" : basePath);
  const host = document.createElement("section");
  if (mounted) host.dataset.feedbackModal = "";
  const container = document.createElement("div");
  container.dataset.odProduct = "motion";
  host.append(container);
  document.body.append(host);
  let unmount: (() => void) | undefined;
  try {
    await act(async () => {
      if (mounted) {
        unmount = mount(
          container,
          createFakeHost({ product: "motion", basePath }).context(),
        ).unmount;
      } else {
        const root = createRoot(container);
        unmount = () => root.unmount();
        root.render(
          <StrictMode>
            <MotionAppShell>
              <StudioRouterProvider>
                <MotionApp />
              </StudioRouterProvider>
            </MotionAppShell>
          </StrictMode>,
        );
      }
    });

    const navigation = container.querySelector<HTMLElement>('nav[aria-label="Creative studio"]');
    expect(navigation).not.toBeNull();
    expect(container.querySelector(".om-account-trigger") !== null).toBe(!mounted);
    expect(container.querySelector('[aria-label="Black Friday campaign banner"]') !== null).toBe(
      !mounted,
    );
    const motionViews = () =>
      vi
        .mocked(trackMotion)
        .mock.calls.filter(
          ([event, properties]) =>
            event === "page_view" && "studio_id" in properties && properties.studio_id === "motion",
        );
    expect(motionViews()).toEqual([
      [
        "page_view",
        expect.objectContaining({
          page_name: "creative_studio",
          landing: true,
          nav_layout: "top",
          has_project: false,
        }),
      ],
    ]);

    const mcpMenu = navigation?.querySelector<HTMLButtonElement>(
      'button[aria-label="Generate with Open Design MCP"]',
    );
    expect(mcpMenu).toBeDefined();
    await act(async () => mcpMenu?.click());
    const popup = document.querySelector(
      '[role="dialog"][aria-label="Generate with Open Design MCP"]',
    );
    expect(popup).not.toBeNull();
    expect(container.contains(popup)).toBe(mounted);

    const explore = navigation?.querySelector<HTMLButtonElement>('button[aria-label="Explore"]');
    expect(explore).toBeDefined();
    await act(async () => explore?.click());
    expect(location.pathname).toBe(href("/explore"));
    const exploreClicks = vi
      .mocked(trackMotion)
      .mock.calls.filter(
        ([event, properties]) =>
          event === "ui_click" && "element" in properties && properties.element === "nav_explore",
      );
    expect(exploreClicks).toEqual([
      [
        "ui_click",
        expect.objectContaining({
          page_name: "creative_studio",
          area: "creative_nav",
          nav_target: "explore",
          nav_layout: "top",
        }),
      ],
    ]);

    await act(async () => navigateWorkspaceHistory(href("/explore?medium=video")));
    const exploreViews = vi
      .mocked(trackMotion)
      .mock.calls.filter(
        ([event, properties]) => event === "page_view" && properties.page_name === "explore",
      );
    expect(exploreViews).toHaveLength(1);
    await act(async () => navigateWorkspaceHistory(href("/motion")));
    expect(motionViews()).toHaveLength(2);
  } finally {
    await act(async () => unmount?.());
    host.remove();
  }
});
