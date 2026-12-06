// @vitest-environment happy-dom
import { act } from "react";
import { createRoot } from "react-dom/client";
import { expect, it, vi } from "vitest";
import {
  I18nProvider,
  LOCALE_STORAGE_KEY,
  ensureLocaleLoaded,
  isLocaleLoaded,
  languages,
  useI18n,
} from "../i18n/I18n";
import * as localeChunks from "../i18n/importLocaleChunk";
import { preloadAllLocales, resetLoadedLocalesForTest } from "../i18n/messages";
import { safeLocalStorage } from "../utils/safeStorage";
import { createLegacyHost } from "./bridge";

function EnglishSwitch() {
  const { setLocale } = useI18n();
  return <button onClick={() => setLocale("en")}>English</button>;
}

it("exposes the runtime context and serves the existing locale provider through the bridge", async ({
  onTestFinished,
}) => {
  globalThis.IS_REACT_ACT_ENVIRONMENT = true;
  const meta = document.createElement("meta");
  meta.name = "openmotion-runtime";
  meta.content = "cloud-diskless";
  document.head.append(meta);
  const storage = safeLocalStorage();
  storage!.setItem(LOCALE_STORAGE_KEY, "en");
  const container = document.createElement("div");
  const root = createRoot(container);
  const { context, LocaleBinding, dispose } = createLegacyHost();
  onTestFinished(async () => {
    await act(async () => root.unmount());
    dispose?.();
    storage!.removeItem(LOCALE_STORAGE_KEY);
    meta.remove();
  });
  expect(context).toMatchObject({
    basePath: "/",
    locale: "en",
    env: { mode: "web", features: { diskless: true } },
  });
  const { bridge } = context;
  expect(await bridge.capabilities()).toMatchObject([{ name: "i18n", version: "1.0.0" }]);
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

  await ensureLocaleLoaded("ja");
  const changed = vi.fn();
  const unsubscribe = bridge.subscribe("i18n@1", "localeChanged", changed);
  await act(async () => {
    root.render(
      <I18nProvider>
        <LocaleBinding />
        <EnglishSwitch />
      </I18nProvider>,
    );
  });
  await act(async () => {
    expect(await bridge.invoke("i18n@1", "setLocale", { locale: "ja" })).toEqual({
      ok: true,
      data: { locale: "ja" },
    });
  });
  expect(changed).toHaveBeenCalledExactlyOnceWith({ locale: "ja" });
  expect(storage!.getItem(LOCALE_STORAGE_KEY)).toBe("ja");
  expect(document.documentElement.lang).toBe("ja");
  expect(await bridge.invoke("i18n@1", "getLocale")).toEqual({ ok: true, data: { locale: "ja" } });
  await act(async () => container.querySelector("button")!.click());
  expect(changed).toHaveBeenLastCalledWith({ locale: "en" });
  expect(await bridge.invoke("i18n@1", "getLocale")).toEqual({ ok: true, data: { locale: "en" } });
  unsubscribe();
  await act(async () => {
    await bridge.invoke("i18n@1", "setLocale", { locale: "ja" });
  });
  expect(changed).toHaveBeenCalledTimes(2);
});

it("reports a failed cold locale load and acknowledges a successful retry after applying it", async ({
  onTestFinished,
}) => {
  resetLoadedLocalesForTest();
  const loader = vi.spyOn(localeChunks, "importLocaleChunk");
  loader.mockRejectedValueOnce(new Error("offline"));
  const storage = safeLocalStorage()!;
  storage.setItem(LOCALE_STORAGE_KEY, "en");
  const root = createRoot(document.createElement("div"));
  const { context, LocaleBinding, dispose } = createLegacyHost();
  onTestFinished(async () => {
    await act(async () => root.unmount());
    dispose?.();
    storage.removeItem(LOCALE_STORAGE_KEY);
    loader.mockRestore();
    await preloadAllLocales();
  });
  await act(async () => {
    root.render(
      <I18nProvider>
        <LocaleBinding />
      </I18nProvider>,
    );
  });
  const { bridge } = context;
  const changed = vi.fn();
  bridge.subscribe("i18n@1", "localeChanged", changed);
  expect(isLocaleLoaded("de")).toBe(false);

  await act(async () => {
    expect(await bridge.invoke("i18n@1", "setLocale", { locale: "de" })).toMatchObject({
      ok: false,
      error: { code: "EXEC_FAILED" },
    });
  });
  expect(loader).toHaveBeenCalledExactlyOnceWith("de");
  expect(await bridge.invoke("i18n@1", "getLocale")).toEqual({ ok: true, data: { locale: "en" } });
  expect(document.documentElement.lang).toBe("en");
  expect(storage.getItem(LOCALE_STORAGE_KEY)).toBe("en");
  expect(changed).not.toHaveBeenCalled();

  await act(async () => {
    const result = await bridge.invoke("i18n@1", "setLocale", { locale: "de" });
    expect(result).toEqual({ ok: true, data: { locale: "de" } });
    expect(await bridge.invoke("i18n@1", "getLocale")).toEqual(result);
    expect(changed).toHaveBeenCalledExactlyOnceWith({ locale: "de" });
  });
  expect(loader.mock.calls).toEqual([["de"], ["de"]]);
  expect(document.documentElement.lang).toBe("de");
  expect(storage.getItem(LOCALE_STORAGE_KEY)).toBe("de");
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
    const { context, LocaleBinding, dispose } = createLegacyHost();
    await act(async () => {
      root.render(
        <I18nProvider>
          <LocaleBinding />
        </I18nProvider>,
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
