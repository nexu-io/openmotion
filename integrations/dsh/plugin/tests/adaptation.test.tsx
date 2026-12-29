import React, { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, describe, expect, it, vi } from "vitest";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";
import { apply, Dashboard } from "../src/client";
import { configureStudio } from "../src/studio";
import {
  attachHostLocale,
  resetUiLocale,
  setUiLanguage,
} from "../src/uiLocale";
import { resetMainView } from "../src/mainView";
import { dshGoSurfaceEnabled } from "../src/surface";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
const pluginRoot = join(dirname(fileURLToPath(import.meta.url)), "..");
let root: Root | undefined;
let container: HTMLDivElement | undefined;

afterEach(() => {
  if (root) act(() => root!.unmount());
  root = undefined;
  container?.remove();
  container = undefined;
  document.body.replaceChildren();
  document.head.replaceChildren();
  localStorage.clear();
  resetUiLocale("en");
  resetMainView();
  document.documentElement.removeAttribute("data-dsh-app-layout");
  document.documentElement.removeAttribute("data-dsh-go-island");
  try { delete (window as any).DshGoIsland; } catch { /* ignore */ }
  vi.unstubAllGlobals();
});

function installFetch(options: { projects?: any[]; templates?: any[] } = {}) {
  const calls: string[] = [];
  const mock = vi.fn(async (input: unknown) => {
    const url = String(input);
    calls.push(url);
    if (url.endsWith("/openmotion-dsh/status")) return Response.json({ studioUrl: "http://127.0.0.1:4173" });
    if (url.endsWith(".css")) return new Response("/* test css */", { status: 200 });
    if (url.includes("template-catalog")) return Response.json({ items: options.templates ?? [] });
    if (url.includes("/motion-api/projects")) return Response.json({ projects: options.projects ?? [{ id: "alpha", title: "Alpha" }] });
    return Response.json({});
  });
  vi.stubGlobal("fetch", mock);
  return { mock, calls };
}

async function flush() {
  await act(async () => { await new Promise(resolve => setTimeout(resolve, 0)); });
}

function mountDashboard(props: React.ComponentProps<typeof Dashboard>) {
  container = document.createElement("div");
  document.body.append(container);
  root = createRoot(container);
  act(() => root!.render(<Dashboard {...props} />));
}

function makeContext(overrides: Record<string, unknown> = {}) {
  const registrations = new Map<string, { descriptor: any; component: React.ComponentType<any> }>();
  const disposers: (() => void)[] = [];
  const ctx: any = {
    effect(fn: () => unknown) {
      const dispose = fn();
      if (typeof dispose === "function") disposers.push(dispose as () => void);
      return dispose;
    },
    slots: {
      inject(_name: string, callback: () => unknown) { return callback(); },
      register(descriptor: any, component: React.ComponentType<any>) {
        registrations.set(descriptor.name, { descriptor, component });
        return () => {};
      },
    },
    ...overrides,
  };
  return { ctx, registrations, disposers };
}

const wait = (ms: number) => new Promise(resolve => setTimeout(resolve, ms));

describe("OpenMotion DSH adaptation", () => {
  it("follows the host locale, re-renders the workspace, and fetches the catalog in the active language", async () => {
    let active = "zh";
    const listeners = new Set<() => void>();
    const service = {
      getSnapshot: () => ({ active }),
      subscribe: (fn: () => void) => { listeners.add(fn); return () => listeners.delete(fn); },
    };
    const dispose = attachHostLocale(service);
    const { calls } = installFetch({ projects: [], templates: [] });
    configureStudio("http://127.0.0.1:4173");
    mountDashboard({ begin: vi.fn(), openConversation: vi.fn(), openProject: vi.fn() });
    await flush();
    await flush();
    expect(document.body.textContent).toContain("管理项目");
    expect(document.body.textContent).not.toContain("Manage projects");
    expect(calls.some(url => url.includes("template-catalog") && url.includes("locale=zh"))).toBe(true);

    active = "en";
    await act(async () => { [...listeners].forEach(fn => fn()); await wait(0); });
    await flush();
    await flush();
    expect(document.body.textContent).toContain("Manage projects");
    expect(document.body.textContent).not.toContain("管理项目");
    expect(calls.some(url => url.includes("template-catalog") && url.includes("locale=en"))).toBe(true);
    dispose();
  });

  it("detects DSH Go surface signals and normalizes the island channel", () => {
    expect(dshGoSurfaceEnabled()).toBe(false);
    document.documentElement.setAttribute("data-dsh-app-layout", "drawer");
    expect(dshGoSurfaceEnabled()).toBe(true);
    document.documentElement.removeAttribute("data-dsh-app-layout");
    document.documentElement.setAttribute("data-dsh-go-island", "");
    expect(dshGoSurfaceEnabled()).toBe(true);
    document.documentElement.removeAttribute("data-dsh-go-island");
    (window as any).DshGoIsland = { open: true };
    expect(dshGoSurfaceEnabled()).toBe(true);
    expect(document.documentElement.getAttribute("data-dsh-go-island")).toBe("1");
  });

  it("on DSH Go with no right sidebar, opening a project renders Studio inline and never waits", async () => {
    document.documentElement.setAttribute("data-dsh-app-layout", "drawer");
    installFetch({ projects: [{ id: "alpha", title: "Alpha" }] });
    const selectPanel = vi.fn();
    const { ctx, registrations } = makeContext({ layout: { selectPanel } });
    await act(async () => { await apply(ctx); });
    const main = registrations.get("main");
    expect(main).toBeTruthy();
    mountDashboard(main!.descriptor.inject());
    await flush();
    await flush();
    const project = document.querySelector(".omd-project") as HTMLButtonElement;
    expect(project).toBeTruthy();
    await act(async () => { project.click(); });
    await flush();
    await flush();
    expect(selectPanel).toHaveBeenCalledWith("openmotion");
    const iframe = document.querySelector(".omd-inline-studio iframe") as HTMLIFrameElement | null;
    expect(iframe).not.toBeNull();
    expect(iframe!.getAttribute("src")).toContain("#project/alpha");
    expect(iframe!.getAttribute("title")).toBe("OpenMotion Studio");
    expect(document.querySelector(".omd-inline-note")?.textContent).toContain("right sidebar");
  });

  it("works without sidebarRight/sidebarRightTabs (non-Go host) and gives a visible notice when Agent chat is unavailable", async () => {
    installFetch({ projects: [{ id: "alpha", title: "Alpha" }] });
    const selectPanel = vi.fn();
    const { ctx, registrations } = makeContext({ layout: { selectPanel } });
    await expect(apply(ctx)).resolves.toBeUndefined();
    const main = registrations.get("main")!;
    mountDashboard(main.descriptor.inject());
    await flush();
    await flush();
    const form = document.querySelector(".omd-compose") as HTMLFormElement;
    await act(async () => {
      form.dispatchEvent(new Event("submit", { bubbles: true, cancelable: true }));
    });
    const notice = document.querySelector(".omd-notice") as HTMLElement | null;
    expect(notice).not.toBeNull();
    expect(notice!.textContent).toContain("Agent chat is unavailable");

    await act(async () => { (document.querySelector(".omd-project") as HTMLButtonElement).click(); });
    await flush();
    expect(document.querySelector(".omd-inline-studio iframe")).not.toBeNull();
    expect(selectPanel).toHaveBeenCalledWith("openmotion");
  });

  it("falls back to inline Studio after a bounded wait when the right sidebar never gets a session", async () => {
    installFetch({ projects: [{ id: "alpha", title: "Alpha" }] });
    const openTab = vi.fn();
    const mounted = { getSnapshot: () => undefined, subscribe: () => () => {} };
    const startSession = vi.fn();
    const selectPanel = vi.fn();
    const { ctx, registrations } = makeContext({
      sidebarRight: { openTab, mounted },
      uiWorkspace: { startSession },
      layout: { selectPanel },
    });
    await act(async () => { await apply(ctx); });
    mountDashboard(registrations.get("main")!.descriptor.inject());
    await flush();
    await flush();
    await act(async () => { (document.querySelector(".omd-project") as HTMLButtonElement).click(); });
    expect(startSession).toHaveBeenCalled();
    expect(document.querySelector(".omd-inline-studio")).toBeNull();
    await act(async () => { await wait(1750); });
    expect(document.querySelector(".omd-inline-studio iframe")).not.toBeNull();
    expect(selectPanel).toHaveBeenCalledWith("openmotion");
  }, 6000);

  it("keeps Agent chat / standalone links reachable at narrow widths and ships Go, touch and reduced-motion CSS", async () => {
    installFetch({ projects: [], templates: [] });
    configureStudio("http://127.0.0.1:4173");
    mountDashboard({ begin: vi.fn(), openConversation: vi.fn(), openProject: vi.fn() });
    await flush();
    expect(document.querySelector(".omd-top-right")?.textContent).toContain("Agent chat");
    const external = document.querySelector(".omd-external") as HTMLAnchorElement | null;
    expect(external).not.toBeNull();
    expect(external!.getAttribute("href")).toBe("http://127.0.0.1:4173");
    expect(document.querySelector(".omd-compose button[type=submit]")?.textContent).toContain("Create with agent");
    expect(document.querySelector("nav.omd-nav")?.textContent).toContain("Templates");

    const css = readFileSync(join(pluginRoot, "src/style.css"), "utf8");
    const start = css.indexOf("@media (max-width: 560px)");
    expect(start).toBeGreaterThan(-1);
    const end = css.indexOf("\n}", start);
    const narrow = css.slice(start, end + 2);
    expect(narrow).not.toMatch(/\.omd-top-right\s*\{[^}]*display:\s*none/);
    expect(narrow).not.toMatch(/\.omd-external\s*\{[^}]*display:\s*none/);
    expect(css).toContain("min-height: 44px");
    expect(css).toContain("env(safe-area-inset-bottom");
    expect(css).toContain("prefers-reduced-motion: reduce");
    expect(css).toContain(":root[data-dsh-app-layout]");
    expect(css).toContain(":root[data-dsh-go-island]");
  });

  it("switches the UI when setUiLanguage is called directly", async () => {
    installFetch({ projects: [], templates: [] });
    configureStudio("http://127.0.0.1:4173");
    mountDashboard({ begin: vi.fn(), openConversation: vi.fn(), openProject: vi.fn() });
    await flush();
    expect(document.body.textContent).toContain("Manage projects");
    await act(async () => { setUiLanguage("ja"); });
    expect(document.body.textContent).toContain("プロジェクトを管理");
    await act(async () => { setUiLanguage("en"); });
    expect(document.body.textContent).toContain("Manage projects");
  });
});
