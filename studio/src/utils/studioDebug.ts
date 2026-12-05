import { motionLocalStorage } from "../motion/storage";
import { STUDIO_DEBUG_KEY } from "../motion/storageKeys";

// Set hf-studio-debug to comma-separated channels (reload, select, drag, resize, commit) and reload.
type DebugDetails = Record<string, unknown> | (() => Record<string, unknown> | null);
type DebugLogger = (stage: string, data?: DebugDetails) => void;

export function makeStudioDebugLogger(name: string): DebugLogger {
  let enabled: boolean | null = null;
  return (stage, data = {}) => {
    if (enabled === null) {
      enabled =
        motionLocalStorage
          .getItem(STUDIO_DEBUG_KEY)
          ?.split(",")
          .some((channel) => channel.trim() === name) ?? false;
    }
    if (!enabled) return;
    const details = typeof data === "function" ? data() : data;
    if (!details) return;
    console.log(
      `[hf-${name}] ${JSON.stringify({ stage, t: Math.round(performance.now()), ...details })}`,
    );
  };
}
