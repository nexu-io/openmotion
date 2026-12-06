import { createTracker, type Tracker } from "@opendesignai/shell-sdk/react";
import { validProperties, type EventFields } from "../../../../tracking/core.ts";
import { studioEvents, type StudioEvent } from "../../../../tracking/events.ts";

export type MotionEvents = { [E in StudioEvent]: EventFields<(typeof studioEvents)[E]> };

export const tracker = createTracker<MotionEvents>();

export const trackMotion: Tracker<MotionEvents>["track"] = async (event, properties) =>
  validProperties(studioEvents, event, properties) ? tracker.track(event, properties) : "invalid";

export const send: Tracker<MotionEvents>["send"] = (event, properties) => {
  void trackMotion(event, properties).catch(() => {
    // fail-open: reporting never interrupts the page
  });
};

export const flushMotionTracking = tracker.flush;
