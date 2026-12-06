// @vitest-environment happy-dom
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { I18nProvider } from "../legacy-shell/i18n/I18n";
import { consumeExternalCheckoutPending } from "./runtime/entitlementModalBus";
import { setCampaignsEnabled } from "./campaign";
import { campaignPricingUrl } from "./campaignAttribution";
import { PricingEntry } from "../legacy-shell/billing/PricingEntry";
import { trackMotion } from "../legacy-shell/tracking/tracking";

vi.mock("../legacy-shell/tracking/tracking", () => ({ trackMotion: vi.fn(async () => "queued") }));
const accountSummaryHook = vi.hoisted(() => ({
  account: null as Record<string, unknown> | null,
  error: false,
}));
vi.mock("../legacy-shell/settings/AccountSettings", () => ({
  useAccountSummary: () => ({
    account: accountSummaryHook.account,
    error: accountSummaryHook.error,
  }),
}));
globalThis.IS_REACT_ACT_ENVIRONMENT = true;

const tracked = () =>
  vi.mocked(trackMotion).mock.calls.map(([event, properties]) => ({
    event,
    properties: properties as Record<string, unknown>,
  }));
let root: Root;
let container: HTMLDivElement;
beforeEach(() => {
  setCampaignsEnabled(true);
  // Inside the campaign window unless a test moves the clock.
  accountSummaryHook.account = null;
  accountSummaryHook.error = false;
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(Date.parse("2026-11-25T12:00:00+08:00"));
  vi.mocked(trackMotion).mockClear();
  consumeExternalCheckoutPending();
  container = document.createElement("div");
  document.body.append(container);
  root = createRoot(container);
});
afterEach(() => {
  act(() => root.unmount());
  container.remove();
  vi.useRealTimers();
});

const render = (node: React.ReactNode) =>
  act(() => root.render(<I18nProvider initialLocale="zh-CN">{node}</I18nProvider>));
const params = (href: string) => new URL(href).searchParams;

it("builds a Pricing link that carries the OpenMotion entry the website keeps through checkout", () => {
  const url = new URL(
    campaignPricingUrl(
      "zh-CN",
      "openmotion_bf_banner",
      "7d1c6f4e-6a1f-4c55-9a43-0c7a4a0a8f11",
      new Date("2026-11-22T00:00:00Z"),
    ),
  );
  expect(url.origin + url.pathname).toBe("https://open-design.ai/zh/pricing/");
  expect(Object.fromEntries(url.searchParams)).toEqual({
    od_origin: "openmotion",
    od_entry_source: "openmotion_manage_subscription",
    od_entry_id: "7d1c6f4e-6a1f-4c55-9a43-0c7a4a0a8f11",
    od_entry_at: "2026-11-22T00:00:00.000Z",
    utm_source: "openmotion",
    utm_medium: "banner",
    utm_campaign: "black_friday_2026",
  });
  expect(new URL(campaignPricingUrl("en", "openmotion_header_pricing", "x")).pathname).toBe(
    "/pricing/",
  );
  expect(params(campaignPricingUrl("en", "openmotion_header_pricing", "x")).get("utm_medium")).toBe(
    "header",
  );
  expect(params(campaignPricingUrl("en", "openmotion_onetap", "x")).get("utm_medium")).toBe(
    "onetap",
  );
  expect(params(campaignPricingUrl("en", "openmotion_bf_hero", "x")).get("utm_medium")).toBe(
    "hero",
  );
  expect(params(campaignPricingUrl("en", "openmotion_bf_hero", "x")).get("od_entry_source")).toBe(
    "openmotion_manage_subscription",
  );
  expect(params(campaignPricingUrl("en", "openmotion_bf_hub", "x")).get("utm_medium")).toBe(
    "model_hub",
  );
  expect(params(campaignPricingUrl("en", "openmotion_bf_hub", "x")).get("od_entry_source")).toBe(
    "openmotion_manage_subscription",
  );
});

it("reports the header Pricing click with the entry id on its link", async () => {
  render(<PricingEntry trackingPage="studio" />);
  const link = container.querySelector<HTMLAnchorElement>("a")!;
  link.addEventListener("click", (event) => event.preventDefault());
  expect(link.getAttribute("target")).toBeNull();
  const entry = params(link.href).get("od_entry_id");
  expect(params(link.href).get("od_entry_source")).toBe("openmotion_manage_subscription");
  await act(async () => {
    link.click();
    await new Promise((resolve) => setTimeout(resolve, 0));
  });
  expect(tracked()).toEqual([
    {
      event: "ui_click",
      properties: expect.objectContaining({
        page_name: "studio",
        area: "header",
        element: "open_pricing",
        campaign_id: "black_friday_2026",
        entry_id: entry,
      }),
    },
  ]);
});

it("always routes browser cloud OIDC Pricing clicks through /auth/upgrade-handoff (even when cached probe was signed-out) and keeps direct Pricing only in dev/desktop mode", async () => {
  // 1. Account probe still in-flight (account === null) -> MUST route through same-origin /auth/upgrade-handoff
  accountSummaryHook.account = null;
  accountSummaryHook.error = false;
  render(<PricingEntry trackingPage="studio" />);
  let url = new URL(container.querySelector<HTMLAnchorElement>("a")!.href);
  expect(url.pathname).toBe("/auth/upgrade-handoff");
  expect(url.searchParams.get("targetPath")).toBe("/zh/pricing");

  // 2. Account probe failed (error === true) -> MUST NOT bypass upgrade handoff
  accountSummaryHook.account = {
    state: "signed-out",
    authMode: "oidc",
    consoleUrl: "https://open-design.ai/cloud",
  };
  accountSummaryHook.error = true;
  render(<PricingEntry trackingPage="studio" />);
  url = new URL(container.querySelector<HTMLAnchorElement>("a")!.href);
  expect(url.pathname).toBe("/auth/upgrade-handoff");
  expect(url.searchParams.get("targetPath")).toBe("/zh/pricing");

  // 3. Cached signed-out state in browser OIDC mode -> STILL routes through /auth/upgrade-handoff
  // so a stale guest tab cannot bypass billing handoff after another tab signed in.
  accountSummaryHook.account = {
    state: "signed-out",
    authMode: "oidc",
    consoleUrl: "https://open-design.ai/cloud",
  };
  accountSummaryHook.error = false;
  render(<PricingEntry trackingPage="studio" />);
  url = new URL(container.querySelector<HTMLAnchorElement>("a")!.href);
  expect(url.pathname).toBe("/auth/upgrade-handoff");
  expect(url.searchParams.get("targetPath")).toBe("/zh/pricing");

  // 3b. Local dev auth mode keeps direct public Pricing URL
  accountSummaryHook.account = {
    state: "signed-out",
    authMode: "dev",
    consoleUrl: "https://open-design.ai/cloud",
  };
  accountSummaryHook.error = false;
  render(<PricingEntry trackingPage="studio" />);
  url = new URL(container.querySelector<HTMLAnchorElement>("a")!.href);
  expect(url.origin + url.pathname).toBe("https://open-design.ai/zh/pricing/");

  // 4. Signed-in OIDC user -> /auth/upgrade-handoff with aligned /zh/pricing targetPath
  accountSummaryHook.account = {
    state: "signed-in",
    authMode: "oidc",
    userId: "u-b",
    appUserId: "usr_app_b",
    consoleUrl: "https://open-design.ai/cloud",
  };
  accountSummaryHook.error = false;
  render(<PricingEntry trackingPage="studio" />);
  const link = container.querySelector<HTMLAnchorElement>("a")!;
  url = new URL(link.href);
  expect(url.pathname).toBe("/auth/upgrade-handoff");
  expect(url.searchParams.get("targetPath")).toBe("/zh/pricing");
  expect(url.searchParams.get("requireAuth")).toBe("1");
  expect(url.searchParams.get("expectedAppUserId")).toBe("usr_app_b");
  expect(url.searchParams.get("od_entry_source")).toBe("openmotion_manage_subscription");
  expect(url.searchParams.get("utm_medium")).toBe("header");
});

it("uses direct public Pricing URL when server reports upgradeHandoffEnabled=false in OIDC mode", () => {
  accountSummaryHook.account = {
    state: "signed-in",
    authMode: "oidc",
    upgradeHandoffEnabled: false,
    appUserId: "usr_app_1",
    consoleUrl: "https://open-design.ai/cloud",
  };
  render(<PricingEntry trackingPage="studio" />);
  const link = container.querySelector<HTMLAnchorElement>("a")!;
  const url = new URL(link.href);
  expect(url.origin).toBe("https://open-design.ai");
  expect(url.pathname).toBe("/zh/pricing/");
});
