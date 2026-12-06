// @vitest-environment happy-dom
import { act } from "react";
import type { MountHandle } from "@opendesignai/contracts";
import { createFakeHost } from "@opendesignai/contracts/testing";
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { mountLegacyStudio } from "../legacy-host/mountLegacyStudio";
import { preloadAllWorkspacePages } from "./router/lazyPages";
import { setCachedCloudDisklessMode } from "./runtime/cloudRuntime";
import { writeWorkspaceHistory } from "./runtime/workspaceHistory";
import { mount } from "./App";
import { setCampaignsEnabled } from "./campaign";
import * as transport from "../legacy-shell/tracking/tracking";

globalThis.IS_REACT_ACT_ENVIRONMENT = true;

type Host = "/" | "/motion";
type Sent = { event: string; properties: Record<string, unknown> };

const pageEvents = new Set(["page_view", "studio_load_result"]);
const project = "11111111-1111-4111-8111-111111111111";

function normalize({ event, properties }: Sent) {
  const fields: Record<string, unknown> = { ...properties };
  for (const key of ["view_id", "load_id"]) if (key in fields) fields[key] = "<id>";
  if ("duration_ms" in fields) fields.duration_ms = "<ms>";
  return { event, ...fields };
}

function studio(basePath: Host) {
  const legacy: Sent[] = [];
  vi.spyOn(transport, "trackMotion").mockImplementation(async (event, properties) => {
    legacy.push({ event, properties: properties as Record<string, unknown> });
    return "queued";
  });
  const host = createFakeHost({
    product: "motion",
    trackingProduct: "openmotion",
    basePath: "/motion",
    env: { features: { diskless: false } },
  });
  const container = document.createElement("div");
  document.body.append(container);
  let handle: MountHandle | undefined;
  const path = (href: string) => (basePath === "/" ? href : `/motion${href === "/" ? "" : href}`);
  return {
    path,
    async open() {
      await act(async () => {
        handle = basePath === "/" ? mountLegacyStudio(container) : mount(container, host.context());
      });
    },
    async close() {
      await act(async () => handle?.unmount());
      handle = undefined;
    },
    async settle() {
      for (let i = 0; i < 3; i++) await act(async () => {});
    },
    remove() {
      container.remove();
    },
    sent() {
      const events =
        basePath === "/"
          ? legacy
          : host.state.tracked.map(({ event, properties }) => ({
              event,
              properties: properties ?? {},
            }));
      return events.filter(({ event }) => pageEvents.has(event)).map(normalize);
    },
    host,
  };
}

async function run(
  basePath: Host,
  start: string,
  steps: (s: ReturnType<typeof studio>) => Promise<void>,
) {
  history.replaceState(null, "", start === "/" ? (basePath === "/" ? "/" : "/motion/") : start);
  const session = studio(basePath);
  try {
    await session.open();
    await session.settle();
    await steps(session);
    await session.settle();
  } finally {
    await session.close();
    session.remove();
  }
  return session;
}

beforeAll(() => preloadAllWorkspacePages());
beforeEach(() => {
  setCachedCloudDisklessMode(false);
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

const skillsView = {
  event: "page_view",
  page_name: "skills",
  view_id: "<id>",
  embedded: false,
  has_project: false,
};
const exploreView = expect.objectContaining({ event: "page_view", page_name: "explore" });

describe.each<Host>(["/", "/motion"])("page arrivals at %s", (basePath) => {
  const at = (href: string) => (basePath === "/" ? href : `/motion${href}`);

  it("reports one page view for a deep link", async () => {
    const session = await run(basePath, at("/skills"), async () => {});
    expect(session.sent()).toEqual([skillsView]);
  });

  it("reports one page view after a legacy link redirect", async () => {
    const session = await run(basePath, at("/?page=skills"), async () => {});
    expect(session.sent()).toEqual([skillsView]);
  });

  it("reports each arrival once across Back and Forward", async () => {
    const session = await run(basePath, at("/explore"), async (s) => {
      await act(async () => writeWorkspaceHistory("/skills"));
      await s.settle();
      expect(location.pathname).toBe(s.path("/skills"));
      await act(async () => history.back());
      await s.settle();
      expect(location.pathname).toBe(s.path("/explore"));
      await act(async () => history.forward());
      await s.settle();
      expect(location.pathname).toBe(s.path("/skills"));
    });
    expect(session.sent()).toEqual([exploreView, skillsView, exploreView, skillsView]);
  });

  it("reports only the arrivals that render during rapid navigation", async () => {
    const session = await run(basePath, at("/explore"), async (s) => {
      await act(async () => {
        writeWorkspaceHistory("/skills");
        writeWorkspaceHistory("/brand-kit");
        writeWorkspaceHistory("/skills");
      });
      await s.settle();
      expect(location.pathname).toBe(s.path("/skills"));
    });
    const views = session.sent();
    expect(views[0]).toEqual(exploreView);
    expect(views.at(-1)).toEqual(skillsView);
    for (let i = 1; i < views.length; i++) expect(views[i]).not.toEqual(views[i - 1]);
  });

  it("reports one page view per mount after unmounting and mounting again", async () => {
    history.replaceState(null, "", at("/skills"));
    const session = studio(basePath);
    try {
      await session.open();
      await session.settle();
      await session.close();
      await session.open();
      await session.settle();
    } finally {
      await session.close();
      session.remove();
    }
    expect(session.sent()).toEqual([skillsView, skillsView]);
  });

  it("reports one load failure per load of an editor deep link", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => Response.json({ error: "Workspace unavailable" }, { status: 500 })),
    );
    history.replaceState(null, "", at(`/editor/${project}`));
    const session = studio(basePath);
    try {
      await session.open();
      await session.settle();
      await act(async () => writeWorkspaceHistory("/skills"));
      await session.settle();
      await act(async () => history.back());
      await session.settle();
      await session.close();
      await session.open();
      await session.settle();
    } finally {
      await session.close();
      session.remove();
    }
    const failure = {
      event: "studio_load_result",
      load_id: "<id>",
      outcome: "failure",
      embedded: false,
      duration_ms: "<ms>",
    };
    expect(session.sent()).toEqual([failure, skillsView, failure]);
  });
});

it("records the same page events in a shell as the standalone SPA sends", async () => {
  const steps = async (s: ReturnType<typeof studio>) => {
    await act(async () => writeWorkspaceHistory("/skills"));
    await s.settle();
    await act(async () => writeWorkspaceHistory("/brand-kit"));
    await s.settle();
    await act(async () => history.back());
    await s.settle();
  };
  const standalone = (await run("/", "/explore", steps)).sent();
  const hosted = await run("/motion", "/motion/explore", steps);
  expect(standalone.map(({ event, page_name }) => [event, page_name])).toEqual([
    ["page_view", "explore"],
    ["page_view", "skills"],
    ["page_view", "brand_kit"],
    ["page_view", "skills"],
  ]);
  expect(hosted.sent()).toEqual(standalone);
  expect(new Set(hosted.host.state.tracked.map(({ product }) => product))).toEqual(
    new Set(["openmotion"]),
  );
});
