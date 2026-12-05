import type { PreparedPreviewLease } from "../player/lib/previewLease";
import { EditorOpeningHeadContext, InitialPreviewLeaseContext } from "./StudioHost";
import { Button } from "open-design-ui/button";
import { Link } from "react-router";
import { useI18n } from "@/shell/i18n";
import { WorkspaceMenuButton, useWorkspaceChrome } from "./navigation/WorkspaceFrame";
import type { WorkspaceRoute } from "./workspaceRouting";
import { ArtifactViewer } from "./ArtifactViewer";
import { EditorOpeningGateHost } from "./editorOpeningGate";
import { RecoveryScreen } from "../components/RecoveryScreen";
import { RemixIcon } from "../icons/RemixIcons";
import { buildLoginUrl } from "@/shell/session";
import { isDesktopApp, startDesktopBrowserLogin } from "@/shell/host";

export type MotionRouteError =
  | { kind: "auth_required"; sessionExpired: boolean }
  | { kind: "auth_unavailable" }
  | { kind: "workspace_not_found" }
  | { kind: "generic"; message: string };

export function MotionEditorEntry({
  ready,
  previewScope,
  routeError,
  shellLoading,
  libraryOnly,
  settingsPage,
  retry,
}: {
  ready: WorkspaceRoute | null;
  previewScope: PreparedPreviewLease | undefined;
  routeError: MotionRouteError | null;
  shellLoading: boolean;
  libraryOnly: boolean;
  settingsPage: boolean;
  retry: () => void;
}) {
  const { t } = useI18n();
  return (
    <div className="motion-project-surface">
      <EditorOpeningGateHost
        shellLoading={shellLoading}
        suppressed={Boolean(routeError) || libraryOnly || settingsPage}
        targetProjectId={ready?.artifact?.projectId ?? null}
      >
        {routeError?.kind === "auth_required" ? (
          <ProjectAuthRequiredScreen sessionExpired={routeError.sessionExpired} />
        ) : routeError?.kind === "auth_unavailable" ? (
          <ProjectAuthUnavailableScreen onRetry={retry} />
        ) : routeError?.kind === "workspace_not_found" ? (
          <ProjectWorkspaceNotFoundScreen onRetry={retry} />
        ) : routeError ? (
          <>
            <div className="motion-home-navigation">
              <WorkspaceMenuButton />
            </div>
            <RecoveryScreen title={t("Could not open project")} message={routeError.message}>
              <Button variant="ghost" className="om-button h-auto" data-primary onClick={retry}>
                {t("Retry")}
              </Button>
              <Link className="om-button" to="/editor">
                {t("Open active project")}
              </Link>
            </RecoveryScreen>
          </>
        ) : ready ? (
          ready.artifact ? (
            <InitialPreviewLeaseContext.Provider value={previewScope}>
              <EditorOpeningHeadContext.Provider value={ready.openingHead}>
                <ArtifactViewer key={ready.artifact.projectId} artifact={ready.artifact} />
              </EditorOpeningHeadContext.Provider>
            </InitialPreviewLeaseContext.Provider>
          ) : (
            <div className="motion-route-state">
              <WorkspaceMenuButton />
              {t("Create a project with your Agent to start editing.")}
            </div>
          )
        ) : libraryOnly ? (
          <TemplateLibraryLanding />
        ) : null}
      </EditorOpeningGateHost>
    </div>
  );
}

function ProjectAuthRequiredScreen({ sessionExpired }: { sessionExpired: boolean }) {
  const { t } = useI18n();
  const handleSignIn = () => {
    const loginUrl = buildLoginUrl(undefined, {
      hookId: sessionExpired ? "session_expired_401" : "header_signin",
    });
    if (isDesktopApp()) {
      void startDesktopBrowserLogin({ loginUrl });
      return;
    }
    window.location.assign(loginUrl);
  };
  return (
    <>
      <div className="motion-home-navigation">
        <WorkspaceMenuButton />
      </div>
      <section className="om-recovery-screen" data-testid="project-auth-required">
        <div className="om-recovery-surface">
          <div className="om-recovery-content">
            <RemixIcon name="lock-line" size={32} />
            <h1 className="om-title">
              {t(
                sessionExpired
                  ? "Sign in again to open this project"
                  : "Sign in to open this project",
              )}
            </h1>
            <p className="om-muted">
              {t(
                sessionExpired
                  ? "Your session has expired. Sign in again to open this project."
                  : "Sign in with OpenDesign to open this project.",
              )}
            </p>
            <div className="om-recovery-actions">
              <Button
                variant="ghost"
                className="om-button h-auto"
                data-primary
                onClick={handleSignIn}
              >
                <RemixIcon name="login-box-line" size={16} />
                {t(sessionExpired ? "Sign in again" : "Sign in with OpenDesign")}
              </Button>
              <Link className="om-button" to="/explore">
                {t("Explore")}
              </Link>
            </div>
          </div>
        </div>
      </section>
    </>
  );
}

function ProjectAuthUnavailableScreen({ onRetry }: { onRetry: () => void }) {
  const { t } = useI18n();
  return (
    <>
      <div className="motion-home-navigation">
        <WorkspaceMenuButton />
      </div>
      <section className="om-recovery-screen" data-testid="project-auth-unavailable">
        <div className="om-recovery-surface">
          <div className="om-recovery-content">
            <RemixIcon name="wifi-off-line" size={32} />
            <p className="om-muted">
              {t(
                "Temporarily unable to verify your login status. Your session and drafts are preserved — please retry shortly.",
              )}
            </p>
            <div className="om-recovery-actions">
              <Button variant="ghost" className="om-button h-auto" data-primary onClick={onRetry}>
                {t("Retry")}
              </Button>
            </div>
          </div>
        </div>
      </section>
    </>
  );
}

function ProjectWorkspaceNotFoundScreen({ onRetry }: { onRetry: () => void }) {
  const { t } = useI18n();
  const { openAccountSettings } = useWorkspaceChrome();
  return (
    <>
      <div className="motion-home-navigation">
        <WorkspaceMenuButton />
      </div>
      <section className="om-recovery-screen" data-testid="project-workspace-not-found">
        <div className="om-recovery-surface">
          <div className="om-recovery-content">
            <span className="motion-loading-mark om-recovery-mark" aria-hidden="true" />
            <h1 className="om-title">{t("Project not in current workspace")}</h1>
            <p className="om-muted">
              {t(
                "This project is not in your current workspace. Switch workspaces or accounts in Account settings, then try again.",
              )}
            </p>
            <div className="om-recovery-actions">
              {openAccountSettings && (
                <Button
                  variant="ghost"
                  className="om-button h-auto"
                  data-primary
                  onClick={openAccountSettings}
                >
                  {t("Account settings")}
                </Button>
              )}
              <Button variant="ghost" className="om-button h-auto" onClick={onRetry}>
                {t("Retry")}
              </Button>
              <Link className="om-button" to="/explore">
                {t("Explore")}
              </Link>
            </div>
          </div>
        </div>
      </section>
    </>
  );
}

function TemplateLibraryLanding() {
  const { t } = useI18n();
  const { openLibrary } = useWorkspaceChrome();
  return (
    <div className="motion-route-state">
      <WorkspaceMenuButton />
      <h1>{t("Template library")}</h1>
      <Button
        variant="plain"
        className="motion-button"
        onClick={(event) => openLibrary(event.currentTarget)}
      >
        {t("View all templates")}
      </Button>
    </div>
  );
}
