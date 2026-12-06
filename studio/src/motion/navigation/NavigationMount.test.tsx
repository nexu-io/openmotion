// @vitest-environment happy-dom
import { StrictMode, act } from "react";
import { createRoot } from "react-dom/client";
import { createFakeHost } from "@opendesignai/contracts/testing";
import { afterEach, beforeAll, beforeEach, expect, it, vi } from "vitest";
import { connectLegacyTracking } from "../../legacy-host/tracking";
import { StudioRouterProvider } from "../../router/createAppRouter";
import { preloadAllWorkspacePages } from "../../router/lazyPages";
import { setCloudFeatureOverridesForTest } from "../../utils/cloudFeatures";
import { setCachedCloudDisklessMode } from "../../utils/cloudRuntime";
import { navigateWorkspaceHistory } from "../../utils/workspaceHistory";
import { mount } from "../App";
import { resetBannerDismissal, setCampaignsEnabled } from "../campaign";
import { MotionApp } from "../MotionApp";
import { MotionAppShell } from "../MotionAppShell";
import { trackMotion } from "../tracking";
import { openAgentSettings } from "../useLocalAgents";

vi.mock("../tracking", async (importOriginal) => ({
  ...(await importOriginal<typeof import("../tracking")>()),
  trackMotion: vi.fn(async () => "queued"),
}));

vi.mock("../shell/applicationChrome", async (importOriginal) => ({
  ...(await importOriginal<typeof import("../shell/applicationChrome")>()),
  WorkspaceUtilityActions: () => null,
}));

globalThis.IS_REACT_ACT_ENVIRONMENT = true;

beforeAll(() => preloadAllWorkspacePages());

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
  setCloudFeatureOverridesForTest(null);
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
  const shell = mounted ? createFakeHost({ product: "motion", basePath }) : null;
  const disconnect = shell ? undefined : connectLegacyTracking();
  const trackingCalls = () =>
    shell
      ? shell.state.tracked.map(({ event, properties }) => [event, properties ?? {}] as const)
      : vi.mocked(trackMotion).mock.calls;
  let unmount: (() => void) | undefined;
  try {
    await act(async () => {
      if (shell) {
        unmount = mount(container, shell.context()).unmount;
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
      trackingCalls().filter(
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
    const exploreClicks = trackingCalls().filter(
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
    const exploreViews = trackingCalls().filter(
      ([event, properties]) =>
        event === "page_view" && "page_name" in properties && properties.page_name === "explore",
    );
    expect(exploreViews).toHaveLength(1);
    await act(async () => navigateWorkspaceHistory(href("/motion")));
    expect(motionViews()).toHaveLength(2);
  } finally {
    await act(async () => unmount?.());
    disconnect?.();
    host.remove();
  }
});

async function withMountedEditor(
  check: (target: HTMLDivElement, shell: ReturnType<typeof createFakeHost>) => Promise<void>,
) {
  const projectId = "11111111-1111-1111-1111-111111111111";
  const artifact = { id: projectId, projectId, kind: "motion-project", title: "First project" };
  const session = { id: projectId, artifacts: [artifact] };
  const fallback = vi.mocked(fetch).getMockImplementation()!;
  vi.mocked(fetch).mockImplementation(async (input, init) => {
    const { pathname } = new URL(String(input), location.origin);
    const [, prefix, resource, id, action] = pathname.split("/");
    if (prefix !== "motion-api") return fallback(input, init);
    if (resource === "projects" && !id) {
      return Response.json({ activeId: projectId, projects: [artifact], sessions: [session] });
    }
    if (resource === "sessions" && id === projectId && !action) return Response.json(session);
    if (resource === "projects" && id === projectId && action === "open") {
      return Response.json({ projectId, revision: "r" });
    }
    return fallback(input, init);
  });
  history.replaceState(null, "", `/motion/editor/${projectId}`);
  const target = document.createElement("div");
  target.dataset.odProduct = "motion";
  document.body.append(target);
  let unmount: (() => void) | undefined;
  const shell = createFakeHost({
    product: "motion",
    basePath: "/motion",
    locale: "en",
    env: { features: { diskless: false } },
  });
  try {
    await act(async () => {
      unmount = mount(target, shell.context()).unmount;
    });
    await check(target, shell);
  } finally {
    await act(async () => unmount?.());
    target.remove();
  }
}

it.each([
  ["Settings", "general"],
  ["Model gateway", "providers"],
  ["Help", "help"],
])("opens %s from the Motion sidebar without standalone navigation", async (label, section) => {
  await withMountedEditor(async (target) => {
    const button = target.querySelector<HTMLButtonElement>(
      `.motion-sidebar [aria-label="Application navigation"] button[aria-label="${label}"]`,
    );
    expect(button).not.toBeNull();
    await act(async () => button!.click());
    expect(location.pathname).toBe(`/motion/settings/${section}`);
  });
});

it("sends mounted settings to the shell and opens Brand Kit within Motion", async () => {
  setCloudFeatureOverridesForTest({ brandKit: true, localAgents: true });
  await withMountedEditor(async (target, shell) => {
    const settingsCalls = () =>
      shell.state.chrome.filter(({ method }) => method === "openSettings");
    const editor = location.pathname;
    for (const [label, section] of [
      ["Settings", "general"],
      ["Model gateway", "providers"],
      ["Help", "help"],
    ]) {
      await act(async () => navigateWorkspaceHistory(editor));
      const button = target.querySelector<HTMLButtonElement>(
        `.motion-sidebar button[aria-label="${label}"]`,
      );
      expect(button, label).not.toBeNull();
      await act(async () => button!.click());
      expect.soft(settingsCalls().at(-1)?.params).toEqual({ section });
      expect.soft(location.pathname).toBe(editor);
    }

    await act(async () => navigateWorkspaceHistory("/model-hub/gemini-4"));
    const modelSignIn = target.querySelector<HTMLButtonElement>(
      ".om-model-hub-hero button[data-primary]",
    );
    expect(modelSignIn).not.toBeNull();
    await act(async () => modelSignIn!.click());
    expect.soft(settingsCalls().at(-1)?.params).toEqual({ section: "account" });
    expect.soft(location.pathname).toBe("/motion/model-hub/gemini-4");

    await act(async () => navigateWorkspaceHistory("/explore"));
    await act(async () => openAgentSettings());
    expect.soft(settingsCalls().at(-1)?.params).toEqual({ section: "local" });
    expect.soft(location.pathname).toBe("/motion/explore");

    await act(async () => navigateWorkspaceHistory("/explore"));
    const callsBeforeBrandKit = settingsCalls().length;
    const brandKit = target.querySelector<HTMLButtonElement>(
      '.om-app-header button[aria-label="Brand Kit"]',
    );
    expect(brandKit).not.toBeNull();
    await act(async () => brandKit!.click());
    expect.soft(settingsCalls()).toHaveLength(callsBeforeBrandKit);
    expect.soft(location.pathname).toBe("/motion/brand-kit");
  });
});

it("opens the project row actions inside the Motion mount", async () => {
  await withMountedEditor(async (target) => {
    const actions = target.querySelector<HTMLButtonElement>(
      '.motion-sidebar button[aria-label="Actions for First project"]',
    );
    expect(actions).not.toBeNull();
    await act(async () => actions!.click());
    const item = Array.from(document.querySelectorAll('[role="menuitem"]')).find(
      (element) => element.textContent === "Export project",
    );
    expect(item).toBeDefined();
    expect(target.contains(item!)).toBe(true);
  });
});

it("opens the header resource and search tooltips inside the Motion mount", async () => {
  await withMountedEditor(async (target) => {
    for (const label of ["Workspace assets", "Search workspace"]) {
      const trigger = target.querySelector<HTMLButtonElement>(
        `.om-app-header button[aria-label="${label}"]`,
      );
      expect(trigger).not.toBeNull();
      await act(async () => trigger!.focus());
      const tooltip = Array.from(document.querySelectorAll('[role="tooltip"]')).find(
        (element) => element.textContent === label,
      );
      expect(tooltip, label).toBeDefined();
      expect.soft(target.contains(tooltip!), label).toBe(true);
      await act(async () => trigger!.blur());
    }
  });
});
