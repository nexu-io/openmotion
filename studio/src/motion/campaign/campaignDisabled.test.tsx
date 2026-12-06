// @vitest-environment happy-dom
import { act } from "react";
import { createPortal } from "react-dom";
import { createRoot } from "react-dom/client";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { I18nProvider } from "../../legacy-shell/i18n/I18n";
import { safeLocalStorage, safeSessionStorage } from "../../utils/safeStorage";
import { PricingEntry } from "../../legacy-shell/billing/PricingEntry";
import { trackMotion } from "../../legacy-shell/tracking/tracking";
import {
  BLACK_FRIDAY_HERO_STARTS_AT,
  BlackFridayTopBanner,
  Magi2LaunchModal,
  blackFridayActive,
  campaignsEnabled,
  setCampaignsEnabled,
  useBlackFridayBanner,
} from "./index";

vi.mock("../../legacy-shell/settings/AccountSettings", () => ({
  useAccountSummary: () => ({ account: { state: "signed-out", authMode: "oidc" } }),
}));
vi.mock("../../legacy-shell/tracking/tracking", () => ({ trackMotion: vi.fn() }));
vi.mock("react-dom", { spy: true });

globalThis.IS_REACT_ACT_ENVIRONMENT = true;

let container: HTMLDivElement;
let root: ReturnType<typeof createRoot>;

beforeEach(() => {
  setCampaignsEnabled(false);
  vi.useFakeTimers({ toFake: ["Date", "setTimeout", "clearTimeout"] });
  vi.setSystemTime(BLACK_FRIDAY_HERO_STARTS_AT);
  container = document.createElement("div");
  document.body.append(container);
  root = createRoot(container);
});

afterEach(() => {
  act(() => root.unmount());
  container.remove();
  vi.restoreAllMocks();
  vi.useRealTimers();
  history.replaceState(null, "", "/");
});

function CampaignSurfaces() {
  const banner = useBlackFridayBanner();
  return (
    <>
      {banner.shown && (
        <BlackFridayTopBanner
          trackingPage="explore"
          onClose={banner.close}
          onExpire={banner.expire}
        />
      )}
      <Magi2LaunchModal trackingPage="explore" />
      <PricingEntry trackingPage="explore" />
    </>
  );
}

it.each(["", "?od_bf_seen=1", "?bf_modal_preview=1"])(
  "keeps the banner and launch modal inactive when campaigns are disabled (%j)",
  (search) => {
    history.replaceState(null, "", `/explore${search}`);
    const cookieWrite = vi.spyOn(document, "cookie", "set");
    const scheduleInterval = vi.spyOn(window, "setInterval");
    const scheduleTimeout = vi.spyOn(window, "setTimeout");
    vi.mocked(createPortal).mockClear();
    const listen = vi.spyOn(window, "addEventListener");
    const dispatch = vi.spyOn(window, "dispatchEvent");
    const replaceState = vi.spyOn(window.history, "replaceState");
    const local = safeLocalStorage()!;
    const session = safeSessionStorage()!;
    const readLocal = vi.spyOn(local, "getItem");
    const writeLocal = vi.spyOn(local, "setItem");
    const readSession = vi.spyOn(session, "getItem");
    const writeSession = vi.spyOn(session, "setItem");
    const observed: MutationRecord[] = [];
    const mutations = new MutationObserver((records) => observed.push(...records));
    mutations.observe(document.documentElement, { attributeFilter: ["data-magi2-modal-open"] });
    mutations.observe(document.body, { attributeFilter: ["style"] });

    try {
      act(() =>
        root.render(
          <I18nProvider initialLocale="en">
            <CampaignSurfaces />
          </I18nProvider>,
        ),
      );
      act(() => vi.advanceTimersByTime(120));

      expect(campaignsEnabled()).toBe(false);
      expect(blackFridayActive()).toBe(false);
      expect(container.querySelector("aside")).toBeNull();
      expect(document.body.querySelector('[role="dialog"]')).toBeNull();
      expect(scheduleInterval).not.toHaveBeenCalledWith(expect.any(Function), 60_000);
      expect(scheduleTimeout).not.toHaveBeenCalledWith(expect.any(Function), 120);
      expect(cookieWrite).not.toHaveBeenCalled();
      expect(document.documentElement).not.toHaveProperty("dataset.magi2ModalOpen");
      expect(document.body.style.overflow).toBe("");
      expect([...observed, ...mutations.takeRecords()]).toEqual([]);
      expect(createPortal).not.toHaveBeenCalled();
      expect(listen.mock.calls.some(([name]) => name === "om:magi2-modal-change")).toBe(false);
      expect(dispatch.mock.calls.some(([event]) => event.type === "om:magi2-modal-change")).toBe(
        false,
      );
      expect(replaceState).not.toHaveBeenCalled();
      expect(location.search).toBe(search);
      expect(readLocal).not.toHaveBeenCalledWith("openmotion.black-friday-banner.dismissed-on");
      expect(writeLocal).not.toHaveBeenCalledWith(
        "openmotion.black-friday-banner.dismissed-on",
        expect.anything(),
      );
      expect(readSession).not.toHaveBeenCalledWith("od_bf_magi2_modal_seen");
      expect(writeSession).not.toHaveBeenCalledWith("od_bf_magi2_modal_seen", expect.anything());
      expect(trackMotion).not.toHaveBeenCalled();

      const pricing = container.querySelector<HTMLAnchorElement>('a[aria-label="Pricing"]')!;
      expect(pricing.textContent).toContain("Free credits");
      expect(pricing.textContent).not.toContain("50% OFF");
      const url = new URL(pricing.href);
      expect(url.pathname).toBe("/auth/upgrade-handoff");
      expect(url.searchParams.get("od_entry_source")).toBe("openmotion_manage_subscription");
      expect(url.searchParams.get("utm_medium")).toBe("header");
      expect(url.searchParams.has("utm_campaign")).toBe(false);
    } finally {
      mutations.disconnect();
    }
  },
);
