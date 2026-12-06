import { createContext, useContext, useEffect, useEffectEvent, useRef, useState } from "react";
import { trackMotion } from "@/shell/tracking";

type StudioLoad = { id: string; started: number; reported: boolean };

export function createStudioLoad(): StudioLoad {
  return { id: crypto.randomUUID(), started: performance.now(), reported: false };
}

export const StudioLoadContext = createContext<StudioLoad | null>(null);

export function useStudioLoadReport({
  ready,
  libraryOnly,
  hasProject,
  routeError,
}: {
  ready: boolean;
  libraryOnly: boolean;
  hasProject: boolean;
  routeError: { kind: string } | null;
}) {
  const [own] = useState(createStudioLoad);
  const load = useContext(StudioLoadContext) ?? own;
  const settled = ready || libraryOnly || routeError !== null;
  const report = useEffectEvent(() => {
    load.reported = true;
    const embedded = new URLSearchParams(location.search).get("embed") === "1";
    if (ready || libraryOnly)
      void trackMotion("page_view", {
        page_name: "studio",
        view_id: load.id,
        embedded,
        has_project: hasProject,
      });
    if (routeError && routeError.kind !== "auth_required")
      void trackMotion("studio_load_result", {
        load_id: load.id,
        outcome: "failure",
        embedded,
        duration_ms: Math.min(86_400_000, Math.round(performance.now() - load.started)),
      });
  });
  useEffect(() => {
    if (settled && !load.reported) report();
  }, [settled, load]);
}

export function useArrival(arrival: string | null, report: () => void) {
  const reported = useRef<string | null>(null);
  const onArrival = useEffectEvent(report);
  useEffect(() => {
    if (arrival === reported.current) return;
    reported.current = arrival;
    if (arrival !== null) onArrival();
  }, [arrival]);
}
