// @vitest-environment happy-dom
import { act } from "react";
import { createRoot } from "react-dom/client";
import { expect, it, vi } from "vitest";
import {
  I18nProvider,
  LOCALE_STORAGE_KEY,
  ensureLocaleLoaded,
  languages,
  useI18n,
} from "../i18n/I18n";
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
