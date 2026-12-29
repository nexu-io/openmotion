import { afterEach, expect, it, vi } from "vitest";
import { apply } from "../src/client";

afterEach(() => {
  document.head.replaceChildren();
  document.body.replaceChildren();
  vi.unstubAllGlobals();
});

function makeContext() {
  const registered: string[] = [];
  const ctx = {
    effect(fn: () => unknown) { return fn(); },
    slots: {
      inject(_name: string, callback: () => unknown) { return callback(); },
      register(descriptor: { name: string }, _component: unknown) {
        registered.push(descriptor.name);
        return () => {};
      },
    },
    sidebarRightTabs: { register() { return () => {}; } },
  };
  return { ctx, registered };
}

it("still registers the workspace when one stylesheet request fails", async () => {
  const fetcher = vi.fn(async (input: unknown) => {
    const url = String(input);
    if (url.endsWith("/openmotion-dsh/status")) return Response.json({ studioUrl: "http://127.0.0.1:4173" });
    if (url.endsWith("/openmotion-dsh/design-system/ui.css")) return new Response(":root { --probe: 1; }", { status: 200 });
    if (url.endsWith("/openmotion-dsh/design-system/studio/feedback.css")) return new Response("unavailable", { status: 503 });
    if (url.endsWith("/openmotion-dsh/style.css")) return new Response(".probe { color: inherit; }", { status: 200 });
    return new Response("not found", { status: 404 });
  });
  vi.stubGlobal("fetch", fetcher);
  const { ctx, registered } = makeContext();

  await expect(apply(ctx)).resolves.toBeUndefined();

  expect(registered).toEqual(expect.arrayContaining(["main", "sidebar.panellist", "sidebar.right.pane.tab"]));
  const styles = [...document.head.querySelectorAll("style[data-openmotion]")].map((node) => node.textContent);
  expect(styles).toContain(":root { --probe: 1; }");
  expect(styles).toContain(".probe { color: inherit; }");
});

it("still registers the workspace when every stylesheet request fails", async () => {
  vi.stubGlobal("fetch", vi.fn(async (input: unknown) => {
    const url = String(input);
    if (url.endsWith("/openmotion-dsh/status")) return Response.json({ studioUrl: "http://127.0.0.1:4173" });
    return new Response("unavailable", { status: 503 });
  }));
  const { ctx, registered } = makeContext();

  await expect(apply(ctx)).resolves.toBeUndefined();

  expect(registered).toContain("main");
});
