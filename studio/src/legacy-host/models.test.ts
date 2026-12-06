// @vitest-environment happy-dom
import { connectShell } from "@opendesignai/shell-sdk";
import { expect, it, vi } from "vitest";
import { invalidateGatewayCache } from "../motion/gatewayClient";
import { createLegacyHost } from "./bridge";

it("lists gateway models and defaults through the SDK, with optional modality filtering", async ({
  onTestFinished,
}) => {
  const models = [
    {
      id: "image-1",
      provider: "opendesign",
      modelId: "image",
      label: "Image model",
      modality: "image",
    },
    {
      id: "video-1",
      provider: "opendesign",
      modelId: "video",
      label: "Video model",
      modality: "video",
    },
  ];
  const defaults = { image: "image-1", video: "video-1" };
  const fetcher = vi.spyOn(globalThis, "fetch").mockImplementation(async (input) => {
    const url = new URL(String(input), location.origin);
    if (/^\/motion-api\/models\/status$/.test(url.pathname))
      return Response.json({ providers: [], routes: {} });
    if (/^\/motion-api\/models\/catalog$/.test(url.pathname))
      return Response.json({ mode: "mock", models, defaults });
    throw new Error(`Unexpected request ${url.pathname}`);
  });
  const { context, dispose } = createLegacyHost();
  onTestFinished(() => {
    dispose();
    fetcher.mockRestore();
    invalidateGatewayCache();
  });

  const sdk = await connectShell(context.bridge);
  expect(sdk.models).toBeDefined();
  const entries = models.map(({ modality, ...model }) => ({
    ...model,
    kind: modality,
    enabled: true,
  }));
  const catalog = { gateway: "mock", defaults };
  expect(await sdk.models!.listModels()).toEqual({
    ok: true,
    data: { ...catalog, status: "ready", models: entries },
  });
  expect(await sdk.models!.listModels({ kind: "image", refresh: true })).toEqual({
    ok: true,
    data: { ...catalog, status: "ready", models: [entries[0]] },
  });
  expect(fetcher).toHaveBeenCalledWith(
    expect.stringMatching(/^\/motion-api\/models\/catalog\?refresh=true$/),
    expect.anything(),
  );
  expect(await sdk.models!.listModels({ kind: "audio" })).toEqual({
    ok: true,
    data: { ...catalog, status: "empty", models: [] },
  });
});
