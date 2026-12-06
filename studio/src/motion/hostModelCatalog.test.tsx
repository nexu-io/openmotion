// @vitest-environment happy-dom
import { act, useEffect } from "react";
import { createRoot } from "react-dom/client";
import type { ModelCatalog } from "@opendesignai/contracts";
import { createFakeHost } from "@opendesignai/contracts/testing";
import { connectShell } from "@opendesignai/shell-sdk";
import { expect, it, onTestFinished, vi } from "vitest";
import { I18nProvider } from "../legacy-shell/i18n/I18n";
import { createLegacyHost } from "../legacy-host/bridge";
import * as gatewayClient from "./gatewayClient";
import { ModelSwitcher } from "./ModelSwitcher";
import { MotionShellProvider } from "./MotionShellProvider";
import { useMediaCatalog } from "./useMediaCatalog";

const image = {
  id: "opendesign:image",
  provider: "opendesign",
  modelId: "image",
  label: "Host Image",
  kind: "image",
  enabled: true,
};
const nextImage = {
  ...image,
  id: "opendesign:next-image",
  modelId: "next-image",
  label: "Next Image",
};
const hidden = {
  ...image,
  id: "opendesign:hidden",
  modelId: "hidden",
  label: "Hidden Image",
  enabled: false,
};
const catalog: ModelCatalog = {
  status: "ready",
  gateway: "opendesign",
  models: [image, hidden],
  defaults: { image: image.id },
};

function Probe() {
  const { catalog, failed } = useMediaCatalog(true);
  return (
    <>
      <output data-failed={failed} data-default={catalog?.status.routes.image}>
        {catalog?.models.map((model) => model.label).join(", ")}
      </output>
      <ModelSwitcher capability="image" />
    </>
  );
}

it.each(["shell", "standalone"] as const)(
  "lists and selects models, then picks up catalog changes in the %s mount",
  async (mode) => {
    globalThis.IS_REACT_ACT_ENVIRONMENT = true;
    const fake = createFakeHost({ product: "motion", state: { models: { ...catalog } } });
    const legacy = mode === "standalone" ? createLegacyHost() : null;
    const context = legacy?.context ?? fake.context();
    let entries = [image];
    let defaults = { image: image.id };
    const fetcher = vi.spyOn(globalThis, "fetch").mockImplementation(async (input, init) => {
      const url = String(input);
      if (url.endsWith("models/defaults") && init?.method === "PUT") {
        defaults = JSON.parse(String(init.body));
        fake.state.models.defaults = defaults;
        return Response.json({ defaults });
      }
      if (url.includes("models/catalog")) {
        const models = mode === "standalone" ? entries : [...entries, { ...hidden, enabled: true }];
        return Response.json({
          defaults,
          mode: "opendesign",
          models: models.map(({ kind, ...entry }) => ({
            ...entry,
            modality: kind,
            source: "live",
            mode: "text-to-image",
          })),
        });
      }
      if (url.includes("models/status")) {
        return Response.json({ providers: [], routes: defaults });
      }
      throw new Error(`Unexpected request: ${url}`);
    });
    const container = document.body.appendChild(document.createElement("div"));
    const root = createRoot(container);
    onTestFinished(async () => {
      await act(async () => root.unmount());
      legacy?.dispose();
      container.remove();
      fetcher.mockRestore();
    });
    await act(async () =>
      root.render(
        <MotionShellProvider context={context}>
          <I18nProvider initialLocale="en">
            <Probe />
          </I18nProvider>
        </MotionShellProvider>,
      ),
    );
    const output = container.querySelector("output")!;
    expect(output.textContent).toBe("Host Image");
    expect(output.dataset.default).toBe(image.id);

    entries = [image, nextImage];
    await act(async () => {
      if (legacy) {
        const sdk = await connectShell(context.bridge);
        await sdk.events.publish({ topic: "motion:gateway-changed" });
      } else {
        fake.state.models.models = [image, hidden, nextImage];
        expect(fake.emit("models@1", "catalogChanged", null)).toBe(1);
      }
    });
    expect(output.textContent).toBe("Host Image, Next Image");

    await act(async () =>
      container.querySelector<HTMLButtonElement>('[aria-label="Select model"]')!.click(),
    );
    const choice = [...document.querySelectorAll("button")].find((button) =>
      button.textContent?.includes("Next Image"),
    )!;
    expect(choice.getAttribute("aria-pressed")).toBe("false");
    await act(async () => choice.click());
    expect(defaults.image).toBe(nextImage.id);
    expect(output.dataset.default).toBe(nextImage.id);
    if (!legacy) {
      expect(fake.calls).toEqual(
        expect.arrayContaining([
          expect.objectContaining({ kind: "invoke", capability: "models@1", method: "listModels" }),
          expect.objectContaining({
            kind: "invoke",
            capability: "events@1",
            method: "publish",
            params: { topic: "motion:gateway-changed" },
          }),
        ]),
      );
    }

    await act(async () => root.render(null));
    if (!legacy) expect(fake.activeSubscriptions()).toBe(0);
  },
);

it("keeps an unavailable optional catalog from falling back to the product model list", async ({
  onTestFinished,
}) => {
  globalThis.IS_REACT_ACT_ENVIRONMENT = true;
  const host = createFakeHost({ product: "motion", capabilities: ["events@1"] });
  const fetcher = vi.spyOn(globalThis, "fetch");
  const container = document.createElement("div");
  const root = createRoot(container);
  onTestFinished(async () => {
    await act(async () => root.unmount());
    fetcher.mockRestore();
  });
  await act(async () =>
    root.render(
      <MotionShellProvider context={host.context()}>
        <I18nProvider initialLocale="en">
          <Probe />
        </I18nProvider>
      </MotionShellProvider>,
    ),
  );
  expect(container.querySelector("output")?.dataset.failed).toBe("true");
  expect(fetcher).not.toHaveBeenCalled();
});

it("keeps host models from providers missing from gateway status unavailable", async ({
  onTestFinished,
}) => {
  globalThis.IS_REACT_ACT_ENVIRONMENT = true;
  const other = { ...image, id: "other:image", provider: "other" };
  const host = createFakeHost({
    product: "motion",
    state: { models: { ...catalog, models: [image, other] } },
  });
  const available = {
    id: image.provider,
    label: "OpenDesign",
    enabled: true,
    configured: true,
    available: true,
    credentialSource: "none",
    verification: "unverified",
    reason: "",
  } as const;
  const load = vi.spyOn(gatewayClient, "loadGateway").mockResolvedValue({
    status: { providers: [available], agents: [], capabilities: [], routes: catalog.defaults },
    models: [],
  });
  let result: gatewayClient.GatewayCatalog | undefined;
  function Reader() {
    const { catalog } = useMediaCatalog(true);
    useEffect(() => {
      result = catalog;
    }, [catalog]);
    return null;
  }
  const root = createRoot(document.createElement("div"));
  onTestFinished(async () => {
    await act(async () => root.unmount());
    load.mockRestore();
  });
  await act(async () =>
    root.render(
      <MotionShellProvider context={host.context()}>
        <Reader />
      </MotionShellProvider>,
    ),
  );
  expect(result?.models.map(({ id }) => id)).toEqual([image.id, other.id]);
  expect(result?.status.providers).toEqual([available]);
});

it("refreshes the mounted model catalog when the host account changes", async ({
  onTestFinished,
}) => {
  globalThis.IS_REACT_ACT_ENVIRONMENT = true;
  const host = createFakeHost({ product: "motion", state: { models: { ...catalog } } });
  const fetcher = vi
    .spyOn(globalThis, "fetch")
    .mockImplementation(async () => Response.json({ models: [], providers: [] }));
  const container = document.createElement("div");
  const root = createRoot(container);
  onTestFinished(async () => {
    await act(async () => root.unmount());
    fetcher.mockRestore();
  });
  await act(async () =>
    root.render(
      <MotionShellProvider context={host.context()}>
        <I18nProvider initialLocale="en">
          <Probe />
        </I18nProvider>
      </MotionShellProvider>,
    ),
  );
  const output = container.querySelector("output")!;
  expect(output.textContent).toBe("Host Image");

  host.state.models.models = [nextImage];
  host.state.models.defaults = { image: nextImage.id };
  await act(async () => {
    host.emit("session@1", "accountChanged", { state: "signed-in", user: { id: "next-user" } });
  });
  expect(output.textContent).toBe("Next Image");
  expect(output.dataset.default).toBe(nextImage.id);
});

it("loads fresh generation metadata when the host catalog changes during a refresh", async ({
  onTestFinished,
}) => {
  globalThis.IS_REACT_ACT_ENVIRONMENT = true;
  const host = createFakeHost({ product: "motion", state: { models: { ...catalog } } });
  const first = Promise.withResolvers<Response>();
  const metadata = (model: typeof image) => ({
    ...model,
    modality: "image",
    source: "live",
    mode: "text-to-image",
    supportsImageReference: true,
    maxInputImages: 5,
  });
  let refreshCalls = 0;
  const fetcher = vi.spyOn(globalThis, "fetch").mockImplementation(async (input) => {
    const url = String(input);
    if (url.includes("models/status")) return Response.json({ providers: [] });
    if (url.endsWith("models/catalog")) return Response.json({ models: [metadata(image)] });
    if (url.endsWith("models/catalog?refresh=true")) {
      return ++refreshCalls === 1
        ? first.promise
        : Response.json({ models: [metadata(nextImage)] });
    }
    throw new Error(`Unexpected request: ${url}`);
  });
  let models: ReturnType<typeof useMediaCatalog>["catalog"];
  function Reader() {
    const { catalog } = useMediaCatalog(true);
    useEffect(() => {
      models = catalog;
    }, [catalog]);
    return null;
  }
  const root = createRoot(document.createElement("div"));
  onTestFinished(async () => {
    await act(async () => root.unmount());
    fetcher.mockRestore();
  });
  await act(async () =>
    root.render(
      <MotionShellProvider context={host.context()}>
        <Reader />
      </MotionShellProvider>,
    ),
  );
  expect(models?.models[0].id).toBe(image.id);
  await act(async () => {
    host.emit("models@1", "catalogChanged", null);
  });
  expect(refreshCalls).toBe(1);
  host.state.models.models = [nextImage];
  await act(async () => {
    host.emit("models@1", "catalogChanged", null);
  });
  await act(async () => first.resolve(Response.json({ models: [metadata(image)] })));
  expect.soft(refreshCalls).toBe(2);
  expect(models?.models[0]).toMatchObject({
    id: nextImage.id,
    mode: "text-to-image",
    supportsImageReference: true,
    maxInputImages: 5,
  });
});
