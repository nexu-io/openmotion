import { warmModule } from "@/shell/loader";
import { preloadableComponent } from "../utils/preloadableComponent";

export const { Component: WorkspaceSearchResults, load: loadWorkspaceSearchResults } =
  preloadableComponent(() => import("@/shell/searchResults"));
export const { Component: ImageMegaMenu, load: loadCreativeMediaMenu } = preloadableComponent(() =>
  import("@/shell/imageMenu").then((module) => ({ default: module.ImageMegaMenu })),
);
const videoMenu = preloadableComponent(() =>
  import("@/shell/videoMenu").then((module) => ({ default: module.VideoMegaMenu })),
);
const audioMenu = preloadableComponent(() =>
  import("@/shell/audioMenu").then((module) => ({ default: module.AudioNavMenu })),
);
const workflowMenu = preloadableComponent(() =>
  import("@/shell/scenarioMenu").then((module) => ({ default: module.ScenarioMegaMenu })),
);

export const VideoMegaMenu = videoMenu.Component;
export const AudioNavMenu = audioMenu.Component;
export const ScenarioMegaMenu = workflowMenu.Component;
export const workspaceMenuImports = {
  image: loadCreativeMediaMenu,
  video: videoMenu.load,
  audio: audioMenu.load,
  workflows: workflowMenu.load,
};

export function preloadOnIntent(load: () => Promise<unknown>) {
  if ((navigator as Navigator & { connection?: { saveData?: boolean } }).connection?.saveData)
    return;
  void warmModule(load);
}
