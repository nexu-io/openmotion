import { useEffect, useRef } from "react";
import { resolveRouteArrival } from "../router/routeRegistry";
import { reportCreativePageView } from "../exploreTracking";
import type { WorkspacePage } from "./workspacePageRouting";

export function CreativeRouteArrival({
  page,
  templatesPage,
  hasProject,
}: {
  page: WorkspacePage;
  templatesPage: boolean;
  hasProject: boolean;
}) {
  const arrival = resolveRouteArrival(page, templatesPage);
  const { community, medium, modelOverview } = page;
  const lastArrival = useRef<string | null>(null);
  useEffect(() => {
    if (lastArrival.current === arrival) return;
    lastArrival.current = arrival;
    if (arrival === "explore")
      reportCreativePageView("explore", hasProject, { community, medium: medium ?? "all" });
    else if (arrival === "motion" || arrival === "design" || arrival === "cinema")
      reportCreativePageView("creative_studio", hasProject, { studio: arrival, landing: true });
    else if (arrival)
      reportCreativePageView("model_overview", hasProject, { model: modelOverview });
  }, [arrival, community, hasProject, medium, modelOverview]);
  return null;
}
