import { useGuestSignIn, useShellChrome } from "../shell/chromeActions";
import { createContext, useContext, type ComponentProps, type RefObject } from "react";
import { Button } from "open-design-ui/button";
import { IconButton } from "open-design-ui/icon-button";
import { DisclosureRow } from "../../../../packages/design-system/react/DisclosureRow";
import { FieldInput } from "../../components/ui/FormField";
import { Skeleton } from "../../components/ui/Skeleton";
import { Tooltip } from "../../components/ui/Tooltip";
import { RemixIcon } from "../../icons/RemixIcons";
import { useOptionalWorkspaceChrome, useWorkspaceChrome } from "../runtime/WorkspaceChromeContext";
import { useI18n } from "@/shell/i18n";
import { preloadWorkspacePage } from "../router/lazyPages";
import { trackMotion } from "@/shell/tracking";
import { searchStarted, trackStudioClick } from "../editorTracking";
import { MotionIcon } from "../icons";
import { ProjectArchiveMenu, type ProjectArchiveActions } from "../ProjectArchives";
import type { SettingsSection } from "./workspacePageRouting";
import { WorkspaceProjectsButton } from "./WorkspaceProjectsButton";

type ProjectNavigation = {
  applicationRef: RefObject<HTMLDivElement | null>;
  narrow: boolean;
  sidebar: Omit<ComponentProps<typeof WorkspaceSidebar>, "close" | "expand" | "onNavigate">;
};

export const WorkspaceProjectNavigationContext = createContext<ProjectNavigation | null>(null);

export function WorkspaceProjectNavigation() {
  const navigation = useContext(WorkspaceProjectNavigationContext);
  const chrome = useOptionalWorkspaceChrome();
  if (!navigation || !chrome) return null;
  const { sidebarOpen, toggleSidebar } = chrome;
  const { applicationRef, narrow, sidebar } = navigation;
  return (
    <span className="motion-project-navigation-trigger" hidden={sidebarOpen && !narrow}>
      <WorkspaceProjectsButton
        applicationRef={applicationRef}
        expanded={sidebarOpen}
        previewEnabled={!narrow && !sidebarOpen}
        onToggle={toggleSidebar}
      >
        {(close) => (
          <WorkspaceSidebar
            {...sidebar}
            close={close}
            expand={() => {
              close();
              toggleSidebar();
            }}
            onNavigate={close}
          />
        )}
      </WorkspaceProjectsButton>
    </span>
  );
}

export function WorkspaceSidebar({
  archives,
  currentId,
  close,
  expand,
  query,
  setQuery,
  onNavigate,
  openSettings,
  openTemplates,
  portalContainer,
}: {
  archives: ProjectArchiveActions;
  currentId?: string;
  close: () => void;
  expand?: () => void;
  query: string;
  setQuery: (query: string) => void;
  onNavigate?: () => void;
  openSettings: (section: SettingsSection) => void;
  openTemplates: (trigger?: HTMLElement) => void;
  portalContainer?: RefObject<HTMLDivElement | null>;
}) {
  const { t } = useI18n();
  const { workspace, switchingDisabled, guestMode } = useWorkspaceChrome();
  const signInAsGuest = useGuestSignIn();
  const chrome = useShellChrome();
  const projects = workspace.projects;
  const filtered = projects.filter((project) =>
    project.title.toLocaleLowerCase().includes(query.toLocaleLowerCase()),
  );
  const loadingProjects =
    !guestMode && !workspace.status && !workspace.error && projects.length === 0;
  const renderUtilityAction = (label: string, icon: string, section: SettingsSection) => (
    <Tooltip label={t(label)} side="top">
      <IconButton
        variant="ghost"
        className="motion-icon-button"
        aria-label={t(label)}
        onPointerEnter={() => preloadWorkspacePage("settings")}
        onFocus={() => preloadWorkspacePage("settings")}
        onClick={() => {
          close();
          openSettings(section);
        }}
        icon={<RemixIcon name={icon} size={18} />}
      />
    </Tooltip>
  );
  return (
    <aside className="motion-sidebar" aria-label={t("Workspace navigation")}>
      <div className="motion-sidebar-brand">
        <strong className="om-subtitle">{t("Workspace")}</strong>
        {/* Collapsing the docked navigation toggles it back with the workspace menu button, so this icon-only control keeps a state-aware tooltip in both states. */}
        <Tooltip label={t(expand ? "Open project list" : "Close project list")} wrap>
          <IconButton
            variant="ghost"
            type="button"
            className="motion-icon-button"
            onClick={expand ?? close}
            aria-expanded={!expand}
            aria-controls="om-project-navigation"
            aria-label={t(expand ? "Open project list" : "Close project list")}
            icon={<MotionIcon name="sidebar" size={16} />}
          />
        </Tooltip>
      </div>
      <div className="motion-session-heading">
        <span>{t("Projects")}</span>
        <div className="motion-session-heading-actions">
          <Tooltip label={t(archives.busy === "import" ? "Importing…" : "Import projects")}>
            <IconButton
              variant="ghost"
              type="button"
              className="motion-icon-button"
              disabled={archives.locked}
              onClick={archives.chooseImport}
              aria-label={t(archives.busy === "import" ? "Importing…" : "Import projects")}
              icon={<RemixIcon name="upload-2-line" size={16} />}
            />
          </Tooltip>
          <Tooltip label={t("New project")}>
            <IconButton
              variant="ghost"
              type="button"
              className="motion-icon-button"
              aria-label={t("New project")}
              disabled={switchingDisabled}
              onClick={(event) => {
                void trackMotion("ui_click", {
                  page_name: "studio",
                  area: "workspace",
                  element: "new_creation",
                  interaction_method: event.detail === 0 ? "keyboard" : "pointer",
                });
                if (guestMode) {
                  void signInAsGuest({ action: "create_project" });
                } else {
                  void workspace.create();
                }
                onNavigate?.();
              }}
              icon={<MotionIcon name="plus-thin" size={20} />}
            />
          </Tooltip>
        </div>
      </div>
      <label data-form-field="regular" className="motion-session-search">
        <MotionIcon name="search" />
        <FieldInput
          appearance="embedded"
          type="search"
          value={query}
          onChange={(event) => {
            if (searchStarted(query, event.target.value))
              trackStudioClick("project_drawer", "project_search", currentId);
            setQuery(event.target.value);
          }}
          placeholder={t("Search projects…")}
          aria-label={t("Search projects")}
        />
      </label>
      <nav
        className="motion-session-list"
        aria-label={t("Project list")}
        aria-busy={loadingProjects}
      >
        {loadingProjects &&
          ["75%", "55%", "65%"].map((width) => (
            <div
              key={width}
              className="motion-session pointer-events-none"
              data-testid="project-list-skeleton"
              aria-hidden="true"
            >
              <Skeleton className="h-4" style={{ width }} />
            </div>
          ))}
        {guestMode && !filtered.length && (
          <div className="motion-session-empty" data-testid="project-list-guest">
            <p>{t("Sign in with OpenDesign to view your projects.")}</p>
            {chrome && (
              <Button
                variant="ghost"
                type="button"
                className="om-button h-auto"
                data-primary
                onClick={() => {
                  void signInAsGuest({ action: "open_editor" });
                  onNavigate?.();
                }}
              >
                {t("Sign in with OpenDesign")}
              </Button>
            )}
          </div>
        )}
        {workspace.status && !filtered.length && (
          <p className="motion-session-empty">
            {t(
              query ? "No matching projects" : "Create a project with your Agent to start editing.",
            )}
          </p>
        )}
        {filtered.map((project) => (
          <DisclosureRow
            key={project.id}
            className="om-project-sidebar-row"
            active={currentId === project.id}
            action={
              <ProjectArchiveMenu
                projectId={project.id}
                title={project.title}
                archives={archives}
                container={portalContainer}
              />
            }
          >
            <Tooltip label={project.title} wrap>
              <Button
                variant="plain"
                aria-label={project.title}
                className="motion-session om-disclosure-row-label"
                aria-current={currentId === project.id ? "page" : undefined}
                disabled={switchingDisabled}
                onClick={(event) => {
                  if (project.id === currentId) return;
                  void trackMotion("ui_click", {
                    page_name: "studio",
                    area: "workspace",
                    element: "open_project",
                    interaction_method: event.detail === 0 ? "keyboard" : "pointer",
                  });
                  void workspace.open("projects", project.id);
                  onNavigate?.();
                }}
              >
                <span className="motion-session-dot" aria-hidden="true" />
                <span>
                  <strong>{project.title}</strong>
                </span>
              </Button>
            </Tooltip>
          </DisclosureRow>
        ))}
      </nav>
      <div className="motion-sidebar-footer">
        <div className="motion-sidebar-footer-actions">
          <Button
            variant="plain"
            type="button"
            className="om-nav-item"
            onClick={(event) => {
              openTemplates(event.currentTarget);
              onNavigate?.();
            }}
          >
            <RemixIcon name="movie-line" size={18} />
            {t("Motion templates")}
          </Button>
          <Button
            variant="plain"
            className="om-nav-item"
            type="button"
            aria-expanded={archives.open}
            data-active={archives.open || undefined}
            onClick={archives.showManager}
          >
            <RemixIcon name="folder-open-line" size={18} />
            {t("All projects")}
          </Button>
        </div>
        <nav className="motion-sidebar-utilities" aria-label={t("Application navigation")}>
          {renderUtilityAction("Settings", "settings-3-line", "general")}
          {renderUtilityAction("Model gateway", "brain-line", "providers")}
          {renderUtilityAction("Help", "question-line", "help")}
        </nav>
      </div>
    </aside>
  );
}
