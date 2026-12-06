// @vitest-environment happy-dom
import { expect, it, vi } from "vitest";
import { createLegacyHost } from "./bridge";
import { mountLegacyStudio } from "./mountLegacyStudio";

const disposed = vi.hoisted(() => vi.fn());

vi.mock("./bridge", async (importOriginal) => {
  const actual = await importOriginal<typeof import("./bridge")>();
  return {
    createLegacyHost: vi.fn(() => {
      const host = actual.createLegacyHost();
      return {
        ...host,
        dispose() {
          disposed();
          host.dispose();
        },
      };
    }),
  };
});

it("disposes the standalone host once when Motion fails before its first render", async () => {
  const container = document.createElement("div");
  document.body.append(container);
  const failure = new Error("Diagnostics failed to start");
  const handle = mountLegacyStudio(container, undefined, () => {
    throw failure;
  });

  await expect(handle.ready).rejects.toBe(failure);
  expect(createLegacyHost).toHaveBeenCalledTimes(1);
  expect(disposed).toHaveBeenCalledTimes(1);
  expect(container.childElementCount).toBe(0);
  await handle.unmount();
  expect(disposed).toHaveBeenCalledTimes(1);
  container.remove();
});
