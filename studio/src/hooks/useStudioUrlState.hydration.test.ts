// @vitest-environment happy-dom
import { act, createElement, useRef } from "react";
import { createRoot } from "react-dom/client";
import { describe, expect, it, vi } from "vitest";
import { connectWorkspaceRouter, createAppRouter } from "../motion/router/createAppRouter";
import { resolveUrlSelections, useStudioUrlState } from "./useStudioUrlState";

globalThis.IS_REACT_ACT_ENVIRONMENT = true;

it.each([
  ["p1", "#project/p1?v=1&comp=index.html&tab=layers&rc=0"],
  ["p2", "#project/p1"],
])("only writes the mounted editor hash for the active project at /editor/%s", async (id, hash) => {
  function Probe() {
    useStudioUrlState({
      projectId: "p1",
      activeCompPath: "index.html",
      duration: 10,
      isPlaying: true,
      compositionLoading: false,
      refreshKey: 0,
      previewIframeRef: useRef(null),
      rightPanelTab: "layers",
      rightCollapsed: false,
      activeCompPathHydrated: true,
      domEditSelection: null,
      domEditGroupSelections: [],
      applyMarqueeSelection: vi.fn(),
      buildDomSelectionFromTarget: async () => null,
      applyDomSelection: vi.fn(),
      setRightPanelTab: vi.fn(),
      initialState: {
        activeCompPath: null,
        currentTime: null,
        rightPanelTab: null,
        rightCollapsed: null,
        timelineVisible: null,
        selection: null,
      },
    });
    return null;
  }

  history.replaceState(null, "", `/motion/editor/${id}#project/p1`);
  const router = createAppRouter(null, { basename: "/motion", product: true });
  const disconnect = connectWorkspaceRouter(router);
  const root = createRoot(document.createElement("div"));
  try {
    await act(async () => root.render(createElement(Probe)));
    expect(location.pathname + location.hash).toBe(`/motion/editor/${id}${hash}`);
  } finally {
    await act(async () => root.unmount());
    disconnect();
    history.replaceState(null, "", "/");
  }
});

describe("restoring a selection from the URL", () => {
  it("probes the source for the primary only, never for the group", async () => {
    // Each probe is its own request and they are awaited one after another,
    // while the URL carries the whole selection — so a marquee over a captured
    // page turned every later reload into hundreds of serial round trips before
    // the canvas answered anything.
    const doc = document.implementation.createHTMLDocument();
    const ids = ["a", "b", "c", "d"];
    for (const id of ids) {
      const el = doc.createElement("div");
      el.id = id;
      doc.body.append(el);
    }
    const probed: (boolean | undefined)[] = [];
    const buildDomSelection = vi.fn(
      async (element: HTMLElement, options?: { skipSourceProbe?: boolean }) => {
        probed.push(options?.skipSourceProbe);
        return { element, id: element.id } as never;
      },
    );

    await resolveUrlSelections({
      doc,
      primaryElement: doc.getElementById("a") as HTMLElement,
      selection: { sourceFile: "index.html" } as never,
      group: ids.slice(1).map((id) => ({ id, sourceFile: "index.html" })) as never,
      activeCompPath: "index.html",
      isCurrent: () => true,
      buildDomSelection,
    });

    expect(probed[0]).toBeUndefined();
    expect(probed.slice(1)).toEqual([true, true, true]);
  });
});
