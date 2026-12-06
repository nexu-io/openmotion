import { create } from "zustand";
import { onMotionStorageHydrated } from "../../motion/storage";
import {
  readStudioUiPreferences,
  writeStudioUiPreferences,
  type StudioUiPreferences,
} from "../../utils/studioUiPreferences";

/** Space the preview fit reserves above and left of the frame while the ruler is on. */
export const RULER_GUTTER_PX = 16;

type GuideKey = "rulerVisible" | "safeMarginsVisible";

interface PreviewGuidesState {
  rulerVisible: boolean;
  safeMarginsVisible: boolean;
  toggle: (key: GuideKey) => void;
}

const guidePreferences = (preferences: StudioUiPreferences) => ({
  rulerVisible: preferences.rulerVisible ?? false,
  safeMarginsVisible: preferences.safeMarginsVisible ?? false,
});

export const usePreviewGuidesStore = create<PreviewGuidesState>((set, get) => ({
  ...guidePreferences(readStudioUiPreferences()),
  toggle: (key) => {
    const next = !get()[key];
    writeStudioUiPreferences({ [key]: next });
    set({ [key]: next });
  },
}));

onMotionStorageHydrated(() => {
  usePreviewGuidesStore.setState(guidePreferences(readStudioUiPreferences()));
});
