export const STUDIO_UI_PREFERENCES_KEY = "hf-studio-ui-preferences";
export const MVP_DOCK_PREFERENCES_KEY = "motion.mvp.dock.v1";
export const HOME_DRAFT_STORAGE_KEY = "motion.home.draft.v1";
export const STUDIO_DEBUG_KEY = "hf-studio-debug";

export const projectPreferencesKey = (projectId: string | null, key: string) =>
  projectId ? `${key}:${projectId}` : key;
export const hiddenRendersKey = (projectId: string) => `hf-studio-hidden-renders:${projectId}`;
export const artifactBrowserKey = (sessionId: string) =>
  `opendesign.artifact-browser.v1:${sessionId}`;
export const conversationDraftKey = (sessionId: string) =>
  `motion.conversation.draft.v1:${sessionId}`;
export const sessionErrorKey = (sessionId: string) => `opendesign.session-error:${sessionId}`;
export const editDraftKey = (start: number, end: number) =>
  `hf-edit-draft:${start.toFixed(2)}:${end.toFixed(2)}`;

export const MOTION_STORAGE_MIGRATION_KEYS = {
  local: {
    static: [
      STUDIO_DEBUG_KEY,
      "hf-studio-browser-export",
      "hf-studio-render-settings",
      STUDIO_UI_PREFERENCES_KEY,
      "hf-thumbnails-index",
      "hyperframes-studio:feedbackAnsweredAt",
      "hyperframes-studio:feedbackDismissedAt",
      "hyperframes-studio:telemetryDisabled",
      "hyperframes-studio:telemetryNoticeShown",
      "motion-asset-filmstrip-width",
      "motion-asset-inspector-width",
      "motion-assets-creator-width",
      "motion-studio-controls-width",
      HOME_DRAFT_STORAGE_KEY,
      MVP_DOCK_PREFERENCES_KEY,
      "motion.studio.locale",
      "om.design.sidebar",
      "opendesign.scenario.poolCollapsed",
      "opendesign.scenario.poolWidth",
      "opendesign.scenario.workbenchWidth",
      "openmotion.black-friday-banner.dismissed-on",
      "openmotion.export-upsell.dismissed",
      "openmotion.local-agent-handoff.dismissed",
    ],
    patterns: [
      "^hf-studio-hidden-renders:[A-Za-z0-9_-]+$",
      "^hf-studio-ui-preferences:[A-Za-z0-9_-]+$",
      "^motion\\.mvp\\.dock\\.v1:[A-Za-z0-9_-]+$",
      "^motion\\.conversation\\.draft\\.v1:[A-Za-z0-9_-]+$",
      "^om:multipart:v1:[a-f0-9]{64}$",
      "^opendesign\\.artifact-browser\\.v1:[A-Za-z0-9_-]+$",
      "^openmotion\\.template-guide\\.v1:[a-z][a-z0-9-]+$",
      "^openmotion\\.template-guide\\.v1:[a-z][a-z0-9-]+:create$",
    ],
  },
  session: {
    static: [
      "hyperframes-studio:feedbackAskedThisSession",
      "hyperframes-studio:sessionStartFired",
      "motion.template-handoff.pending",
      "motion.template-handoff.preview",
      "motion.template-handoff.results",
      "od_bf_magi2_modal_seen",
      "openmotion-brand-story-review",
    ],
    patterns: [
      "^hf-edit-draft:-?[0-9]+\\.[0-9]{2}:-?[0-9]+\\.[0-9]{2}$",
      "^opendesign\\.session-error:[A-Za-z0-9_-]+$",
    ],
  },
} as const;
