// @vitest-environment happy-dom
import { expect, it, vi } from "vitest";

it("holds composition thumbnails when the scheduler first loads during overlapping writes", async () => {
  const { whileScriptWrites, requestPreviewReload, previewReloadBegun, setPreviewReloading } =
    await import("./previewReloading");
  const first = Promise.withResolvers<void>();
  const second = Promise.withResolvers<void>();
  const writeFirst = whileScriptWrites(() => first.promise);
  const writeSecond = whileScriptWrites(() => second.promise);
  const { thumbnailScheduler } = await import("./lib/thumbnailScheduler");
  const load = vi.fn(async () => ({ value: { kind: "image" as const, url: "poster", aspect: 1 }, weight: 1 }));
  const lease = thumbnailScheduler.acquire({
    key: "late-scheduler", projectId: "late-project", kind: "composition", priority: "visible", load,
  }, () => {});
  try {
    expect(load).not.toHaveBeenCalled();
    first.resolve();
    await writeFirst;
    requestPreviewReload();
    second.resolve();
    await writeSecond;
    expect(load).not.toHaveBeenCalled();
    setPreviewReloading(true);
    previewReloadBegun();
    setPreviewReloading(false);
    expect(load).toHaveBeenCalledOnce();
  } finally {
    first.resolve();
    second.resolve();
    await Promise.all([writeFirst, writeSecond]);
    previewReloadBegun();
    setPreviewReloading(false);
    lease.release();
  }
});
