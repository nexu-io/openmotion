// @vitest-environment happy-dom
import { act } from "react";
import { createRoot } from "react-dom/client";
import { ShellProvider } from "@opendesignai/shell-sdk/react";
import { afterEach, expect, it, vi } from "vitest";
import { pageMetadata } from "../../../packages/design-system/metadata.js";
import { I18nProvider, LOCALE_STORAGE_KEY, languages, useI18n } from "../legacy-shell/i18n/I18n";
import * as localeChunks from "../motion/i18n/importLocaleChunk";
import { preloadAllLocales, resetLoadedLocalesForTest } from "../motion/i18n/messages";
import * as recoveryStore from "../motion/runtime/authRecoveryStore";
import { safeLocalStorage } from "../utils/safeStorage";
import { notifyLegacyAccountChanged } from "./accountChanges";
import { createLegacyHost } from "./bridge";

globalThis.IS_REACT_ACT_ENVIRONMENT = true;

const cleanups: (() => void | Promise<void>)[] = [];
afterEach(async () => {
  for (const cleanup of cleanups.splice(0).reverse()) await cleanup();
  safeLocalStorage()!.removeItem(LOCALE_STORAGE_KEY);
  vi.restoreAllMocks();
  await preloadAllLocales();
});

function EnglishSwitch() {
  const { locale, setLocale } = useI18n();
  return <button onClick={() => setLocale("en")}>{locale}</button>;
}

async function standalone(locale: string) {
  safeLocalStorage()!.setItem(LOCALE_STORAGE_KEY, locale);
  const container = document.createElement("div");
  const root = createRoot(container);
  const host = createLegacyHost();
  cleanups.push(async () => {
    await act(async () => root.unmount());
    host.dispose();
  });
  await act(async () =>
    root.render(
      <ShellProvider context={host.context}>
        <I18nProvider>
          <EnglishSwitch />
        </I18nProvider>
      </ShellProvider>,
    ),
  );
  const changed = vi.fn();
  const unsubscribe = host.context.bridge.subscribe("i18n@1", "localeChanged", changed);
  return { ...host, changed, unsubscribe, shown: () => container.textContent, container };
}

it("exposes the runtime context and the standalone language through i18n@1", async () => {
  const meta = document.createElement("meta");
  meta.name = "openmotion-runtime";
  meta.content = "cloud-diskless";
  document.head.append(meta);
  cleanups.push(() => meta.remove());
  await preloadAllLocales();
  const { context, changed, unsubscribe, shown, container } = await standalone("en");
  const { bridge } = context;
  expect(context).toMatchObject({
    basePath: "/",
    locale: "en",
    env: { mode: "web", features: { diskless: true } },
  });
  expect(await bridge.capabilities()).toEqual([
    expect.objectContaining({ name: "models", version: "1.0.0", status: "available" }),
    expect.objectContaining({ name: "events", version: "1.0.0", status: "available" }),
    expect.objectContaining({ name: "i18n", version: "1.0.0", status: "available" }),
    expect.objectContaining({ name: "tracking", version: "1.0.0", status: "available" }),
    expect.objectContaining({
      name: "storage",
      version: "1.0.0",
      status: "available",
      methods: ["get", "set", "remove"],
    }),
    expect.objectContaining({ name: "session", version: "1.0.0", status: "available" }),
    expect.objectContaining({ name: "billing", version: "1.0.0", status: "available" }),
    expect.objectContaining({
      name: "chrome",
      status: "available",
      methods: expect.arrayContaining(["setTitle", "requestSignIn", "openSettings", "navigate"]),
    }),
    expect.objectContaining({ name: "projects", status: "available" }),
  ]);
  expect(await bridge.invoke("i18n@1", "listLocales")).toEqual({
    ok: true,
    data: { locales: languages.map(({ locale, label }) => ({ code: locale, label })) },
  });
  expect(await bridge.invoke("i18n", "getLocale")).toMatchObject({
    ok: false,
    error: { code: "UNSUPPORTED" },
  });
  expect(await bridge.invoke("i18n@1", "setLocale", { locale: "invalid" })).toMatchObject({
    ok: false,
    error: { code: "INVALID_PARAMS" },
  });

  await act(async () => {
    expect(await bridge.invoke("i18n@1", "setLocale", { locale: "ja" })).toEqual({
      ok: true,
      data: { locale: "ja" },
    });
    expect(shown()).toBe("ja");
  });
  expect(changed).toHaveBeenCalledExactlyOnceWith({ locale: "ja" });
  expect(safeLocalStorage()!.getItem(LOCALE_STORAGE_KEY)).toBe("ja");
  expect(document.documentElement.lang).toBe("ja");
  expect(await bridge.invoke("i18n@1", "getLocale")).toEqual({ ok: true, data: { locale: "ja" } });
  await act(async () => container.querySelector("button")!.click());
  await vi.waitFor(() => expect(changed).toHaveBeenLastCalledWith({ locale: "en" }));
  expect(shown()).toBe("en");
  expect(await bridge.invoke("i18n@1", "getLocale")).toEqual({ ok: true, data: { locale: "en" } });
  unsubscribe();
  await act(async () => {
    await bridge.invoke("i18n@1", "setLocale", { locale: "ja" });
  });
  expect(changed).toHaveBeenCalledTimes(2);
});

it("reports a failed cold locale load and acknowledges a successful retry after applying it", async () => {
  resetLoadedLocalesForTest();
  const loader = vi.spyOn(localeChunks, "importLocaleChunk");
  loader.mockRejectedValueOnce(new Error("offline"));
  const { context, changed, shown } = await standalone("en");
  const { bridge } = context;

  await act(async () => {
    expect(await bridge.invoke("i18n@1", "setLocale", { locale: "de" })).toMatchObject({
      ok: false,
      error: { code: "EXEC_FAILED" },
    });
  });
  expect(loader).toHaveBeenCalledExactlyOnceWith("de");
  expect(await bridge.invoke("i18n@1", "getLocale")).toEqual({ ok: true, data: { locale: "en" } });
  expect(document.documentElement.lang).toBe("en");
  expect(safeLocalStorage()!.getItem(LOCALE_STORAGE_KEY)).toBe("en");
  expect(changed).not.toHaveBeenCalled();

  await act(async () => {
    const result = await bridge.invoke("i18n@1", "setLocale", { locale: "de" });
    expect(result).toEqual({ ok: true, data: { locale: "de" } });
    expect(shown()).toBe("de");
    expect(await bridge.invoke("i18n@1", "getLocale")).toEqual(result);
    expect(changed).toHaveBeenCalledExactlyOnceWith({ locale: "de" });
  });
  expect(loader.mock.calls).toEqual([["de"], ["de"]]);
  expect(document.documentElement.lang).toBe("de");
  expect(safeLocalStorage()!.getItem(LOCALE_STORAGE_KEY)).toBe("de");
});

it("shows the product title and falls back to the localized default title", async () => {
  await preloadAllLocales();
  const { context } = await standalone("en");
  const { bridge } = context;
  expect(document.title).toBe(pageMetadata("en").title);
  expect(await bridge.invoke("chrome@1", "setTitle", { title: "Connect Agent" })).toEqual({
    ok: true,
    data: null,
  });
  expect(document.title).toBe("Connect Agent");
  await act(async () => void (await bridge.invoke("i18n@1", "setLocale", { locale: "zh-CN" })));
  expect(document.title).toBe("Connect Agent");
  await bridge.invoke("chrome@1", "setTitle", { title: null });
  expect(document.title).toBe(pageMetadata("zh-CN").title);
  expect(document.head.querySelector<HTMLMetaElement>('meta[name="description"]')?.content).toBe(
    pageMetadata("zh-CN").name.description,
  );
  expect(await bridge.invoke("chrome@1", "setTitle", { title: 3 })).toMatchObject({
    ok: false,
    error: { code: "INVALID_PARAMS" },
  });
});

it("drops a language switch that finishes after the host is disposed", async () => {
  resetLoadedLocalesForTest();
  const chunk = Promise.withResolvers<Record<string, string>>();
  vi.spyOn(localeChunks, "importLocaleChunk").mockReturnValueOnce(chunk.promise);
  const host = createLegacyHost();
  const changed = vi.fn();
  host.context.bridge.subscribe("i18n@1", "localeChanged", changed);
  const result = host.context.bridge.invoke("i18n@1", "setLocale", { locale: "fr" });
  host.dispose();
  chunk.resolve({});
  expect(await result).toMatchObject({ ok: false });
  expect(changed).not.toHaveBeenCalled();
  expect(document.documentElement.lang).not.toBe("fr");
  expect(safeLocalStorage()!.getItem(LOCALE_STORAGE_KEY)).not.toBe("fr");
});

it("keeps the new host's language and preference after a disposed host finishes loading", async () => {
  resetLoadedLocalesForTest();
  const delayed = Promise.withResolvers<Record<string, string>>();
  const loader = vi.spyOn(localeChunks, "importLocaleChunk").mockReturnValueOnce(delayed.promise);
  const old = await standalone("en");
  const first = old.context.bridge.invoke("i18n@1", "setLocale", { locale: "de" });
  await vi.waitFor(() => expect(loader).toHaveBeenCalledExactlyOnceWith("de"));
  await cleanups.pop()!();

  const current = await standalone("en");
  const japanese = { ok: true, data: { locale: "ja" } };
  await act(async () => {
    expect(await current.context.bridge.invoke("i18n@1", "setLocale", { locale: "ja" })).toEqual(
      japanese,
    );
  });
  await act(async () => {
    delayed.resolve({});
    expect(await first).toMatchObject({ ok: false, error: { code: "ABORTED" } });
  });
  expect(await current.context.bridge.invoke("i18n@1", "getLocale")).toEqual(japanese);
  expect(current.changed).toHaveBeenCalledExactlyOnceWith({ locale: "ja" });
  expect(current.shown()).toBe("ja");
  expect(document.documentElement.lang).toBe("ja");
  expect(safeLocalStorage()!.getItem(LOCALE_STORAGE_KEY)).toBe("ja");
});

it("keeps the new host's locale and preference after an unmounted host finishes loading", async ({
  onTestFinished,
}) => {
  globalThis.IS_REACT_ACT_ENVIRONMENT = true;
  resetLoadedLocalesForTest();
  const storage = safeLocalStorage()!;
  storage.setItem(LOCALE_STORAGE_KEY, "en");
  const delayed = Promise.withResolvers<Record<string, string>>();
  const loader = vi.spyOn(localeChunks, "importLocaleChunk").mockReturnValueOnce(delayed.promise);
  onTestFinished(async () => {
    storage.removeItem(LOCALE_STORAGE_KEY);
    loader.mockRestore();
    await preloadAllLocales();
  });

  async function startHost() {
    const root = createRoot(document.createElement("div"));
    const { context, dispose } = createLegacyHost();
    await act(async () => {
      root.render(
        <ShellProvider context={context}>
          <I18nProvider />
        </ShellProvider>,
      );
    });
    return {
      bridge: context.bridge,
      async stop() {
        await act(async () => root.unmount());
        dispose?.();
      },
    };
  }

  const old = await startHost();
  const first = old.bridge.invoke("i18n@1", "setLocale", { locale: "de" });
  await vi.waitFor(() => expect(loader).toHaveBeenCalledExactlyOnceWith("de"));
  await old.stop();

  const current = await startHost();
  onTestFinished(current.stop);
  const changed = vi.fn();
  current.bridge.subscribe("i18n@1", "localeChanged", changed);
  const japanese = { ok: true, data: { locale: "ja" } };
  await act(async () => {
    expect(await current.bridge.invoke("i18n@1", "setLocale", { locale: "ja" })).toEqual(japanese);
  });
  expect(document.documentElement.lang).toBe("ja");
  expect(storage.getItem(LOCALE_STORAGE_KEY)).toBe("ja");

  await act(async () => {
    delayed.resolve({});
    expect(await first).toMatchObject({ ok: false, error: { code: "ABORTED" } });
  });
  expect(await current.bridge.invoke("i18n@1", "getLocale")).toEqual(japanese);
  expect(changed).toHaveBeenCalledExactlyOnceWith({ locale: "ja" });
  expect(document.documentElement.lang).toBe("ja");
  expect(storage.getItem(LOCALE_STORAGE_KEY)).toBe("ja");
});

it("round-trips the existing pending intent and reports an auth failure through the session SDK", async ({
  onTestFinished,
}) => {
  const { connectShell } = await import("@opendesignai/shell-sdk");
  const { context, dispose } = createLegacyHost();
  onTestFinished(dispose);
  const sdk = await connectShell(context.bridge);
  const recovery = vi.spyOn(recoveryStore, "notifyAuthRecovery");
  onTestFinished(() => recovery.mockRestore());
  const intent = {
    action: "use_template",
    returnTo: "/explore?template=sample",
    idempotencyKey: "request-1",
    data: { templateId: "sample", autoResume: true },
  };
  expect(await sdk.session.savePendingIntent({ intent })).toEqual({ ok: true, data: null });
  expect(await sdk.session.readPendingIntent()).toMatchObject({ ok: true, data: { intent } });
  expect(await sdk.session.reportAuthFailure({ status: 401, code: "auth_required" })).toMatchObject(
    {
      ok: true,
      data: { handled: true, kind: "auth_required" },
    },
  );
  expect(recovery).toHaveBeenCalledExactlyOnceWith(
    expect.objectContaining({
      draft: expect.objectContaining({ idempotencyKey: "request-1" }),
      kind: "auth_required",
    }),
  );
  expect(await sdk.session.clearPendingIntent()).toEqual({ ok: true, data: null });
  expect(await sdk.session.readPendingIntent()).toEqual({ ok: true, data: { intent: null } });
  expect(await sdk.chrome.requestSignIn({ returnTo: "//outside.example" })).toMatchObject({
    ok: false,
    error: { code: "INVALID_PARAMS" },
  });
});

it("returns the latest account when a legacy refresh overtakes the SDK read", async ({
  onTestFinished,
}) => {
  const { connectShell } = await import("@opendesignai/shell-sdk");
  const { refreshAccountSummary, resetAccountSummaryCacheForTest } =
    await import("../legacy-shell/settings/AccountSettings");
  const { context, dispose } = createLegacyHost();
  resetAccountSummaryCacheForTest();
  const stale = Promise.withResolvers<Response>();
  const fetch = vi
    .spyOn(globalThis, "fetch")
    .mockReturnValueOnce(stale.promise)
    .mockResolvedValueOnce(Response.json({ state: "signed-in", user: { id: "current" } }));
  onTestFinished(() => {
    fetch.mockRestore();
    resetAccountSummaryCacheForTest();
    dispose();
  });
  const sdk = await connectShell(context.bridge);
  const firstRead = sdk.session.getAccount();
  await vi.waitFor(() => expect(fetch).toHaveBeenCalledOnce());
  await refreshAccountSummary(false);
  stale.resolve(Response.json({ state: "signed-out" }));
  expect(await firstRead).toMatchObject({
    ok: true,
    data: { state: "signed-in", user: { id: "current" } },
  });
});

it("only shares ordinary account reads and keeps the newest account after a change", async ({
  onTestFinished,
}) => {
  const { connectShell } = await import("@opendesignai/shell-sdk");
  const { resetAccountSummaryCacheForTest } =
    await import("../legacy-shell/settings/AccountSettings");
  const { context, dispose } = createLegacyHost();
  resetAccountSummaryCacheForTest();
  const ordinary = Promise.withResolvers<Response>();
  const forced = Promise.withResolvers<Response>();
  const fetch = vi
    .spyOn(globalThis, "fetch")
    .mockReturnValueOnce(ordinary.promise)
    .mockReturnValueOnce(forced.promise)
    .mockResolvedValueOnce(Response.json({ state: "signed-in", user: { id: "current" } }));
  onTestFinished(() => {
    dispose();
    fetch.mockRestore();
    resetAccountSummaryCacheForTest();
  });
  const sdk = await connectShell(context.bridge);
  const changed = vi.fn();
  onTestFinished(sdk.session.on("accountChanged", changed));

  const first = sdk.session.getAccount();
  const duplicate = sdk.session.getAccount();
  const refresh = sdk.session.getAccount({ refresh: true });
  notifyLegacyAccountChanged();
  await vi.waitFor(() =>
    expect(fetch.mock.calls.map(([url]) => url)).toEqual([
      expect.stringMatching(/\/account\/summary$/),
      expect.stringMatching(/\/account\/summary\?refresh=true$/),
      expect.stringMatching(/\/account\/summary$/),
    ]),
  );
  const current = { state: "signed-in", user: { id: "current" } };
  await vi.waitFor(() =>
    expect(changed).toHaveBeenLastCalledWith(expect.objectContaining(current)),
  );
  const notifications = changed.mock.calls.length;
  forced.resolve(Response.json({ state: "signed-in", user: { id: "previous" } }));
  ordinary.resolve(Response.json({ state: "signed-out" }));
  for (const result of await Promise.all([first, duplicate, refresh, sdk.session.getAccount()])) {
    expect(result).toMatchObject({ ok: true, data: current });
  }
  expect(changed).toHaveBeenCalledTimes(notifications);
});
