import { useLayoutEffect, useRef, useState, type RefObject } from "react";
import type { ExploreCommunity } from "../../../../shared/studio-catalog";
import { StandaloneHeaderActions, StandaloneHeaderBrand } from "@/shell/applicationChrome";
import { useWorkspaceChrome } from "@/shell/chrome";
import { useCloudFeatureEnabled } from "@/shell/features";
import { useDesktopChrome } from "@/shell/host";
import { WorkspaceResourceActions } from "../WorkspaceResourceActions";
import { CreativeNavigation, type CreativeNavigationProps } from "./CreativeNavigation";
import { WorkspaceSearch } from "./WorkspaceSearch";
import type { SettingsSection } from "./workspacePageRouting";

export function ApplicationHeader({
  mounted,
  portalContainer,
  settings,
  atExploreHome,
  onSkill,
  openAsset,
  onCommunity,
  openSettings,
  ...navigation
}: CreativeNavigationProps & {
  onSkill: (id: string) => void;
  atExploreHome: boolean;
  mounted: boolean;
  portalContainer?: RefObject<HTMLDivElement | null>;
  settings: SettingsSection | null;
  openSettings: (section: SettingsSection) => void;
  openAsset: (assetId: string, version: string) => void;
  onCommunity: (community: ExploreCommunity) => void;
}) {
  const brandKitEnabled = useCloudFeatureEnabled("brandKit");
  const { openAssets, openHome } = useWorkspaceChrome();
  const header = useRef<HTMLElement>(null);
  const desktopChrome = useDesktopChrome();
  const [compactActions, setCompactActions] = useState(false);
  const desktopInsetTotal =
    !mounted && desktopChrome ? desktopChrome.insetLeft + desktopChrome.insetRight : 0;
  const compactActionThreshold = desktopInsetTotal > 0 ? 640 : 560;
  useLayoutEffect(() => {
    const observer = new ResizeObserver(([entry]) =>
      setCompactActions(entry.contentRect.width <= compactActionThreshold),
    );
    observer.observe(header.current!);
    return () => observer.disconnect();
  }, [compactActionThreshold]);

  function workspaceActions(closeMenu?: () => void) {
    return (
      <>
        <WorkspaceSearch
          container={portalContainer}
          onChoose={closeMenu}
          onSkill={onSkill}
          destination={navigation.destination}
          onLibrary={openAssets}
          onAccount={() => openSettings("account")}
          onAsset={openAsset}
          onScene={navigation.onNavigate}
          onStudio={navigation.onChooseStudio}
          onCommunity={onCommunity}
        />
        <WorkspaceResourceActions
          portalContainer={portalContainer}
          onBrandKit={brandKitEnabled ? () => openSettings("brand-kit") : undefined}
          brandKitOpen={brandKitEnabled && settings === "brand-kit"}
          closeMenu={closeMenu}
        />
      </>
    );
  }

  return (
    <header ref={header} className="om-app-header">
      {!mounted && <StandaloneHeaderBrand atExploreHome={atExploreHome} openHome={openHome} />}
      <CreativeNavigation
        {...navigation}
        portalContainer={portalContainer}
        overflowActions={compactActions ? workspaceActions : undefined}
      />
      <div className="om-app-header-actions">
        {!compactActions && workspaceActions()}
        {!mounted && (
          <StandaloneHeaderActions
            settings={settings}
            openSettings={openSettings}
            trackingPage={navigation.trackingPage}
          />
        )}
      </div>
    </header>
  );
}
