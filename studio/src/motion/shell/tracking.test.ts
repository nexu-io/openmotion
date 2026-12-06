// @vitest-environment happy-dom
import { createFakeHost } from "@opendesignai/contracts/testing";
import { afterEach, expect, it, vi } from "vitest";
import { studioEvents } from "../../../../tracking/events.ts";
import manifest from "../../../../packages/motion/open-design.json";
import { flushMotionTracking, send, trackMotion, tracker } from "./tracking";

const disconnects: (() => void)[] = [];
afterEach(() => {
  for (const disconnect of disconnects.splice(0)) disconnect();
});

function shell() {
  const host = createFakeHost({
    product: manifest.name,
    trackingProduct: manifest.od.tracking.product,
  });
  disconnects.push(tracker.connect(host.context()));
  return host;
}

const view = {
  page_name: "skills",
  view_id: "11111111-1111-4111-8111-111111111111",
  embedded: false,
  has_project: false,
} as const;

it("sends registered events to tracking@1 unchanged under the openmotion series", async () => {
  const host = shell();
  expect(await trackMotion("page_view", view)).toBe("queued");
  send("keyboard_shortcut", { action: "undo" });
  expect(await flushMotionTracking()).toBe("accepted");
  expect(host.state.tracked).toEqual([
    { event: "page_view", properties: view, product: "openmotion" },
    { event: "keyboard_shortcut", properties: { action: "undo" }, product: "openmotion" },
  ]);
});

it("keeps events that break the static registry in Motion", async () => {
  const host = shell();
  const unknownField = { ...view, page_title: "Private title" } as typeof view;
  const wrongValue = { ...view, page_name: "Skills page" } as unknown as typeof view;
  expect(await trackMotion("page_view", unknownField)).toBe("invalid");
  expect(await trackMotion("page_view", wrongValue)).toBe("invalid");
  send("keyboard_shortcut", { action: "select_all" } as never);
  await flushMotionTracking();
  expect(host.state.tracked).toEqual([]);
  expect(host.calls.filter(({ kind }) => kind === "invoke").map(({ method }) => method)).toEqual([
    "flush",
  ]);
});

it("sends nothing before a mount connects the tracker", async () => {
  expect(await trackMotion("page_view", view)).toBe("config_unavailable");
  expect(await flushMotionTracking()).toBe("disabled");
});

it("matches the shared snapshot of event names and property keys", async () => {
  const schema = Object.fromEntries(
    Object.entries(studioEvents)
      .sort(([a], [b]) => a.localeCompare(b))
      .map(([event, { fields }]) => [event, Object.keys(fields).sort()]),
  );
  await expect(`${JSON.stringify(schema, null, 2)}\n`).toMatchFileSnapshot(
    "../../../../tracking/studio-events.schema.json",
  );
});

it("does not reach the network itself", async () => {
  const fetcher = vi.spyOn(globalThis, "fetch");
  shell();
  await trackMotion("page_view", view);
  await flushMotionTracking();
  expect(fetcher).not.toHaveBeenCalled();
});
