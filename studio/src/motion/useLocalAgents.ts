import { useCallback, useEffect, useState } from "react";
import type { AgentDirectory } from "../../../shared/local-agents";
import { useMotionEvents, usePublishMotionEvent } from "./motionEvents";
import { gatewayRequest } from "./gatewayClient";

export const useNotifyAgentsChanged = () => usePublishMotionEvent("motion:agents-changed");

export function useLocalAgents() {
  const events = useMotionEvents();
  const [data, setData] = useState<AgentDirectory | null>(null),
    [error, setError] = useState(false),
    [revision, setRevision] = useState(0);
  const refresh = useCallback(() => setRevision((value) => value + 1), []);
  useEffect(() => {
    let active = true;
    setError(false);
    void gatewayRequest<AgentDirectory>("settings/agents")
      .then((value) => {
        if (!Array.isArray(value.agents)) throw new Error("Invalid Agent directory");
        if (active) setData(value);
      })
      .catch(() => {
        if (active) setError(true);
      });
    return () => {
      active = false;
    };
  }, [revision]);
  useEffect(() => {
    return events.on("motion:agents-changed", refresh);
  }, [events, refresh]);
  const notifyAgentsChanged = useNotifyAgentsChanged();
  const openAgentSettings = usePublishMotionEvent("motion:agents-open");
  return { data, error, refresh, notifyAgentsChanged, openAgentSettings };
}
