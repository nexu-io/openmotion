// @vitest-environment happy-dom
import { Button } from "open-design-ui/button";
import { connectShell } from "@opendesignai/shell-sdk";
import { hostErr, type MountHandle } from "@opendesignai/contracts";
import { createFakeHost } from "@opendesignai/contracts/testing";
import { act } from "react";
import { afterEach, expect, it, vi } from "vitest";
import { RecoveryScreen } from "../components/RecoveryScreen";
import { FreePlanGenerationGate } from "./billing/FreePlanGenerationGate";
import { InsufficientBalanceFailureGate } from "./billing/InsufficientBalanceFailureGate";
import { AssetsGuestEmptyState } from "./billing/AssetsGuestEmptyState";
import { CloudEmptyModelsNotice } from "./billing/ProviderSetupNotice";
import { SettingsDialog } from "./billing/settingsPrimitives";
import { useBillingSummary, useResolutionCap } from "./billingSdk";
import { mount } from "./App";
import { MediaGatewayProvider, useMediaGateway } from "./MediaGatewayContext";
import { mountLegacyStudio } from "../legacy-host/mountLegacyStudio";
import { createLegacyHost } from "../legacy-host/bridge";
import { consumeExternalCheckoutPending, subscribeEntitlementModal } from "./entitlementModalBus";
import { resetAccountSummaryCacheForTest } from "./AccountSettings";

vi.mock("./MotionApp", () => ({ MotionApp: BillingSurface }));
vi.mock("./ModelSettings", () => ({
  ModelSettings: ({ onClose }: { onClose: () => void }) => (
    <Button onClick={onClose}>Close model settings</Button>
  ),
}));
vi.mock("./pageTracking", () => ({
  reportSettingsClick: vi.fn(),
  reportDiagnosticExport: vi.fn(),
}));
vi.mock("./tracking", () => ({ trackMotion: vi.fn() }));

function ModelsEntry() {
  const gateway = useMediaGateway();
  return <Button onClick={() => gateway?.openSettings()}>Model settings</Button>;
}

function BillingSurface() {
  const summary = useBillingSummary();
  const cap = useResolutionCap(true, "seedream", summary);
  return (
    <>
      <output>
        {summary?.plan ?? "unknown"}/{cap ?? "unavailable"}
      </output>
      <SettingsDialog title="Settings" onClose={() => {}}>
        <FreePlanGenerationGate />
        <InsufficientBalanceFailureGate />
        <AssetsGuestEmptyState />
        <CloudEmptyModelsNotice onOpenSubscription={() => {}} />
      </SettingsDialog>
      <MediaGatewayProvider>
        <ModelsEntry />
      </MediaGatewayProvider>
      <RecoveryScreen title="Recovery" message="Could not load project">
        <button type="button">Retry</button>
      </RecoveryScreen>
    </>
  );
}

globalThis.IS_REACT_ACT_ENVIRONMENT = true;
let handle: MountHandle | undefined;
afterEach(async () => {
  await act(async () => handle?.unmount());
  handle = undefined;
  document.body.replaceChildren();
  history.replaceState(null, "", "/");
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

it("routes mounted billing actions and saves browser diagnostics inside the mount", async () => {
  const host = createFakeHost({
    product: "motion",
    handlers: {
      "billing@1": { getResolutionCap: () => hostErr("UNSUPPORTED", "Cap unavailable") },
    },
  });
  const fetchArchive = vi.fn(
    async () =>
      new Response("zip", {
        headers: { "Content-Disposition": 'attachment; filename="diagnostics.zip"' },
      }),
  );
  vi.stubGlobal("fetch", fetchArchive);
  const downloads: { file: string; insideMount: boolean }[] = [];
  const container = document.body.appendChild(document.createElement("div"));
  vi.spyOn(HTMLAnchorElement.prototype, "click").mockImplementation(function (
    this: HTMLAnchorElement,
  ) {
    downloads.push({ file: this.download, insideMount: container.contains(this) });
  });
  history.replaceState(null, "", "/motion");
  await act(async () => {
    handle = mount(container, host.context());
  });
  const portal = container.querySelector("[data-motion-portals]");
  expect(portal?.querySelector('[role="dialog"]')).not.toBeNull();
  const click = async (scope: ParentNode, label: string) => {
    const button = [...scope.querySelectorAll("button")].find((node) => node.textContent === label);
    expect(button, label).toBeDefined();
    await act(async () => button?.click());
  };

  await click(portal!, "Upgrade to Plus");
  await click(portal!, "Add credits");
  await click(portal!, "Sign in with OpenDesign");
  const provider = portal?.querySelector('[data-empty-models="true"]');
  await click(provider!, "Upgrade to Plus");
  expect(
    host.state.billingFlows.map(({ method, params }) => [method, params.mode, params.hookId]),
  ).toEqual([
    ["openUpgrade", "upgrade", "studio_free_gate"],
    ["openUpgrade", "upgrade", "failure_card_topup"],
    ["openUpgrade", "guest", "assets_empty"],
    ["openCheckout", undefined, "studio_free_gate"],
  ]);
  for (const { params } of host.state.billingFlows) {
    expect(params.entryId).toEqual(expect.any(String));
    expect(params.attribution).toEqual(expect.objectContaining({ placement: expect.any(String) }));
  }

  expect(container.querySelector("output")?.textContent).toBe("free/unavailable");
  await act(async () =>
    host.emit("billing@1", "summaryChanged", { available: true, plan: "plus" }),
  );
  expect(container.querySelector("output")?.textContent).toBe("plus/unavailable");
  await click(container, "Model settings");
  expect(host.calls).toEqual(
    expect.arrayContaining([
      expect.objectContaining({
        capability: "chrome@1",
        method: "openSettings",
        params: { section: "models" },
      }),
    ]),
  );
  await click(container, "Export diagnostic ZIP");
  expect(fetchArchive).toHaveBeenCalledWith(
    expect.stringMatching(/\/motion-api\/diagnostics$/),
    expect.objectContaining({ method: "POST" }),
  );
  expect(downloads).toEqual([{ file: "diagnostics.zip", insideMount: true }]);
  await act(async () => handle?.unmount());
  handle = undefined;
  expect(host.activeSubscriptions()).toBe(0);
});

it("maps the standalone bridge to the existing plan rules, modal and return refresh", async () => {
  const standalone = createLegacyHost();
  const onUpgrade = vi.fn();
  const unsubscribe = subscribeEntitlementModal(onUpgrade);
  const open = vi.spyOn(window, "open").mockReturnValue(null);
  const listeners = vi.spyOn(window, "addEventListener");
  const account = vi.fn(async () =>
    Response.json({
      state: "signed-in",
      plan: "Plus",
      consoleUrl: "https://open-design.ai/cloud",
      quota: { kind: "5h", remainingPercent: 75, resetsAt: null },
    }),
  );
  vi.stubGlobal("fetch", account);
  try {
    const sdk = await connectShell(standalone.context.bridge);
    expect(await sdk.billing.getSummary({ refresh: true })).toMatchObject({
      ok: true,
      data: { available: true, plan: "plus", quota: { window: "5h", remainingPercent: 75 } },
    });
    expect(await sdk.billing.getResolutionCap({ modelId: "gpt-image-2" })).toMatchObject({
      ok: true,
      data: { cap: "2K" },
    });
    const upgrade = { mode: "upgrade", hookId: "studio_free_gate", entryId: "entry-1" } as const;
    expect(await sdk.billing.openUpgrade(upgrade)).toMatchObject({
      ok: true,
      data: { opened: true },
    });
    expect(onUpgrade).toHaveBeenCalledExactlyOnceWith(upgrade);
    expect(await sdk.billing.openCheckout({ url: "https://example.invalid/pay" })).toMatchObject({
      ok: false,
      error: { code: "POLICY_DENIED" },
    });
    expect(open).not.toHaveBeenCalled();
    expect(
      await sdk.billing.openCheckout({ hookId: upgrade.hookId, entryId: upgrade.entryId }),
    ).toMatchObject({
      ok: true,
      data: { opened: true },
    });
    expect(open).toHaveBeenCalledWith(
      expect.stringContaining("/cloud/dashboard?"),
      "_blank",
      expect.any(String),
    );
    const onSummary = vi.fn();
    const off = sdk.billing.on("summaryChanged", onSummary);
    try {
      const handler = listeners.mock.calls.find(([event]) => event === "focus")?.[1];
      expect(handler).toBeTypeOf("function");
      if (typeof handler === "function") handler.call(window, new Event("focus"));
      await vi.waitFor(() =>
        expect(onSummary).toHaveBeenCalledWith(expect.objectContaining({ plan: "plus" })),
      );
      expect(account).toHaveBeenCalledTimes(2);
    } finally {
      off();
    }
  } finally {
    unsubscribe();
    standalone.dispose();
    resetAccountSummaryCacheForTest();
  }
});

it("preserves standalone model settings and native checkout tracking", async () => {
  vi.stubGlobal(
    "fetch",
    vi.fn(async () => new Response(null, { status: 404 })),
  );
  const container = document.body.appendChild(document.createElement("div"));
  await act(async () => {
    handle = mountLegacyStudio(container);
  });
  const buttons = () => [...container.querySelectorAll("button")];
  const open = buttons().find((button) => button.textContent === "Model settings");
  expect(open).toBeDefined();
  await act(async () => open?.click());
  const close = buttons().find((button) => button.textContent === "Close model settings");
  expect(close).toBeDefined();
  await act(async () => close?.click());
  expect(buttons().some((button) => button.textContent === "Close model settings")).toBe(false);

  const link = document.querySelector<HTMLAnchorElement>('[data-empty-models="true"] a');
  expect(link).not.toBeNull();
  link?.addEventListener("click", (event) => event.preventDefault(), { once: true });
  const entryId = new URL(link!.href).searchParams.get("od_entry_id");
  await act(async () => {
    link!.dispatchEvent(
      new MouseEvent("click", { bubbles: true, cancelable: true, ctrlKey: true }),
    );
  });
  expect(consumeExternalCheckoutPending()).toMatchObject({ hookId: "studio_free_gate", entryId });
});
