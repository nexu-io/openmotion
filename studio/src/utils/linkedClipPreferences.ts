import { create } from "zustand";
import { STUDIO_PREVIEW_FPS } from "../player/lib/time";
import { onMotionStorageHydrated } from "../motion/storage";
import {
  readStudioUiPreferences,
  writeStudioUiPreferences,
  type StudioUiPreferences,
} from "./studioUiPreferences";

interface LinkedClipPreferences {
  /** Premiere's Linked Selection: clicks and edits reach every link partner. */
  linkedSelection: boolean;
  setLinkedSelection: (enabled: boolean) => void;
  /** Red offset badges on a video and audio from one source that drifted apart. */
  syncIndicatorsVisible: boolean;
  setSyncIndicatorsVisible: (visible: boolean) => void;
  compositionFps: number;
  setCompositionFps: (fps: number) => void;
}

const readSelectionPreferences = (preferences: StudioUiPreferences) => ({
  linkedSelection: preferences.linkedSelectionEnabled ?? true,
  syncIndicatorsVisible: preferences.syncIndicatorsVisible ?? true,
});

export const useLinkedClipPreferences = create<LinkedClipPreferences>((set) => ({
  ...readSelectionPreferences(readStudioUiPreferences()),
  setLinkedSelection: (enabled) => {
    writeStudioUiPreferences({ linkedSelectionEnabled: enabled });
    set({ linkedSelection: enabled });
  },
  setSyncIndicatorsVisible: (visible) => {
    writeStudioUiPreferences({ syncIndicatorsVisible: visible });
    set({ syncIndicatorsVisible: visible });
  },
  compositionFps: STUDIO_PREVIEW_FPS,
  setCompositionFps: (fps) => {
    if (Number.isFinite(fps) && fps > 0) set({ compositionFps: fps });
  },
}));

onMotionStorageHydrated(() => {
  useLinkedClipPreferences.setState(readSelectionPreferences(readStudioUiPreferences()));
});

export const useCompositionFps = (): number => useLinkedClipPreferences((s) => s.compositionFps);

export const isLinkedSelectionOn = (): boolean =>
  useLinkedClipPreferences.getState().linkedSelection;
