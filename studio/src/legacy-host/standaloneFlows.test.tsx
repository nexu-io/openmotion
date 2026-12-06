// @vitest-environment happy-dom
import { type ShellSdk } from "@opendesignai/shell-sdk";
import { useShellSdk } from "@opendesignai/shell-sdk/react";
import { act, useEffect } from "react";
import { expect, it, vi } from "vitest";
import {
  buildBrowserTrackingRuntimeConfig,
  TRACKING_RUNTIME_CONFIG_ELEMENT_ID,
} from "../../../shared/tracking-runtime-config";
import { LOCALE_STORAGE_KEY } from "../legacy-shell/i18n/localePreference";
import {
  refreshAccountSummary,
  resetAccountSummaryCacheForTest,
} from "../legacy-shell/settings/AccountSettings";
import { openBillingCheckout, openBillingUpgrade, useBillingSummary } from "../motion/billingSdk";
import {
  consumeExternalCheckoutPending,
  hasEntitlementModalListeners,
} from "../motion/runtime/entitlementModalBus";
import { runtimeMode } from "../motion/hostRuntime";
import { MediaGatewayProvider } from "../motion/MediaGatewayContext";
import { requestSignIn } from "../motion/sessionSdk";
import { useI18n } from "../motion/shell/i18n";
import { flushMotionTracking, trackMotion } from "../motion/shell/tracking";
import { motionLocalStorage, usesShellStorage } from "../motion/storage";
import { HOME_DRAFT_STORAGE_KEY, STUDIO_UI_PREFERENCES_KEY } from "../motion/storageKeys";
import { resetMotionTrackingForTests } from "../legacy-shell/tracking/tracking";
import { safeLocalStorage, safeSessionStorage } from "../utils/safeStorage";
import { isCloudFeatureEnabled } from "../motion/runtime/cloudFeatures";
import { getCachedCloudDisklessMode } from "../motion/runtime/cloudRuntime";
import {
  migrateStudioThemePreferences,
  readStudioThemePreferences,
} from "../utils/studioThemePreferences";
import { readStudioUiPreferences, writeStudioUiPreferences } from "../utils/studioUiPreferences";
import { notifyLegacyAccountChanged } from "./accountChanges";
import { mountLegacyStudio } from "./mountLegacyStudio";

function InspectMount({ ready }: { ready: (sdk: ShellSdk) => void }) {
  const sdk = useShellSdk();
  const { locale } = useI18n();
  const billing = useBillingSummary();
  useEffect(() => {
    if (sdk) ready(sdk);
  }, [ready, sdk]);
  return (
    <MediaGatewayProvider>
      <output data-flow="locale">{locale}</output>
      <output data-flow="billing">{billing?.balance}</output>
    </MediaGatewayProvider>
  );
}

function watchBrowserListeners(target: Window | Document, events: string[]) {
  const add = vi.spyOn(target, "addEventListener");
  const remove = vi.spyOn(target, "removeEventListener");
  return () => {
    for (const type of events) {
      const added = add.mock.calls.filter(([event]) => event === type);
      expect(added.length, type).toBeGreaterThan(0);
      const removed = remove.mock.calls
        .filter(([event]) => event === type)
        .map(([, listener]) => listener);
      for (const [, listener] of added) {
        const index = removed.indexOf(listener);
        expect(index, `${type} listener removed`).toBeGreaterThanOrEqual(0);
        removed.splice(index, 1);
      }
    }
  };
}

const pageView = {
  page_name: "skills",
  view_id: "11111111-1111-4111-8111-111111111111",
  embedded: false,
  has_project: false,
} as const;

function stubStudioApi() {
  let userId = "first-account";
  let userName = "First account";
  let balance = 3;
  const fetcher = vi.spyOn(globalThis, "fetch").mockImplementation(async (input, init) => {
    const { pathname } = new URL(String(input), location.origin);
    const endpoint = /^\/motion-api(\/.*)$/.exec(pathname)?.[1];
    switch (endpoint) {
      case "/account/summary":
        return Response.json({
          state: "signed-in",
          user: { id: userId, name: userName },
          plan: "plus",
          balance,
        });
      case "/projects":
        return Response.json({ activeId: "", projects: [] });
      case "/project/status":
        return Response.json({ projectId: "", revision: "", exportJob: null });
      case "/models/status":
        return Response.json({ providers: [], routes: {} });
      case "/models/catalog":
        return Response.json({
          mode: "mock",
          models: [
            {
              id: userId,
              provider: "opendesign",
              modelId: "sample",
              label: userId,
              modality: "image",
            },
          ],
          defaults: { image: userId },
        });
      case "/tracking":
        return Response.json({ enabled: init?.method === "POST" });
      default:
        return Response.json({ error: "Fixture unavailable" }, { status: 404 });
    }
  });
  return {
    fetcher,
    renameAccount: (name: string) => {
      userName = name;
    },
    finishCheckout: () => {
      balance = 42;
    },
    switchAccount: () => {
      userId = "second-account";
      userName = "Second account";
    },
  };
}

const ok = { ok: true, data: null };

it("runs standalone Studio flows through one mounted bridge and releases it on unmount", async ({
  onTestFinished,
}) => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  history.replaceState(null, "", "/skills");
  const local = safeLocalStorage()!;
  local.setItem(LOCALE_STORAGE_KEY, "en");
  local.setItem(HOME_DRAFT_STORAGE_KEY, "saved draft");
  local.setItem(STUDIO_UI_PREFERENCES_KEY, JSON.stringify({ theme: "light", snapEnabled: true }));
  migrateStudioThemePreferences();
  const meta = document.head.appendChild(document.createElement("meta"));
  meta.name = "openmotion-runtime";
  meta.content = "cloud-diskless";
  const tracking = document.body.appendChild(document.createElement("script"));
  tracking.id = TRACKING_RUNTIME_CONFIG_ELEMENT_ID;
  tracking.type = "application/json";
  tracking.textContent = JSON.stringify(
    buildBrowserTrackingRuntimeConfig({ posthogEnabled: true }),
  );
  const api = stubStudioApi();
  const assign = vi.spyOn(window.location, "assign").mockImplementation(() => {});
  const open = vi.spyOn(window, "open").mockReturnValue(null);
  const checkWindow = watchBrowserListeners(window, [
    "storage",
    "beforeunload",
    "focus",
    "popstate",
  ]);
  const checkDocument = watchBrowserListeners(document, ["visibilitychange"]);
  const dispatchWindowEvent = window.dispatchEvent.bind(window);
  const dispatchDocumentEvent = document.dispatchEvent.bind(document);
  const container = document.body.appendChild(document.createElement("div"));
  let sdk!: ShellSdk;
  const ready = (value: ShellSdk) => {
    sdk = value;
  };
  let handle: ReturnType<typeof mountLegacyStudio> | undefined;
  onTestFinished(async () => {
    await act(async () => handle?.unmount());
    consumeExternalCheckoutPending();
    resetMotionTrackingForTests();
    resetAccountSummaryCacheForTest();
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
    local.clear();
    safeSessionStorage()?.clear();
    meta.remove();
    tracking.remove();
    container.remove();
    history.replaceState(null, "", "/");
  });
  await act(async () => {
    handle = mountLegacyStudio(container, <InspectMount ready={ready} />);
    await handle.ready;
  });
  const wait = (check: () => void) =>
    vi.waitFor(async () => {
      await act(async () => {});
      check();
    });
  await wait(() => expect(container.querySelector(".om-app-header")).not.toBeNull());
  expect(runtimeMode()).toBe("web");
  expect(getCachedCloudDisklessMode()).toBe(true);
  expect(isCloudFeatureEnabled("modelProviders")).toBe(false);
  expect(container.querySelector('[data-flow="locale"]')?.textContent).toBe("en");
  await act(async () => {
    expect(await sdk.i18n.setLocale({ locale: "ja" })).toEqual({
      ok: true,
      data: { locale: "ja" },
    });
    expect(await sdk.chrome.setTitle({ title: "Standalone Studio regression" })).toEqual(ok);
  });
  expect(document.documentElement.lang).toBe("ja");
  expect(container.querySelector('[data-flow="locale"]')?.textContent).toBe("ja");
  expect(document.title).toBe("Standalone Studio regression");
  await act(async () => {
    await sdk.i18n.setLocale({ locale: "en" });
    await sdk.chrome.setTitle({ title: null });
  });

  expect(await trackMotion("page_view", pageView)).toBe("queued");
  expect(await flushMotionTracking()).toBe("accepted");
  const batches = api.fetcher.mock.calls.filter(
    ([input, init]) =>
      /^\/motion-api\/tracking$/.test(new URL(String(input), location.origin).pathname) &&
      init?.method === "POST",
  );
  expect(batches.flatMap(([, init]) => JSON.parse(String(init?.body)).events ?? [])).toContainEqual(
    expect.objectContaining({ event: "page_view", properties: expect.objectContaining(pageView) }),
  );

  const key = HOME_DRAFT_STORAGE_KEY;
  expect(motionLocalStorage.getItem(key)).toBe("saved draft");
  expect(await motionLocalStorage.setItem(key, "edited draft")).toBe(true);
  expect(await sdk.storage.get({ key })).toEqual({ ok: true, data: { value: "edited draft" } });
  expect(await motionLocalStorage.removeItem(key)).toBe(true);
  expect(local.getItem(key)).toBeNull();
  local.setItem(key, "draft from another tab");
  dispatchWindowEvent(
    new StorageEvent("storage", {
      key,
      newValue: "draft from another tab",
      storageArea: local,
    }),
  );
  expect(motionLocalStorage.getItem(key)).toBe("draft from another tab");
  expect(readStudioUiPreferences()).toEqual({ snapEnabled: true });
  writeStudioUiPreferences({ snapEnabled: false });
  await wait(() => expect(local.getItem(STUDIO_UI_PREFERENCES_KEY)).toBe('{"snapEnabled":false}'));
  expect(readStudioThemePreferences().theme).toBe("light");

  const intent = {
    action: "create_project",
    returnTo: "/skills",
    idempotencyKey: "draft-1",
    data: { autoResume: true },
  };
  await act(async () => {
    expect(await requestSignIn({ intent })).toEqual({ ok: true, data: { started: true } });
  });
  expect(assign).toHaveBeenCalledExactlyOnceWith(
    expect.stringMatching(/^\/auth\/login\?returnTo=%2Fskills/),
  );
  expect(await sdk.session.readPendingIntent()).toEqual({
    ok: true,
    data: {
      intent: { ...intent, data: { ...intent.data, homeDraftSnapshot: "draft from another tab" } },
    },
  });
  await wait(() => expect(container.querySelector('[data-flow="billing"]')?.textContent).toBe("3"));
  const beforeSessionRefresh = api.fetcher.mock.calls.length;
  api.renameAccount("Refreshed account");
  await act(async () => {
    expect(await sdk.session.clearPendingIntent()).toEqual(ok);
    expect(await sdk.session.getAccount({ refresh: true })).toMatchObject({
      ok: true,
      data: { state: "signed-in", user: { id: "first-account", name: "Refreshed account" } },
    });
  });
  expect(api.fetcher.mock.calls.slice(beforeSessionRefresh)).toContainEqual([
    expect.stringMatching(/^\/motion-api\/account\/summary\?refresh=true$/),
    expect.anything(),
  ]);

  const accountRefreshed = vi.fn();
  const unsubscribeAccountRefresh = sdk.session.on("accountChanged", accountRefreshed);
  api.renameAccount("Renamed account");
  await act(async () => notifyLegacyAccountChanged());
  expect(accountRefreshed).toHaveBeenCalledExactlyOnceWith(
    expect.objectContaining({ user: expect.objectContaining({ name: "Renamed account" }) }),
  );
  unsubscribeAccountRefresh();

  const summaryChanged = vi.fn();
  sdk.billing.on("summaryChanged", summaryChanged);
  const upgrade = {
    mode: "upgrade",
    hookId: "studio_free_gate",
    entryId: "standalone-upgrade",
  } as const;
  await act(async () => {
    expect(await openBillingUpgrade(upgrade)).toBe(true);
  });
  await wait(() =>
    expect(container.querySelector('dialog[open] [aria-labelledby="om-epm-title"]')).not.toBeNull(),
  );
  await act(async () =>
    container.querySelector<HTMLButtonElement>('dialog[open] button[aria-label="Close"]')!.click(),
  );
  expect(await openBillingCheckout(upgrade)).toEqual({ ok: true, data: { opened: true } });
  expect(open).toHaveBeenCalledExactlyOnceWith(
    expect.stringContaining("od_entry_id=standalone-upgrade"),
    "_blank",
    expect.any(String),
  );
  const reads = api.fetcher.mock.calls.length;
  api.finishCheckout();
  await act(async () => dispatchWindowEvent(new Event("focus")));
  await wait(() =>
    expect(container.querySelector('[data-flow="billing"]')?.textContent).toBe("42"),
  );
  expect(summaryChanged).toHaveBeenCalledWith(expect.objectContaining({ balance: "42" }));
  expect(api.fetcher.mock.calls.slice(reads)).toContainEqual([
    expect.stringMatching(/^\/motion-api\/account\/summary\?refresh=true$/),
    expect.anything(),
  ]);

  const project = { id: "sample", title: "Sample edit", href: "/editor/sample" };
  const projectChanged = vi.fn();
  sdk.projects.on("activeChanged", projectChanged);
  expect(await sdk.projects.setActive({ project })).toEqual(ok);
  expect(await sdk.projects.getActive()).toEqual({ ok: true, data: { project } });
  expect(projectChanged).toHaveBeenCalledExactlyOnceWith({ project });
  expect(await sdk.chrome.setLeaveGuard({ guard: { message: "Unsaved edit" } })).toEqual(ok);
  const leave = vi.fn();
  sdk.chrome.on("leaveRequested", leave);
  const navigation = sdk.chrome.navigate({ to: "/mcp-setup" });
  expect(leave).toHaveBeenCalledExactlyOnceWith({
    reason: "navigate",
    requestId: expect.any(String),
  });
  expect(location.pathname).toBe("/skills");
  await act(async () => {
    const [{ requestId }] = leave.mock.lastCall!;
    expect(await sdk.chrome.confirmLeave({ requestId })).toEqual(ok);
    expect(await navigation).toEqual(ok);
    expect(await sdk.chrome.setLeaveGuard({ guard: null })).toEqual(ok);
  });
  expect(location.pathname).toBe("/mcp-setup");
  await act(async () => {
    expect(await sdk.chrome.openSettings({ section: "general" })).toEqual(ok);
  });
  expect(location.pathname).toBe("/settings/general");

  const modelCatalog = sdk.models!;
  expect(await modelCatalog.listModels({ kind: "image" })).toMatchObject({
    ok: true,
    data: { models: [{ id: "first-account" }] },
  });
  await act(async () => {
    expect(await sdk.chrome.openSettings({ section: "models" })).toEqual(ok);
  });
  const modelSettings = () => container.querySelector('section[aria-label="Model gateway"]');
  await wait(() => expect(modelSettings()?.textContent).toContain("first-account"));
  const accountChanged = vi.fn();
  const catalogChanged = vi.fn();
  sdk.session.on("accountChanged", accountChanged);
  modelCatalog.on("catalogChanged", catalogChanged);
  api.switchAccount();
  await act(async () => notifyLegacyAccountChanged());
  await wait(() => expect(modelSettings()?.textContent).toContain("second-account"));
  expect(modelSettings()?.textContent).not.toContain("first-account");
  expect(accountChanged).toHaveBeenCalledWith(
    expect.objectContaining({ user: expect.objectContaining({ id: "second-account" }) }),
  );
  expect(catalogChanged).toHaveBeenCalledExactlyOnceWith(null);
  const beforeModelRefresh = api.fetcher.mock.calls.length;
  expect(await modelCatalog.listModels({ kind: "image", refresh: true })).toMatchObject({
    ok: true,
    data: { models: [{ id: "second-account" }] },
  });
  expect(api.fetcher.mock.calls.slice(beforeModelRefresh)).toContainEqual([
    expect.stringMatching(/^\/motion-api\/models\/catalog\?refresh=true$/),
    expect.anything(),
  ]);
  const event = vi.fn();
  sdk.events.on("motion:gateway-changed", event);
  await act(async () => {
    expect(
      await sdk.events.publish({ topic: "motion:gateway-changed", payload: "refresh" }),
    ).toMatchObject({ ok: true });
  });
  expect(event).toHaveBeenCalledExactlyOnceWith("refresh");
  expect(catalogChanged).toHaveBeenCalledTimes(2);

  expect(await openBillingCheckout(upgrade)).toEqual({ ok: true, data: { opened: true } });
  await act(async () => handle?.unmount());
  expect(container.childElementCount).toBe(0);
  expect(hasEntitlementModalListeners()).toBe(false);
  expect(usesShellStorage()).toBe(false);
  expect(runtimeMode()).toBeUndefined();
  expect(await trackMotion("page_view", pageView)).toBe("config_unavailable");
  checkWindow();
  checkDocument();
  const requests = api.fetcher.mock.calls.length;
  dispatchWindowEvent(new Event("focus"));
  dispatchDocumentEvent(new Event("visibilitychange"));
  notifyLegacyAccountChanged();
  await act(async () => {});
  expect(api.fetcher).toHaveBeenCalledTimes(requests);
  const updates = summaryChanged.mock.calls.length;
  await refreshAccountSummary(true, { notifyAccountChanged: true });
  expect(summaryChanged).toHaveBeenCalledTimes(updates);
  expect(accountChanged).toHaveBeenCalledTimes(1);
  expect(catalogChanged).toHaveBeenCalledTimes(2);
  expect(await sdk.events.publish({ topic: "motion:gateway-changed" })).toMatchObject({
    ok: false,
  });
  expect(event).toHaveBeenCalledTimes(1);
}, 15_000);
