import { useCallback, useEffect, useRef, useState } from "react";

/** Each dashboard list owns its request, recovery and stale-response boundary. */
export function useDashboardList<T>(url: string, field: string, failure: string, ...extraFields: string[]) {
  const [items, setItems] = useState<T[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const generation = useRef(0);
  const reload = useCallback(() => {
    const request = ++generation.current;
    setLoading(true);
    setError("");
    return fetch(url)
      .then(async response => {
        if (!response.ok) throw new Error(failure);
        return response.json();
      })
      .then(result => {
        if (request !== generation.current) return;
        const next: T[] = [];
        const seen = new Set<unknown>();
        for (const key of [field, ...extraFields]) {
          const list = Array.isArray(result?.[key]) ? result[key] as T[] : [];
          for (const item of list) {
            const id = (item as { id?: unknown } | null)?.id;
            if (id !== undefined) { if (seen.has(id)) continue; seen.add(id); }
            next.push(item);
          }
        }
        setItems(next);
      })
      .catch(() => {
        if (request === generation.current) setError(failure);
      })
      .finally(() => {
        if (request === generation.current) setLoading(false);
      });
  }, [url, field, failure, ...extraFields]);
  useEffect(() => {
    void reload();
    return () => { generation.current += 1; };
  }, [reload]);
  return { items, loading, error, reload };
}
