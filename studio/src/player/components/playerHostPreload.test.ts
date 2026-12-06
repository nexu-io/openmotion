// @vitest-environment happy-dom

import { afterEach, expect, it, vi } from "vitest";

const state = vi.hoisted(() => ({ attempts: 0 }));

vi.mock("@hyperframes/player", () => {
  state.attempts += 1;
  return {};
});

afterEach(() => {
  vi.unstubAllGlobals();
});

it.each([
  [null, 1],
  ["https://preview.example.test", 0],
])("decides the player preload from the host's descriptor (preview origin %s)", async (previewOrigin, attempts) => {
  vi.resetModules();
  state.attempts = 0;
  const descriptor = Promise.withResolvers<Response>();
  vi.stubGlobal("fetch", vi.fn(() => descriptor.promise));
  const { connectHostRuntime, pendingHostRuntime } = await import("../../motion/hostRuntime");
  const disconnect = connectHostRuntime({ mode: "web", features: { diskless: true } }, true);
  try {
    await import("./Player");
    expect(state.attempts).toBe(0);

    descriptor.resolve(Response.json({ previewOrigin }));
    await pendingHostRuntime();
    await new Promise((resolve) => setTimeout(resolve, 0));
    expect(state.attempts).toBe(attempts);
  } finally {
    disconnect();
  }
});
