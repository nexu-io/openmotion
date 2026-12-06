import type { ProjectRef } from "@opendesignai/contracts";
import { useShellSdk } from "@opendesignai/shell-sdk/react";
import {
  createContext,
  useCallback,
  useContext,
  useLayoutEffect,
  useId,
  useRef,
  useState,
} from "react";

export type EditorEdits = {
  flush: () => Promise<void>;
  dirty: boolean;
  blocked: boolean;
  saveState: string;
  message: string;
};

type WorkspaceEdits = {
  report: (edits: EditorEdits) => () => void;
  flush: () => Promise<void>;
};

export const WorkspaceEditsContext = createContext<WorkspaceEdits | null>(null);
export const useWorkspaceEdits = () => useContext(WorkspaceEditsContext);

export function useWorkspaceSaveBarrier(fallback: () => Promise<void>, busyMessage: string) {
  const [editor, setEditor] = useState<EditorEdits | null>(null);
  const current = useRef<EditorEdits | null>(null);
  const report = useCallback((edits: EditorEdits) => {
    current.current = edits;
    setEditor(edits);
    return () => {
      if (current.current !== edits) return;
      current.current = null;
      setEditor(null);
    };
  }, []);
  const flush = useCallback(async () => {
    const edits = current.current;
    if (edits?.blocked) throw new Error(edits.message || busyMessage);
    await (edits?.flush ?? fallback)();
  }, [fallback, busyMessage]);
  return { editor, controls: { report, flush } };
}

export function useShellLeaveGuard(message: string | null, flush: () => Promise<void>) {
  const chrome = useShellSdk()?.chrome;
  const id = useId();
  const latest = useRef({ message, flush });
  latest.current = { message, flush };
  const syncGuard = useRef<(() => void) | undefined>(undefined);

  useLayoutEffect(() => {
    if (!chrome) return;
    let active = true;
    let armed: string | null = null;
    let pending: Promise<void> | undefined;
    let sequence = 0;
    const setGuard = (next: string | null) => {
      if (next === armed) return;
      armed = next;
      void chrome.setLeaveGuard({ id, guard: next === null ? null : { message: next } });
    };
    syncGuard.current = () => {
      if (!pending) setGuard(latest.current.message);
    };
    const unsubscribe = chrome.on("leaveRequested", ({ requestId }) => {
      if (armed === null) return;
      const attempt = ++sequence;
      const saves = (pending ??= latest.current.flush());
      const current = () => active && attempt === sequence;
      void saves
        .then(async () => {
          if (!current() || armed === null) return;
          if (requestId && chrome.confirmLeave) {
            const result = await chrome.confirmLeave({ requestId });
            if (
              !current() ||
              (!result.ok &&
                result.error.code !== "UNSUPPORTED" &&
                result.error.code !== "CONFLICT")
            )
              return;
          }
          setGuard(null);
        })
        .catch(() => {
          // fail-open: the editor reports failed writes and the host keeps the guard armed.
        })
        .finally(() => {
          if (pending === saves) pending = undefined;
        });
    });
    syncGuard.current();
    return () => {
      active = false;
      syncGuard.current = undefined;
      unsubscribe();
      setGuard(null);
    };
  }, [chrome, id]);

  useLayoutEffect(() => syncGuard.current?.(), [message]);
}

export function useShellActiveProject(id?: string, title?: string, href?: string) {
  const projects = useShellSdk()?.projects;
  useLayoutEffect(() => {
    if (!projects) return;
    const project: ProjectRef | null = id ? { id, title, href } : null;
    void projects.setActive({ project });
  }, [projects, id, title, href]);
  useLayoutEffect(
    () => () => {
      void projects?.setActive({ project: null });
    },
    [projects],
  );
}
