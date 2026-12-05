// @vitest-environment happy-dom
import { StrictMode, act } from "react";
import { createRoot } from "react-dom/client";
import type { MountHandle } from "@opendesignai/contracts";
import { validateManifest } from "@opendesignai/contracts";
import { createFakeHost } from "@opendesignai/contracts/testing";
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import manifest from "../../../open-design.json";
import { preloadAllWorkspacePages } from "../router/lazyPages";
import { StudioRouterProvider } from "../router/createAppRouter";
import { setCachedCloudDisklessMode } from "../utils/cloudRuntime";
import {
  initializeWorkspaceHistory,
  moveWorkspaceHistory,
  navigateWorkspaceHistory,
  replaceWorkspaceLocationState,
  workspaceHref,
  writeWorkspaceHistory,
} from "../utils/workspaceHistory";
import { mount } from "./App";
import { MotionApp } from "./MotionApp";
import { MotionAppShell } from "./MotionAppShell";
import { campaignsEnabled, setCampaignsEnabled } from "./campaign";

globalThis.IS_REACT_ACT_ENVIRONMENT = true;

beforeAll(() => preloadAllWorkspacePages());
beforeEach(() => {
  setCachedCloudDisklessMode(false);
  setCampaignsEnabled(true);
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

it("declares a mountable Motion product and gateway-reserved names are unavailable", () => {
  expect(validateManifest(manifest)).toEqual([]);
  for (const name of ["auth", "mcp", "motion-api"]) {
    expect(validateManifest({ ...manifest, name })).not.toEqual([]);
  }
});

describe.each(["/", "/motion"])("browser host at %s", (basePath) => {
  const path = (href: string) => (basePath === "/" ? href : basePath + href);

  it("opens a deep link, navigates in the workspace, and traverses Back and Forward", async () => {
    history.replaceState(null, "", path("/mcp-setup/claude?setup=manual"));
    const container = document.createElement("div");
    container.dataset.odProduct = "motion";
    document.body.append(container);
    const added = vi.spyOn(window, "addEventListener");
    const removed = vi.spyOn(window, "removeEventListener");
    let handle: MountHandle | undefined;
    try {
      await act(async () => {
        if (basePath === "/") {
          const root = createRoot(container);
          handle = { unmount: () => root.unmount() };
          root.render(
            <StrictMode>
              <MotionAppShell>
                <StudioRouterProvider>
                  <MotionApp />
                </StudioRouterProvider>
              </MotionAppShell>
            </StrictMode>,
          );
        } else {
          handle = mount(container, createFakeHost({ product: "motion", basePath }).context());
        }
      });
      expect(campaignsEnabled()).toBe(basePath === "/");
      expect(container.querySelector(".om-mcp-page")).not.toBeNull();
      expect(location.pathname + location.search).toBe(path("/mcp-setup/claude?setup=manual"));

      const codex = [...container.querySelectorAll<HTMLButtonElement>('[role="tab"]')].find(
        (tab) => tab.textContent?.trim() === "Codex",
      );
      expect(codex).toBeDefined();
      await act(async () => codex?.click());
      expect(location.pathname + location.search).toBe(path("/mcp-setup?host=codex"));
      expect(container.querySelector('[role="tab"][aria-selected="true"]')?.textContent).toContain(
        "Codex",
      );

      await act(async () => {
        history.back();
      });
      expect(location.pathname + location.search).toBe(path("/mcp-setup/claude?setup=manual"));
      expect(container.querySelector(".om-mcp-page")).not.toBeNull();
      await act(async () => {
        history.forward();
      });
      expect(location.pathname + location.search).toBe(path("/mcp-setup?host=codex"));
      expect(container.querySelector('[role="tab"][aria-selected="true"]')?.textContent).toContain(
        "Codex",
      );

      if (basePath !== "/") {
        const fullPage = vi.spyOn(location, "assign").mockImplementation(() => {});
        for (const gatewayPath of ["/auth/upgrade-handoff", "/mcp/guide"]) {
          expect(workspaceHref(gatewayPath)).toBe(gatewayPath);
          await navigateWorkspaceHistory(gatewayPath);
          expect(fullPage).toHaveBeenLastCalledWith(new URL(gatewayPath, location.origin));
          expect(location.pathname + location.search).toBe(path("/mcp-setup?host=codex"));
        }
      }
    } finally {
      await act(async () => handle?.unmount());
      container.remove();
    }
    expect(container.childNodes).toHaveLength(0);
    const listeners = added.mock.calls.filter(([type]) => type === "popstate");
    expect(listeners.length).toBeGreaterThan(0);
    for (const [type, listener] of listeners) {
      expect(
        removed.mock.calls.some(([event, callback]) => event === type && callback === listener),
      ).toBe(true);
    }
  });
});

it.each([
  ["/motion", "/motion", "Motion Studio"],
  ["/motion/?page=motion", "/motion", "Motion Studio"],
  ["/motion/?page=mcp&host=claude", "/motion/mcp-setup?host=claude", "Claude Code"],
])("opens %s at %s", async (initialPath, canonicalPath, heading) => {
  history.replaceState(null, "", initialPath);
  const container = document.createElement("div");
  document.body.append(container);
  let handle: MountHandle | undefined;
  try {
    await act(async () => {
      handle = mount(
        container,
        createFakeHost({ product: "motion", basePath: "/motion" }).context(),
      );
    });
    expect(location.pathname + location.search).toBe(canonicalPath);
    expect(container.querySelector("h1")?.textContent).toContain(heading);
  } finally {
    await act(async () => handle?.unmount());
    container.remove();
  }
});

it.each([
  ["/motion/?page=motion&template=demo", "/motion?template=demo"],
  ["/motion/?page=motion&embed=1", "/motion?embed=1"],
  ["/motion/?page=motion#project/p1", "/motion#project/p1"],
  ["/motion/#project/project?t=4", "/motion/editor/project#project/project?t=4"],
])("preserves the query or hash when redirecting %s to %s", async (initialPath, canonicalPath) => {
  history.replaceState(null, "", initialPath);
  const container = document.createElement("div");
  document.body.append(container);
  let handle: MountHandle | undefined;
  try {
    await act(async () => {
      handle = mount(
        container,
        createFakeHost({ product: "motion", basePath: "/motion" }).context(),
      );
    });
    expect(location.pathname + location.search + location.hash).toBe(canonicalPath);
  } finally {
    await act(async () => handle?.unmount());
    container.remove();
  }
});

it.each(["/", "/motion"])("leaves host history alone after unmount at %s", async (basePath) => {
  history.replaceState(null, "", basePath === "/" ? "/explore" : "/motion/explore");
  const container = document.createElement("div");
  document.body.append(container);
  let handle: MountHandle | undefined;
  try {
    await act(async () => {
      handle = mount(container, createFakeHost({ product: "motion", basePath }).context());
    });
  } finally {
    await act(async () => handle?.unmount());
    container.remove();
  }

  history.replaceState({ idx: 3, usr: { host: true } }, "", "/host-page");
  const push = vi.spyOn(history, "pushState");
  const replace = vi.spyOn(history, "replaceState");
  const go = vi.spyOn(history, "go");
  const assign = vi.spyOn(location, "assign").mockImplementation(() => {});
  writeWorkspaceHistory("/skills");
  await replaceWorkspaceLocationState({ stale: true });
  moveWorkspaceHistory(-1);
  initializeWorkspaceHistory();
  await navigateWorkspaceHistory("/auth/login");

  expect.soft(push).not.toHaveBeenCalled();
  expect.soft(replace).not.toHaveBeenCalled();
  expect.soft(go).not.toHaveBeenCalled();
  expect.soft(assign).not.toHaveBeenCalled();
  expect(location.pathname).toBe("/host-page");
  expect(history.state).toEqual({ idx: 3, usr: { host: true } });
});

it("opens the explicit project from a mounted editor deep link", async () => {
  const projectId = "11111111-1111-4111-8111-111111111111";
  history.replaceState(null, "", `/motion/editor/${projectId}`);
  setCachedCloudDisklessMode(true);
  const fetcher = vi.fn(async (_url: string) =>
    Response.json({ error: "Sign in required", errorCode: "auth_required" }, { status: 401 }),
  );
  vi.stubGlobal("fetch", fetcher);
  const container = document.createElement("div");
  document.body.append(container);
  let handle: MountHandle | undefined;
  try {
    await act(async () => {
      handle = mount(
        container,
        createFakeHost({ product: "motion", basePath: "/motion" }).context(),
      );
    });
    expect(container.querySelector('[data-testid="project-auth-required"]')).not.toBeNull();
    expect(
      fetcher.mock.calls.some(([url]) => url.endsWith(`/preview/open?projectId=${projectId}`)),
    ).toBe(true);
    expect(location.pathname).toBe(`/motion/editor/${projectId}`);
  } finally {
    await act(async () => handle?.unmount());
    container.remove();
  }
});

it.each([
  "/MOTION/explore",
  "/motion/Mcp-setup",
  "/motion/design/Projects/demo",
  "/motion/models/Hub/demo",
  "/motion/models/Hub/demo/extra",
  "/motion/studios/game",
  "/motion/studios/game/text-to-video",
  "/motion/settings/general",
])("renders the Motion 404 at %s", async (pathname) => {
  history.replaceState(null, "", pathname);
  const container = document.createElement("div");
  document.body.append(container);
  let handle: MountHandle | undefined;
  try {
    await act(async () => {
      handle = mount(
        container,
        createFakeHost({ product: "motion", basePath: "/motion" }).context(),
      );
    });
    expect(container.querySelector("h1")?.textContent).toBe("Page not found");
  } finally {
    await act(async () => handle?.unmount());
    container.remove();
  }
});
