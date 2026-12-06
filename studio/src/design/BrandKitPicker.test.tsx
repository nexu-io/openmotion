// @vitest-environment happy-dom
import { act } from "react";
import { expect, it, vi } from "vitest";
import {
  hostDocumentState,
  mountHostedMotion,
  settleOverlays,
} from "../utils/motionDom.testHelpers";
import { BrandKitPicker, type SelectedBrandKit } from "./BrandKitPicker";

vi.mock("../motion/brandKitClient", () => ({
  brandFile: () => "",
  brandRequest: async () => null,
  loadBrandKits: async () => [],
}));

(globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const kit: SelectedBrandKit = {
  id: "review",
  name: "Review Kit",
  category: "My Brand Kit",
  description: "",
  swatches: [],
  tags: [],
};

const button = (name: string) =>
  [...document.querySelectorAll<HTMLButtonElement>("button")].find(
    (el) => el.textContent === name,
  )!;

it("keeps Brand Kit details and their backdrop inside a mounted Motion root", async () => {
  const hosted = mountHostedMotion(<BrandKitPicker selected={kit} onSelect={() => {}} />);
  await settleOverlays();
  const trigger = button("Review Kit");
  act(() => trigger.focus());
  act(() => trigger.click());
  await settleOverlays();
  act(() => button("View details").click());
  await settleOverlays();

  const popup = document.querySelector(".om-design-dialog-popup");
  expect(popup).not.toBeNull();
  expect(hosted.el.contains(popup)).toBe(true);
  expect(hosted.el.contains(document.querySelector(".om-design-dialog-backdrop"))).toBe(true);
  expect(hostDocumentState()).toEqual(hosted.before);

  act(() => {
    document.activeElement!.dispatchEvent(
      new KeyboardEvent("keydown", { key: "Escape", bubbles: true, cancelable: true }),
    );
  });
  await settleOverlays();
  expect(document.querySelector(".om-design-dialog-popup")).toBeNull();
  expect(document.activeElement).toBe(trigger);
  expect(await hosted.unmount()).toEqual({ ...hosted.before, leftovers: 0 });
});
