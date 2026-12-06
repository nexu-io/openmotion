// @vitest-environment happy-dom
import type { MountHandle } from "@opendesignai/contracts";
import { createFakeHost } from "@opendesignai/contracts/testing";
import { act } from "react";
import { afterEach, beforeAll, beforeEach, expect, it, vi } from "vitest";
import { preloadAllWorkspacePages } from "./router/lazyPages";
import { setCachedCloudDisklessMode } from "./runtime/cloudRuntime";
import {
  navigateWorkspaceHistory,
  replaceWorkspaceLocationState,
  workspacePagePathname,
} from "./runtime/workspaceHistory";
import { mount } from "./App";
import { currentWorkspacePageHref } from "./navigation/workspacePageRouting";

globalThis.IS_REACT_ACT_ENVIRONMENT = true;

let container: HTMLDivElement;
let handle: MountHandle | undefined;
const href = () => location.pathname + location.search + location.hash;
const heading = () =>
  container.querySelector('main[aria-label="Motion templates"] h1')?.textContent;

beforeAll(() => preloadAllWorkspacePages());
beforeEach(() => {
  container = document.createElement("div");
  container.dataset.odProduct = "motion";
  document.body.append(container);
  setCachedCloudDisklessMode(false);
  vi.stubGlobal(
    "fetch",
    vi.fn(async (input: RequestInfo | URL) => {
      if (new URL(String(input), location.origin).pathname.endsWith("/template-catalog")) {
        return Response.json({
          items: [
            {
              id: "product-promo",
              title: "Product Promo",
              description: "A slow product reveal.",
              kind: "builtin",
              tags: [],
            },
          ],
          next: null,
          catalogVersion: "test",
        });
      }
      return Response.json({ error: "Sign in required" }, { status: 401 });
    }),
  );
});
async function open(url?: string, basePath = "/motion", state: unknown = null) {
  if (url !== undefined) history.replaceState(state, "", url);
  await act(async () => {
    handle = mount(container, createFakeHost({ product: "motion", basePath }).context());
  });
}
async function unmount() {
  await act(async () => handle?.unmount());
  handle = undefined;
}
afterEach(async () => {
  await unmount();
  container.remove();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  history.replaceState(null, "", "/");
});

it.each([
  ["/motion/?page=motion&embed=1&q=%E7%94%BB#notes", "/motion?embed=1&q=%E7%94%BB#notes"],
  ["/motion/?page=motion&embed=1#project/p7", "/motion?embed=1#project/p7"],
  ["/motion/?project=p7#project/p7?t=3", "/motion/editor/p7#project/p7?t=3"],
  ["/motion#project/p7", "/motion/editor/p7#project/p7"],
])("opens the bookmark %s at %s", async (url, expected) => {
  await open(url);
  expect(href()).toBe(expected);
});

it.each(["?templates=1&embed=1", "?hostChrome=1"])(
  "retains the root entry for %s",
  async (query) => {
    await open("/motion/" + query);
    expect(href()).toBe("/motion/" + query);
    expect(workspacePagePathname()).toBe("/");
  },
);

it("renders the missing page for an unknown bookmark", async () => {
  await open("/motion/?page=unknown");
  expect(href()).toBe("/motion/404");
  expect(container.querySelector("h1")?.textContent).toBe("Page not found");
});

it.each(["?hostChrome=1", "?templates=1&embed=1"])(
  "keeps the root page for %s after a state-only replace",
  async (query) => {
    const url = "/motion" + query;
    await open(url);
    expect(workspacePagePathname()).toBe("/");
    await act(() => replaceWorkspaceLocationState({ pane: "right" }));
    expect(history.state.usr.pane).toBe("right");
    expect(href()).toBe(url);
    expect(workspacePagePathname()).toBe("/");
  },
);

it("restores the host chrome root on Back after remounting Explore", async () => {
  await open("/motion?hostChrome=1");
  expect(container.querySelector("h1")?.textContent).toBe("Could not open project");
  await act(() => navigateWorkspaceHistory("/explore"));
  expect(href()).toBe("/motion/explore");
  await unmount();
  await open();
  await act(async () => history.back());
  expect(href()).toBe("/motion?hostChrome=1");
  expect(workspacePagePathname()).toBe("/");
  expect(container.querySelector("h1")?.textContent).toBe("Could not open project");
});

it("restores a landing saved by an earlier version", async () => {
  await open("/motion#project/p7", "/motion", { usr: { motionLandingHref: "#project/p7" } });
  expect(href()).toBe("/motion#project/p7");
  expect(heading()).toBe("Motion Studio");
});

it("returns to an in-app landing with a project hash using Forward", async () => {
  await open("/motion/explore");
  await act(() => navigateWorkspaceHistory("/motion#project/p7"));
  expect(href()).toBe("/motion#project/p7");
  expect(heading()).toBe("Motion Studio");
  await act(async () => history.back());
  expect(href()).toBe("/motion/explore");
  await act(async () => history.forward());
  expect(href()).toBe("/motion#project/p7");
  expect(heading()).toBe("Motion Studio");
});

it("uses the new basename for an already prefixed destination after remount", async () => {
  await open("/motion/skills");
  await unmount();
  await open("/video/explore", "/video");
  await act(() => navigateWorkspaceHistory("/video/skills?q=demo#notes"));
  expect(href()).toBe("/video/skills?q=demo#notes");
});

it("opens Motion Studio from Explore", async () => {
  await open("/motion/explore");
  const button = [...container.querySelectorAll("button")].find(
    (el) =>
      el.textContent?.trim() === "Motion Studio" ||
      el.getAttribute("aria-label") === "Motion Studio",
  );
  expect(button).toBeDefined();
  await act(async () => button!.click());
  expect(href()).toBe("/motion");
  expect(heading()).toBe("Motion Studio");
});

it("keeps template detail navigation on the landing page opened from a bookmark", async () => {
  await open("/motion/?page=motion#project/p7");
  expect(href()).toBe("/motion#project/p7");
  expect(heading()).toBe("Motion Studio");
  await act(() => navigateWorkspaceHistory(currentWorkspacePageHref({ template: "demo" })));
  expect(href()).toBe("/motion?template=demo#project/p7");
  expect(heading()).toBe("Motion Studio");
});

it("restores the preview entry and its state on remount", async () => {
  await open("/motion/?page=motion#project/p7", "/motion", { idx: 2, usr: { source: "host" } });
  expect(history.state.idx).toBe(2);
  await act(() => navigateWorkspaceHistory(currentWorkspacePageHref({ template: "demo" })));
  await unmount();
  await open(href(), "/motion", history.state);
  expect(href()).toBe("/motion?template=demo#project/p7");
  expect(heading()).toBe("Motion Studio");
  expect(history.state.usr.source).toBe("host");
});

it("restores a template preview opened from Explore via a landing with a project hash", async () => {
  await open("/motion/explore");
  await act(() => navigateWorkspaceHistory("/motion#project/p7"));
  const card = container.querySelector<HTMLButtonElement>(
    'main[aria-label="Motion templates"] button[aria-label="Preview template Product Promo"]',
  );
  expect(card).not.toBeNull();
  await act(async () => card!.click());
  const preview = "/motion?template=product-promo#project/p7";
  expect(href()).toBe(preview);
  await unmount();
  await open();
  expect(href()).toBe(preview);
  expect(heading()).toBe("Motion Studio");
  expect(container.querySelector('dialog[aria-label="Template preview"] h2')?.textContent).toBe(
    "Product Promo",
  );
});

it.each([
  ["/motion", ""],
  ["/motion/?page=motion#project/p7", "#project/p7"],
])("previews a template card twice from %s", async (url, hash) => {
  await open(url);
  for (let attempt = 0; attempt < 2; attempt++) {
    expect(href()).toBe("/motion" + hash);
    expect(heading()).toBe("Motion Studio");
    const card = container.querySelector<HTMLButtonElement>(
      'main[aria-label="Motion templates"] [data-template-id="product-promo"] button[aria-label="Preview template Product Promo"]',
    );
    expect(card).not.toBeNull();
    await act(async () => card!.click());
    expect(href()).toBe("/motion?template=product-promo" + hash);
    expect(heading()).toBe("Motion Studio");
    await act(async () => history.back());
  }
  expect(href()).toBe("/motion" + hash);
});

it("ignores a queued gateway replace after the host detaches Motion", async () => {
  await open("/motion/brand-kit");
  await unmount();
  const state = { idx: 5, usr: { host: 1 } };
  history.replaceState(state, "", "/shell");
  const replace = vi.spyOn(location, "replace").mockImplementation(() => {});
  await navigateWorkspaceHistory("/mcp/help?q=1", true);
  expect(replace).not.toHaveBeenCalled();
  expect(href()).toBe("/shell");
  expect(history.state).toEqual(state);
});
