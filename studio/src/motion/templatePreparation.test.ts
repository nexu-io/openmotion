import { expect, it, vi } from "vitest";
import type { GalleryTemplate } from "../../../shared/catalog";
import { prepareTemplateAfterSaves, TemplatePreparationBlockedError } from "./templatePreparation";

vi.mock("./templateHandoff", () => {
  throw new Error("chunk unavailable");
});

const template = { id: "fixture" } as GalleryTemplate;

it("reports a blocked save without attempting project preparation", async () => {
  const flush = vi.fn(async () => {
    throw new Error("Unsaved edits");
  });
  await expect(
    prepareTemplateAfterSaves(template, undefined, "request", flush, "Working"),
  ).rejects.toMatchObject({ message: "Unsaved edits" });
  expect(flush).toHaveBeenCalledOnce();
});

it("classifies a failed preparation import as blocked rather than an unknown project result", async () => {
  const flush = vi.fn(async () => {});
  await expect(
    prepareTemplateAfterSaves(template, undefined, "request", flush, "Working"),
  ).rejects.toBeInstanceOf(TemplatePreparationBlockedError);
  expect(flush).toHaveBeenCalledOnce();
});
