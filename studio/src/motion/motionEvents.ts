import { useCallback } from "react";
import { useMountedMotionEvents } from "./MotionShellProvider";

const localEvents = new EventTarget();
export const localMotionEvents = {
  publish: ({ topic }: { topic: string }) => localEvents.dispatchEvent(new Event(topic)),
  on(topic: string, listener: () => void) {
    localEvents.addEventListener(topic, listener);
    return () => localEvents.removeEventListener(topic, listener);
  },
};

export function useMotionEvents() {
  return useMountedMotionEvents() ?? localMotionEvents;
}

export function usePublishMotionEvent(topic: `motion:${string}`) {
  const events = useMotionEvents();
  return useCallback(() => {
    void events.publish({ topic });
  }, [events, topic]);
}
