import { createContext, type ComponentType, type ReactNode } from "react";
import type { useToast } from "../hooks/useToast";
import type { CreativePage } from "./exploreTracking";
import type { SettingsSection } from "./navigation/workspacePageRouting";
import type { McpEntry } from "./pageTracking";
import type { ResumableDraft } from "./sessionIntents";

export type GoogleOneTapProps = {
  bfBannerVisible: boolean;
  hostChrome: boolean;
  showToast: ReturnType<typeof useToast>["showToast"];
  dismissToast: ReturnType<typeof useToast>["dismissToast"];
};

export const StandaloneSlotsContext = createContext<{
  headerBrand?: ComponentType<{ atExploreHome: boolean; openHome: () => void }>;
  headerActions?: ComponentType<{
    settings: SettingsSection | null;
    openSettings: (section: SettingsSection) => void;
    trackingPage: CreativePage;
  }>;
  frameOverlays?: ComponentType<{ reconnecting: boolean }>;
  googleOneTap?: ComponentType<GoogleOneTapProps>;
  authNotice?: ComponentType<{
    signedIn: boolean;
    onRetry: () => void;
    onResumePendingDraft: (draft: ResumableDraft) => Promise<boolean>;
    pendingRevision: number;
  }>;
  entitlementHost?: ComponentType;
  magi2Modal?: ComponentType<{ trackingPage: CreativePage; suppressed: boolean }>;
  settingsPage?: ComponentType<{
    hasProject: boolean;
    section: SettingsSection;
    onBack: () => void;
    onSection: (section: SettingsSection) => void;
    openConnections: (entry: McpEntry) => void;
    mcp: ReactNode;
    providerId?: string | null;
    onProviderChange: (id: string | null) => void;
  }>;
  notFoundPage?: ComponentType<{ onExplore: () => void }>;
}>({});
