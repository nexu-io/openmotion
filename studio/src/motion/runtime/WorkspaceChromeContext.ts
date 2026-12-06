import type { SkillCategory } from "../skillCategories";
import type { TemplateCollection } from "../navigation/workspacePageRouting";
import { createContext, useContext } from "react";
import type { useWorkspace } from "../useWorkspace";
import type { GalleryTemplate } from "../../../../shared/catalog";
import type { McpEntry } from "../pageTracking";

export type WorkspaceChrome = {
  workspace: ReturnType<typeof useWorkspace>;
  switchingDisabled: boolean;
  guestMode?: boolean;
  saveState: string;
  openLibrary: (
    trigger?: HTMLElement,
    template?: GalleryTemplate,
    collection?: TemplateCollection,
    industry?: string,
  ) => void;
  /** Opens the MCP connection page; `entry` records which control opened it. */
  openConnections: (entry: McpEntry) => void;
  openHome: () => void;
  openAssets: () => void;
  assetsOpen: boolean;
  openSkills: (category?: SkillCategory | null, trigger?: HTMLElement) => void;
  skillsOpen: boolean;
  toggleSidebar: () => void;
  sidebarOpen: boolean;
  navigationCollapsed: boolean;
  settingsOpen?: boolean;
};
export const WorkspaceChromeContext = createContext<WorkspaceChrome | null>(null);
export const useOptionalWorkspaceChrome = () => useContext(WorkspaceChromeContext);
export function useWorkspaceChrome() {
  const value = useContext(WorkspaceChromeContext);
  if (!value) throw new Error("Workspace controls require WorkspaceFrame");
  return value;
}

export const useWorkspaceProjectState = () => useOptionalWorkspaceChrome()?.workspace;
