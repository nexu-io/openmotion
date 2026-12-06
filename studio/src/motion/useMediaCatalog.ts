import { useCallback, useEffect, useRef, useState } from "react";
import type { GatewayCatalog } from "./gatewayClient";
import { useCatalogChanges, useGatewayCatalog } from "./hostModelCatalog";

/** Both navigation and generation read the executable gateway catalog. */
export function useMediaCatalog(active: boolean) {
  const loadCatalog = useGatewayCatalog();
  const [catalog, setCatalog] = useState<GatewayCatalog>();
  const [failed, setFailed] = useState(false),
    [attempt, setAttempt] = useState(0);
  const sequence = useRef(0);
  const forceRefresh = useRef(false);
  const retry = useCallback(() => {
    sequence.current++;
    forceRefresh.current = true;
    setCatalog(undefined);
    setFailed(false);
    setAttempt((value) => value + 1);
  }, []);
  useCatalogChanges(retry);
  useEffect(() => {
    setFailed(false);
    setCatalog(undefined);
    if (!active || !loadCatalog) return;
    const request = ++sequence.current;
    const refresh = forceRefresh.current;
    forceRefresh.current = false;
    void (refresh ? loadCatalog({ refresh: true }) : loadCatalog())
      .then((value) => {
        if (sequence.current === request) setCatalog(value);
      })
      .catch(() => {
        if (sequence.current === request) setFailed(true);
      });
    return () => {
      sequence.current++;
    };
  }, [active, attempt, loadCatalog]);
  return { catalog, failed, retry };
}
