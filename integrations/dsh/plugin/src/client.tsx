import { IconGlyph } from "../../../../packages/design-system/react/IconGlyph";
import { useHostTheme } from "./theme";
import React, { useEffect, useState } from "react";
import { registerEditingWorkspace } from "./editing";
import { studio, configureStudio, studioAssetUrl } from "./studio";
import { useDashboardList } from "./useDashboardList";
import { OPENMOTION_TEMPLATE_ACTION } from "./templateRecommendationAction";
import { TemplateRecommendationCard } from "./TemplateRecommendationCard";
import { ProjectManager, type ProjectSummary } from "./ProjectManager";
import { UI_LOCALE_NAMESPACE, UI_MESSAGES } from "./i18n";
import { attachHostLocale, tNow, useUiLanguage, useUiT } from "./uiLocale";
import { installDshGoSurfaceSignal, dshGoSurfaceEnabled } from "./surface";
import {
  consumeMainView,
  hasMainViewListener,
  requestMainView,
  subscribeMainView,
  type MainViewRequest,
  type OpenProjectResult,
} from "./mainView";

const selectedKey = "openmotion-dsh-project";
type Page = "home" | "templates" | "brands" | "assets";

function libraryUrl(page: Page, templateId: string | null): string {
  if (page === "templates")
    return (
      studio +
      "/?hostChrome=1&templates=1" +
      (templateId ? "&template=" + encodeURIComponent(templateId) : "")
    );
  return (
    studio +
    "/?hostChrome=1&page=" +
    (page === "brands" ? "brand-kit" : "assets")
  );
}
type Project = ProjectSummary;
type Template = {
  id: string;
  title: string;
  description?: string;
  posterUrl?: string;
  previewUrl?: string;
  duration?: number;
  brand?: string;
  hasHtmlProject?: boolean;
  editable?: boolean;
};
function Icon({ name = "play", size = 18 }: { name?: string; size?: number }) {
  const ids: Record<string, string> = {
    play: "ri-play-fill",
    arrow: "ri-arrow-right-line",
    grid: "ri-layout-grid-line",
    plus: "ri-add-line",
  };
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="currentColor"
      aria-hidden="true"
    >
      <IconGlyph id={ids[name] || ids.play} />
    </svg>
  );
}
const Mark = () => (
  <img
    alt=""
    src={studio + "/design-system/brand/favicon.svg"}
    width="24"
    height="24"
  />
);

function serviceOf(ctx: any, name: string): any {
  try {
    const value = ctx?.[name];
    if (value !== undefined) return value;
  } catch { /* service access can throw before injection in older hosts */ }
  try {
    return typeof ctx?.get === "function" ? ctx.get(name) : undefined;
  } catch { return undefined; }
}

function selectMainPanel(ctx: any): boolean {
  const layout = serviceOf(ctx, "layout");
  if (!layout || typeof layout.selectPanel !== "function") return false;
  try {
    layout.selectPanel("openmotion");
    return true;
  } catch (error) {
    console.error("[openmotion-dsh] main panel switch failed", error);
    return false;
  }
}

function openInMain(ctx: any, request: MainViewRequest): boolean {
  requestMainView(request);
  return selectMainPanel(ctx) || hasMainViewListener();
}

function openStandalone(url: string): boolean {
  try {
    if (typeof window !== "undefined" && typeof window.open === "function") {
      window.open(url, "_blank", "noopener,noreferrer");
      return true;
    }
  } catch (error) {
    console.error("[openmotion-dsh] standalone window failed", error);
  }
  return false;
}

function standaloneStudioUrl(projectId: string): string {
  return studio + "/?hostChrome=1#project/" + encodeURIComponent(projectId);
}

function standaloneLibraryUrl(): string {
  return studio + "/?hostChrome=1&templates=1";
}

export function registerTemplateRecommendationBody(ctx: any): void {
  if (!ctx.actionCards?.register) return;
  ctx.effect(() => ctx.locale?.register("openmotionTemplateRecommendations", {
    en: {},
    zh: {},
    "zh-hant": {},
    ja: {},
    ko: {},
    fr: {},
    es: {},
    de: {},
    ru: {},
    pt: {},
    it: {},
  }));
  ctx.effect(() => ctx.actionCards.register({
    action: OPENMOTION_TEMPLATE_ACTION,
    locale: "openmotionTemplateRecommendations",
    Body: function RecommendationBody(props: React.ComponentProps<typeof TemplateRecommendationCard>) {
      const [libraryOpened, setLibraryOpened] = useState(false);
      useEffect(() => {
        if (!props.proposal.details.onboarding) return;
        const ready = () => setLibraryOpened(true);
        window.addEventListener("openmotion:library-ready", ready);
        // Open the library in the current conversation's native right-hand pane.
        // This is browsing, so do not select or create a project.
        const cardId = props.proposal.cardId;
        const key = cardId ? "omd-onboarding:" + cardId : undefined;
        if (!key || localStorage.getItem(key) !== "requested") {
          const sidebarRight = serviceOf(ctx, "sidebarRight");
          let opened = false;
          if (sidebarRight && typeof sidebarRight.openTab === "function") {
            try {
              sidebarRight.openTab("openmotion-studio", { params: { page: "templates" } });
              const sessionId = sidebarRight.mounted && typeof sidebarRight.mounted.getSnapshot === "function"
                ? sidebarRight.mounted.getSnapshot()
                : undefined;
              if (sessionId) localStorage.setItem("omd-session-page:" + sessionId, "templates");
              opened = true;
            } catch (error) {
              console.error("[openmotion-dsh] template library tab failed", error);
            }
          }
          if (!opened) opened = openInMain(ctx, { kind: "templates" });
          if (!opened) opened = openStandalone(standaloneLibraryUrl());
          if (key) localStorage.setItem(key, "requested");
        }
        return () => window.removeEventListener("openmotion:library-ready", ready);
      }, [props.proposal.cardId, props.proposal.details.onboarding]);
      return <TemplateRecommendationCard {...props} proposal={{ ...props.proposal,
        details: { ...props.proposal.details, libraryOpened } }} />;
    },
  }), "openmotion-dsh: template recommendation body");
}

export function Dashboard({
  begin,
  openConversation,
  openProject,
}: {
  begin: (prompt: string) => boolean | void;
  openConversation: () => boolean | void;
  openProject: (id: string) => OpenProjectResult | void;
}) {
  const theme = useHostTheme();
  const t = useUiT();
  const language = useUiLanguage();
  const [page, setPage] = useState<Page>("home"),
    [templateId, setTemplateId] = useState<string | null>(null),
    [project, setProject] = useState(
      localStorage.getItem(selectedKey) || "project",
    );
  const [prompt, setPrompt] = useState("");
  const [managerOpen, setManagerOpen] = useState(false);
  const [inlineStudio, setInlineStudio] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const pageNames: Record<Page, string> = {
    home: t("page.workspace"),
    templates: t("page.templates"),
    brands: t("page.brands"),
    assets: t("page.assets"),
  };
  const catalogUrl =
    "/openmotion-dsh/data/api/template-catalog?limit=6&locale=" +
    encodeURIComponent(language) +
    "&covered=true";
  const { items: projects, loading: projectsLoading, error: projectsError, reload: loadProjects } = useDashboardList<Project>(
    "/openmotion-dsh/data/motion-api/projects", "projects", t("error.projects"), "trashedProjects",
  );
  const { items: templates, loading: templatesLoading, error: templatesError, reload: loadTemplates } = useDashboardList<Template>(
    catalogUrl, "items", t("error.templates"),
  );
  useEffect(() => {
    const applyRequest = () => {
      const request = consumeMainView();
      if (!request) return;
      if (request.kind === "studio") {
        setPage("home");
        setInlineStudio(request.projectId);
      } else {
        setTemplateId(null);
        setInlineStudio(null);
        setPage("templates");
      }
    };
    applyRequest();
    return subscribeMainView(applyRequest);
  }, []);
  const choose = (id: string) => {
    localStorage.setItem(selectedKey, id);
    setProject(id);
    setNotice(null);
    const result = openProject(id);
    if (result === "inline") {
      setPage("home");
      setInlineStudio(id);
    } else if (result === "unavailable") {
      setNotice(t("notice.studioUnavailable"));
    }
  };
  useEffect(() => {
    if (projectsLoading) return;
    const active = projects.filter((p) => !p.trashedAt);
    if (!active.length || active.some((p) => p.id === project)) return;
    const fallback = active[0].id;
    setProject(fallback);
    localStorage.setItem(selectedKey, fallback);
  }, [projects, projectsLoading, project]);
  const start = (text = prompt) => {
    const brief = text || t("prompt.default");
    const full =
      brief + "\n\n" + t("prompt.context", { title: current?.title || project, id: project });
    const started = begin(full);
    if (started === false) setNotice(t("notice.agentUnavailable"));
    return started;
  };
  const current = projects.find((p) => p.id === project && !p.trashedAt);
  return (
    <section className="omd" data-motion-ui data-theme={theme}>
      <header className="omd-top">
        <div className="omd-breadcrumb">
          <Mark />
          <strong>OpenMotion</strong>
          <span>/</span>
          <span>{inlineStudio ? t("nav.studio") : pageNames[page]}</span>
        </div>
        <div className="omd-top-right">
          <span className="ui-badge ui-badge--accent">
            <i className="omd-dot" /> {t("top.local")}
          </span>
          <button
            className="ui-button ui-button--ghost ui-button--sm"
            onClick={() => {
              const result = openConversation();
              if (result === false) setNotice(t("notice.agentUnavailable"));
            }}
          >
            {t("top.agentChat")} <Icon name="arrow" size={14} />
          </button>
        </div>
      </header>
      {notice && (
        <div className="omd-notice" role="alert">
          <span>{notice}</span>
          <button
            type="button"
            className="ui-button ui-button--ghost ui-button--sm"
            aria-label={t("common.dismiss")}
            onClick={() => setNotice(null)}
          >
            ×
          </button>
        </div>
      )}
      <nav className="omd-nav" aria-label={t("nav.aria")}>
        {[
          ["home", t("nav.overview")],
          ["studio", t("nav.studio")],
          ["templates", t("nav.templates")],
          ["brands", t("nav.brands")],
          ["assets", t("nav.assets")],
        ].map(([id, label]) => (
          <button
            key={id}
            aria-current={(inlineStudio && id === "studio") || page === id ? "page" : undefined}
            className={
              "ui-button ui-button--ghost " +
              ((inlineStudio && id === "studio") || page === id ? "omd-nav-active" : "")
            }
            onClick={() => {
              if (id === "studio") {
                choose(project);
                return;
              }
              setTemplateId(null);
              setInlineStudio(null);
              setPage(id as Page);
            }}
          >
            {label}
          </button>
        ))}
        <a
          className="omd-external"
          href={studio}
          target="_blank"
          rel="noreferrer"
        >
          {t("top.standalone")}
        </a>
      </nav>
      {inlineStudio ? (
        <div className="omd-embedded omd-inline-studio">
          <div className="omd-inline-bar">
            <button
              type="button"
              className="ui-button ui-button--ghost ui-button--sm"
              onClick={() => setInlineStudio(null)}
            >
              ← {t("studio.back")}
            </button>
            <span className="omd-inline-note">{t("studio.inlineNotice")}</span>
            <a
              className="omd-external omd-inline-external"
              href={standaloneStudioUrl(inlineStudio)}
              target="_blank"
              rel="noreferrer"
            >
              {t("studio.openStandalone")} ↗
            </a>
          </div>
          <iframe
            title={t("studio.frameTitle")}
            src={studio + "/?embed=1&hostChrome=1#project/" + encodeURIComponent(inlineStudio)}
            allow="clipboard-write; fullscreen"
          />
        </div>
      ) : page !== "home" ? (
        <div className="omd-embedded">
          <iframe
            title={t("embed.frameTitle", { page: pageNames[page] })}
            key={page}
            src={libraryUrl(page, templateId)}
            allow="clipboard-write; fullscreen"
            onLoad={() => {
              if (page === "templates") window.dispatchEvent(new Event("openmotion:library-ready"));
            }}
          />
        </div>
      ) : (
        <main className="omd-main">
          <div className="omd-kicker">{t("home.kicker")}</div>
          <div className="omd-heading">
            <div>
              <h1>{t("home.title")}</h1>
              <p>{t("home.subtitle")}</p>
            </div>
            <span className="omd-version">{t("home.version")}</span>
          </div>
          <form
            className="omd-compose"
            onSubmit={(e) => {
              e.preventDefault();
              start();
            }}
          >
            <label className="omd-sr" htmlFor="omd-prompt">
              {t("compose.label")}
            </label>
            <textarea
              id="omd-prompt"
              placeholder={t("compose.placeholder")}
              value={prompt}
              onChange={(e) => setPrompt(e.target.value)}
            />
            <div className="omd-compose-bottom">
              <span>{t("compose.flow")}</span>
              <button className="ui-button ui-button--primary" type="submit">
                {t("compose.submit")} <Icon name="arrow" size={16} />
              </button>
            </div>
          </form>
          <div className="omd-quick">
            {[t("quick.product"), t("quick.reference"), t("quick.template")].map((s) => (
              <button
                className="ui-button ui-button--ghost ui-button--sm"
                key={s}
                onClick={() => setPrompt(s)}
              >
                {s} <span>↗</span>
              </button>
            ))}
          </div>
          <section className="omd-section" aria-label={t("projects.aria")} aria-busy={projectsLoading}>
            <div className="omd-section-head">
              <h2>{t("projects.heading")}</h2>
              <div className="omd-list-actions">
                <button
                  className="ui-button ui-button--ghost ui-button--sm"
                  aria-haspopup="dialog"
                  onClick={() => setManagerOpen(true)}
                >
                  {t("projects.manage")}
                </button>
                <button
                  className="ui-button ui-button--ghost ui-button--sm"
                  onClick={loadProjects}
                  disabled={projectsLoading}
                >
                  {projectsLoading ? t("common.loading") : t("projects.refresh")}
                </button>
              </div>
            </div>
            {projectsError && (
              <div className="omd-error" role="alert">
                {projectsError}{" "}
                <button className="ui-button ui-button--sm" onClick={loadProjects}>
                  {t("error.retry")}
                </button>
              </div>
            )}
            <div className="omd-project-grid">
              {projectsLoading && projects.length === 0 && <>
                <span className="omd-sr" role="status">{t("status.loadingProjects")}</span>
                {Array.from({ length: 2 }, (_, index) => <div className="omd-project" aria-hidden="true" key={index}>
                  <div className="omd-project-art ui-skeleton" />
                  <div className="omd-project-meta"><span className="ui-skeleton omd-placeholder-line" /></div>
                </div>)}
              </>}
              {projects
                .filter((p) => !p.trashedAt)
                .map((p) => (
                  <button
                    className="omd-project"
                    key={p.id}
                    onClick={() => choose(p.id)}
                  >
                    <div className="omd-project-art">
                      <Mark />
                      <span>{t("projects.art")}</span>
                      <span className="omd-project-play">
                        <Icon />
                      </span>
                    </div>
                    <div className="omd-project-meta">
                      <div>
                        <strong>{p.title}</strong>
                        <small>{t("projects.local")}</small>
                      </div>
                      <Icon name="arrow" size={16} />
                    </div>
                  </button>
                ))}
              <button
                className="omd-new"
                onClick={() => start(t("prompt.newProject"))}
              >
                <Icon name="plus" size={24} />
                <strong>{t("projects.newTitle")}</strong>
                <small>{t("projects.newSubtitle")}</small>
              </button>
            </div>
          </section>
          <section className="omd-section" aria-label={t("templates.aria")} aria-busy={templatesLoading}>
            <div className="omd-section-head">
              <div>
                <h2>{t("templates.heading")}</h2>
                <p>{t("templates.subtitle")}</p>
              </div>
              <div className="omd-list-actions">
                <button className="ui-button ui-button--ghost ui-button--sm" onClick={loadTemplates} disabled={templatesLoading}>
                  {templatesLoading ? t("common.loading") : t("templates.refresh")}
                </button>
                <button className="ui-button ui-button--ghost ui-button--sm" onClick={() => { setInlineStudio(null); setPage("templates"); }}>
                  {t("templates.explore")} <Icon name="arrow" size={14} />
                </button>
              </div>
            </div>
            {templatesError && <div className="omd-error" role="alert">
              {templatesError}{" "}
              <button className="ui-button ui-button--sm" onClick={loadTemplates}>{t("error.retry")}</button>
            </div>}
            <div className="omd-template-grid">
              {templatesLoading && templates.length === 0 && <>
                <span className="omd-sr" role="status">{t("status.loadingTemplates")}</span>
                {Array.from({ length: 6 }, (_, index) => <div className="omd-template" aria-hidden="true" key={index}>
                  <div className="omd-template-art ui-skeleton" />
                  <div className="omd-template-meta"><span className="ui-skeleton omd-placeholder-line" /></div>
                </div>)}
              </>}
              {templates.map((tpl) => (
                <button
                  className="omd-template"
                  key={tpl.id}
                  onClick={() => {
                    setTemplateId(tpl.id);
                    setInlineStudio(null);
                    setPage("templates");
                  }}
                >
                  <div className="omd-template-art">
                    <img src={studioAssetUrl(tpl.posterUrl)} alt="" loading="eager" />
                    {tpl.duration != null && Number.isFinite(tpl.duration) && <span className="omd-duration">
                      {Math.round(tpl.duration)}s
                    </span>}
                    <span className="omd-template-play">
                      <Icon size={22} />
                    </span>
                  </div>
                  <div className="omd-template-meta">
                    <strong>{tpl.title}</strong>
                    <span>
                      {tpl.hasHtmlProject
                        ? t("templates.editable")
                        : t("templates.reference")}
                    </span>
                  </div>
                </button>
              ))}
            </div>
          </section>
          <footer className="omd-foot">
            <span>{t("footer.left")}</span>
            <span>{t("footer.right")}</span>
          </footer>
        </main>
      )}
      {managerOpen && (
        <ProjectManager
          projects={projects}
          loading={projectsLoading}
          currentProjectId={project}
          onClose={() => setManagerOpen(false)}
          onOpen={choose}
          reload={loadProjects}
        />
      )}
    </section>
  );
}
async function loadStylesheet(href: string, seen = new Set<string>()): Promise<string> {
  const url = new URL(href, window.location.href);
  if (seen.has(url.href)) return "";
  seen.add(url.href);
  const response = await fetch(url);
  if (!response.ok) throw new Error("OpenMotion stylesheet unavailable: " + href);
  const text = await response.text();
  const imports = /@import\s+(?:url\(\s*)?(['"])([^'"]+)\1\s*\)?\s*;/g;
  const references = [...text.matchAll(imports)].map((match) => match[2]);
  let prefix = "";
  for (const reference of references) prefix += await loadStylesheet(new URL(reference, url).href, seen);
  const body = text.replace(imports, "").replace(
    /url\(\s*(['"]?)([^'")]+)\1\s*\)/g,
    (all, _quote, reference) => {
      if (/^(?:data:|blob:|https?:|\/|#)/.test(reference)) return all;
      const resolved = new URL(reference, url);
      return `url("${resolved.pathname}${resolved.search}")`;
    },
  );
  return prefix + body;
}
async function loadWorkspaceStylesheet(href: string): Promise<string> {
  try {
    return await loadStylesheet(href);
  } catch {
    // A stylesheet the host cannot serve must not prevent the workspace from
    // registering; the dashboard keeps its own loading and recovery states.
    return "";
  }
}
export const inject = [
  "slots",
  "layout",
  "uiWorkspace",
  "sidebarRight",
  "sidebarRightTabs",
  "actionCards",
  "locale",
];
export async function apply(ctx: any) {
  installDshGoSurfaceSignal();
  const response = await fetch("/openmotion-dsh/status");
  if (!response.ok)
    throw new Error(
      "OpenMotion host connection is unavailable. Restart DSH and inspect its log.",
    );
  configureStudio((await response.json()).studioUrl);
  const localeService = serviceOf(ctx, "locale");
  let disposeDictionaries: unknown;
  try {
    if (localeService && typeof localeService.register === "function") {
      disposeDictionaries = localeService.register(UI_LOCALE_NAMESPACE, UI_MESSAGES);
    }
  } catch (error) {
    console.warn("[openmotion-dsh] locale dictionaries could not be registered", error);
  }
  if (typeof disposeDictionaries === "function" || (disposeDictionaries && typeof (disposeDictionaries as { dispose?: unknown }).dispose === "function")) {
    ctx.effect(() => disposeDictionaries, "openmotion-dsh: locale dictionaries");
  }
  ctx.effect(() => attachHostLocale(localeService), "openmotion-dsh: host locale");
  registerTemplateRecommendationBody(ctx);
  // DSH's Web shell restricts style-src, so install CSS as inline style
  // elements instead of external stylesheet links; @import and relative
  // font URLs are resolved through the same-origin plugin routes first.
  const styles = await Promise.all([
    "/openmotion-dsh/design-system/ui.css",
    "/openmotion-dsh/design-system/studio/feedback.css",
    "/openmotion-dsh/style.css",
  ].map(loadWorkspaceStylesheet));
  const nodes = styles.map((css) => {
    const style = document.createElement("style");
    style.dataset.openmotion = "";
    style.textContent = css;
    document.head.append(style);
    return style;
  });
  ctx.effect(() => () => nodes.forEach((node) => node.remove()));
  const begin = (prompt: string): boolean => {
    const uiWorkspace = serviceOf(ctx, "uiWorkspace");
    if (!uiWorkspace || typeof uiWorkspace.startSession !== "function") return false;
    try {
      uiWorkspace.startSession(undefined, {
        prompt,
        whenDraftExists: "keep",
      });
      return true;
    } catch (error) {
      console.error("[openmotion-dsh] could not start an agent session", error);
      return false;
    }
  };
  const openConversation = (): boolean => {
    const layout = serviceOf(ctx, "layout");
    if (!layout || typeof layout.selectPanel !== "function") return false;
    try {
      layout.selectPanel(null);
      return true;
    } catch (error) {
      console.error("[openmotion-dsh] could not switch to the conversation", error);
      return false;
    }
  };

  /** Open Studio in the right sidebar when available; never wait forever. */
  function openProject(projectId: string): OpenProjectResult {
    const go = dshGoSurfaceEnabled();
    const sidebarRight = serviceOf(ctx, "sidebarRight");
    if (!go && sidebarRight && typeof sidebarRight.openTab === "function") {
      const mounted = sidebarRight.mounted;
      const uiWorkspace = serviceOf(ctx, "uiWorkspace");
      try {
        const layout = serviceOf(ctx, "layout");
        if (layout && typeof layout.selectPanel === "function") layout.selectPanel(null);
      } catch (error) {
        console.error("[openmotion-dsh] could not return to the conversation", error);
      }
      const openTab = (sessionId: string | undefined): boolean => {
        try {
          if (sessionId !== undefined) localStorage.setItem("omd-session:" + sessionId, projectId);
          sidebarRight.openTab("openmotion-studio", { params: { projectId } });
          return true;
        } catch (error) {
          console.error("[openmotion-dsh] right sidebar tab failed", error);
          return false;
        }
      };
      const hasMounted = mounted && typeof mounted.getSnapshot === "function";
      const sessionId = hasMounted ? mounted.getSnapshot() : undefined;
      if (sessionId !== undefined && openTab(sessionId)) return "sidebar";
      // A fresh profile has no session seat yet. Wait for the host to create
      // one, but bound the wait so a Go/headless host without session seats
      // falls back to the main panel instead of hanging the button forever.
      if (hasMounted && typeof mounted.subscribe === "function" && uiWorkspace && typeof uiWorkspace.startSession === "function") {
        let settled = false;
        let timer: ReturnType<typeof setTimeout> | undefined;
        let unsubscribe: (() => void) | undefined;
        const detach = () => {
          if (timer !== undefined) clearTimeout(timer);
          timer = undefined;
          try { if (typeof unsubscribe === "function") unsubscribe(); } catch { /* already gone */ }
          unsubscribe = undefined;
        };
        const fallbackInline = () => {
          if (settled) return;
          settled = true;
          detach();
          openInMain(ctx, { kind: "studio", projectId });
        };
        try {
          unsubscribe = mounted.subscribe(() => {
            if (settled) return;
            try {
              const currentSession = mounted.getSnapshot();
              if (currentSession === undefined) return;
              if (openTab(currentSession)) { settled = true; detach(); }
            } catch (error) {
              console.error("[openmotion-dsh] session wait failed", error);
              fallbackInline();
            }
          });
          timer = setTimeout(fallbackInline, 1500);
          uiWorkspace.startSession();
          return "sidebar";
        } catch (error) {
          console.error("[openmotion-dsh] could not start a session for Studio", error);
          fallbackInline();
        }
      }
    }
    if (openInMain(ctx, { kind: "studio", projectId })) return "inline";
    if (openStandalone(standaloneStudioUrl(projectId))) return "window";
    return "unavailable";
  }

  function openStudioFromSession(sessionId: string): OpenProjectResult {
    const key = "omd-session:" + sessionId;
    const project = localStorage.getItem(key) || localStorage.getItem(selectedKey) || "project";
    localStorage.setItem(key, project);
    const templatesPage = localStorage.getItem("omd-session-page:" + sessionId) === "templates";
    const go = dshGoSurfaceEnabled();
    const sidebarRight = serviceOf(ctx, "sidebarRight");
    if (!go && sidebarRight && typeof sidebarRight.openTab === "function") {
      try {
        sidebarRight.openTab(
          "openmotion-studio",
          templatesPage ? { params: { page: "templates" } } : { params: { projectId: project } },
        );
        return "sidebar";
      } catch (error) {
        console.error("[openmotion-dsh] right sidebar tab failed", error);
      }
    }
    if (openInMain(ctx, templatesPage ? { kind: "templates" } : { kind: "studio", projectId: project })) return "inline";
    if (openStandalone(templatesPage ? standaloneLibraryUrl() : standaloneStudioUrl(project))) return "window";
    return "unavailable";
  }

  ctx.slots.inject("main", () =>
    ctx.slots.register(
      {
        name: "main",
        key: "openmotion",
        inject: () => ({ begin, openConversation, openProject }),
      },
      Dashboard,
    ),
  );
  ctx.slots.inject("sidebar.panellist", () =>
    ctx.slots.register(
      {
        name: "sidebar.panellist",
        id: "openmotion",
        order: -100,
        label: "OpenMotion",
      },
      () => <Mark />,
    ),
  );
  const sidebarRightTabs = serviceOf(ctx, "sidebarRightTabs");
  if (sidebarRightTabs && typeof sidebarRightTabs.register === "function") {
    ctx.effect(() =>
      sidebarRightTabs.register({
        id: "openmotion.studio",
        kind: "openmotion-studio",
        title: () => "OpenMotion",
        guide: [
          {
            id: "studio",
            order: -20,
            title: () => "OpenMotion",
            description: () => tNow("tabs.description"),
          },
        ],
      }),
    );
  }
  registerEditingWorkspace(ctx);
  const studioActions = (sessionId: string) => ({
    openStudio: () => openStudioFromSession(sessionId),
  });
  const StudioAction = ({ openStudio }: { openStudio: () => OpenProjectResult }) => {
    const t = useUiT();
    const [failed, setFailed] = useState(false);
    return (
      <span data-motion-ui data-theme={useHostTheme()} className="omd-studio-action">
        <button
          className="ui-button ui-button--ghost ui-button--sm"
          onClick={() => setFailed(openStudio() === "unavailable")}
          title={t("top.openStudioTitle")}
        >
          <Icon size={15} /> OpenMotion
        </button>
        {failed && <span className="omd-studio-action-error" role="alert">{t("notice.studioUnavailable")}</span>}
      </span>
    );
  };
  for (const slot of ["conversation.session.header.actions"])
    ctx.slots.inject(slot, () =>
      ctx.slots.register(
        { name: slot, id: "openmotion-studio", inject: studioActions },
        StudioAction,
      ),
    );
}
