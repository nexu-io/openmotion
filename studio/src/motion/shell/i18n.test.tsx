// @vitest-environment happy-dom
import { act, StrictMode } from "react";
import { createRoot, type Root } from "react-dom/client";
import type { MountContext } from "@opendesignai/contracts";
import { createFakeHost, type FakeHost } from "@opendesignai/contracts/testing";
import { ShellProvider } from "@opendesignai/shell-sdk/react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import manifest from "../../../../packages/motion/open-design.json";
import * as messages from "../i18n/messages";
import { safeLocalStorage } from "../../utils/safeStorage";
import { I18nProvider, languages, translate, useI18n, useRouteDocumentTitle } from "./i18n";

globalThis.IS_REACT_ACT_ENVIRONMENT = true;

let root: Root;
let container: HTMLDivElement;
beforeEach(() => {
  container = document.createElement("div");
  document.body.append(container);
  root = createRoot(container);
});
afterEach(async () => {
  await act(async () => root.unmount());
  container.remove();
  vi.restoreAllMocks();
  await messages.preloadAllLocales();
});

function fakeShell(locale: string) {
  return createFakeHost({
    product: manifest.name,
    state: { locale, locales: languages.map(({ locale: code, label }) => ({ code, label })) },
  });
}

function Copy({ keys }: { keys: string[] }) {
  const { t, locale } = useI18n();
  return (
    <>
      <output>{locale}</output>
      {keys.map((key) => (
        <p key={key}>{t(key)}</p>
      ))}
    </>
  );
}

function Switch({ to }: { to: messages.Locale }) {
  const { setLocale } = useI18n();
  return <button onClick={() => setLocale(to)} />;
}

function choose() {
  return act(async () => container.querySelector("button")!.click());
}

function shown() {
  return container.querySelector("output")?.textContent;
}

async function render(context: MountContext, node = <Copy keys={[]} />) {
  await act(async () =>
    root.render(
      <ShellProvider context={context}>
        <I18nProvider>{node}</I18nProvider>
      </ShellProvider>,
    ),
  );
}

it("loads every message of the Studio catalog under the product's own namespace", async () => {
  expect(manifest.name).toBe("motion");
  const keys = ["admin", "Open Motion Editor", "Asset restored"];
  await render(fakeShell("zh-CN").context(), <Copy keys={keys} />);
  const texts = [...container.querySelectorAll("p")].map((node) => node.textContent);
  expect(texts).toEqual(keys.map((key) => translate("zh-CN", key)));
  for (const [index, key] of keys.entries()) expect(texts[index]).not.toBe(key);
});

it("takes the language only from the mount context and i18n@1", async () => {
  safeLocalStorage()!.setItem("motion.studio.locale", "ja");
  vi.spyOn(navigator, "language", "get").mockReturnValue("de");
  const lang = document.documentElement.lang;
  const shell = fakeShell("ko");
  await render(shell.context());
  expect(shown()).toBe("ko");

  await act(async () => void shell.emit("i18n@1", "localeChanged", { locale: "fr" }));
  expect(shown()).toBe("fr");

  await render(
    shell.context(),
    <>
      <Copy keys={[]} />
      <Switch to="es" />
    </>,
  );
  await choose();
  expect(shell.state.locale).toBe("es");
  expect(shown()).toBe("es");
  expect(document.documentElement.lang).toBe(lang);
  expect(safeLocalStorage()!.getItem("motion.studio.locale")).toBe("ja");
  safeLocalStorage()!.removeItem("motion.studio.locale");
});

it("sets the page title only through chrome@1", async () => {
  const shell = fakeShell("en");
  const title = document.title;
  function Page() {
    useRouteDocumentTitle("Connect Agent — OpenDesign");
    return null;
  }
  await render(shell.context(), <Page />);
  expect(shell.state.title).toBe("Connect Agent — OpenDesign");
  expect(document.title).toBe(title);
  await act(async () => root.render(<ShellProvider context={shell.context()} />));
  expect(shell.state.title).toBeNull();
  expect(document.title).toBe(title);
});

function trackTitles(shell: FakeHost) {
  const titles: unknown[] = [];
  const context = shell.context();
  const bridge: MountContext["bridge"] = {
    ...context.bridge,
    invoke: (capability, method, params, options) => {
      if (method === "setTitle") titles.push((params as { title: unknown }).title);
      return context.bridge.invoke(capability, method, params, options);
    },
  };
  return { titles, context: { ...context, bridge } };
}

it("loads the messages of a newly selected locale once", async () => {
  messages.resetLoadedLocalesForTest();
  const load = vi.spyOn(messages, "ensureLocaleLoaded");
  await render(
    fakeShell("en").context(),
    <>
      <Copy keys={[]} />
      <Switch to="ja" />
    </>,
  );
  load.mockClear();
  await choose();
  await vi.waitFor(() => expect(shown()).toBe("ja"));
  expect(load.mock.calls.filter(([locale]) => locale === "ja")).toHaveLength(1);
});

// Fails until the SDK provider reads getLocale() before its first paint instead of ctx.locale.
it.fails("never paints a language the shell has already left", async () => {
  const shell = fakeShell("en");
  const context = shell.context();
  shell.state.locale = "zh-CN";
  const painted: string[] = [];
  function Paint() {
    painted.push(useI18n().locale);
    return null;
  }
  await render(context, <Paint />);
  expect(painted).not.toContain("en");
});

it("does no work after unmount when a locale load finishes late", async () => {
  messages.resetLoadedLocalesForTest();
  const pending = Promise.withResolvers<void>();
  vi.spyOn(messages, "ensureLocaleLoaded").mockReturnValue(pending.promise);
  const shell = fakeShell("en");
  let renders = 0;
  function Count() {
    renders++;
    useI18n();
    return null;
  }
  await render(shell.context(), <Count />);
  await act(async () => void shell.emit("i18n@1", "localeChanged", { locale: "ja" }));
  await act(async () => root.unmount());
  const before = { renders, calls: shell.calls.length };
  await act(async () => {
    pending.resolve();
    shell.emit("i18n@1", "localeChanged", { locale: "de" });
  });
  expect({ renders, calls: shell.calls.length }).toEqual(before);
  expect(shell.activeSubscriptions()).toBe(0);
  root = createRoot(container);
});

it("sends one setTitle per title change under StrictMode", async () => {
  const { titles, context } = trackTitles(fakeShell("en"));
  function Page({ title }: { title: string }) {
    useRouteDocumentTitle(title);
    return null;
  }
  const page = (title: string) => (
    <StrictMode>
      <ShellProvider context={context}>
        <Page title={title} />
      </ShellProvider>
    </StrictMode>
  );
  await act(async () => root.render(page("Explore")));
  await act(async () => root.render(page("Skills")));
  expect(titles).toEqual(["Explore", "Skills"]);
});

// Fail until the SDK compares scripts (Intl.Locale#maximize) before falling back by language.
for (const locale of ["zh-Hant", "zh-HK", "zh-TW"]) {
  it.fails(`does not show Simplified Chinese for the ${locale} shell locale`, async () => {
    await render(fakeShell(locale).context());
    expect(shown()).not.toBe("zh-CN");
  });
}
