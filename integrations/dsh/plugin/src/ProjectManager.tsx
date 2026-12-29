import React, { useEffect, useRef, useState } from "react";
import { createInlineFeedback } from "../../../../packages/design-system/inline-feedback.ts";
import type { UiT } from "./i18n";
import { useUiT } from "./uiLocale";

export type ProjectSummary = {
  id: string;
  title: string;
  trashedAt?: number;
  openedAt?: number;
  createdAt?: number;
};

type ManagerProps = {
  projects: ProjectSummary[];
  loading: boolean;
  currentProjectId?: string;
  onClose: () => void;
  onOpen: (id: string) => void;
  reload: () => Promise<void>;
};
type KeepOneDialog = { targets: ProjectSummary[]; keepId: string };
type LifecycleAction = "trash" | "restore" | "delete";

function newRequestId(action: string): string {
  const token = typeof crypto !== "undefined" && "randomUUID" in crypto
    ? crypto.randomUUID()
    : Math.random().toString(36).slice(2) + Date.now().toString(36);
  return "dsh-" + action + "-" + token;
}

function errorMessage(error: unknown, t: UiT): string {
  return error instanceof Error ? error.message : t("manager.errorFallback");
}

async function manageProject(input: Record<string, unknown>, fallbackMessage: string): Promise<Record<string, unknown>> {
  const response = await fetch("/openmotion-dsh/data/motion-api/phase1/call", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ name: "openmotion_manage_project", arguments: input }),
  });
  let payload: Record<string, unknown> | null = null;
  try {
    const value: unknown = await response.json();
    if (value && typeof value === "object") payload = value as Record<string, unknown>;
  } catch {}
  if (!response.ok) {
    const message = typeof payload?.error === "string" ? payload.error : fallbackMessage;
    throw new Error(message);
  }
  return payload ?? {};
}

async function createReplacementProject(expectedProjectId: string, t: UiT): Promise<void> {
  const statusResponse = await fetch("/openmotion-dsh/data/motion-api/project/status", { cache: "no-store" });
  let status: Record<string, unknown> | null = null;
  try {
    const value: unknown = await statusResponse.json();
    if (value && typeof value === "object") status = value as Record<string, unknown>;
  } catch {}
  if (!statusResponse.ok) {
    throw new Error(typeof status?.error === "string" ? status.error : t("manager.errorFallback"));
  }
  if (typeof status?.revision !== "string") throw new Error(t("manager.errorReadState"));
  if (status.projectId !== expectedProjectId) throw new Error(t("manager.errorProjectChanged"));
  const response = await fetch("/openmotion-dsh/data/motion-api/projects", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      expectedRevision: status.revision,
      expectedProjectId,
      title: t("manager.newProjectTitle"),
      requestId: newRequestId("new-project"),
    }),
  });
  let payload: Record<string, unknown> | null = null;
  try {
    const value: unknown = await response.json();
    if (value && typeof value === "object") payload = value as Record<string, unknown>;
  } catch {}
  if (!response.ok) {
    throw new Error(typeof payload?.error === "string" ? payload.error : t("manager.errorCreateReplacement"));
  }
}

export function ProjectManager({ projects, loading, currentProjectId, onClose, onOpen, reload }: ManagerProps) {
  const t = useUiT();
  const [tab, setTab] = useState<"projects" | "trash">("projects");
  const [query, setQuery] = useState("");
  const [selected, setSelected] = useState<Set<string>>(() => new Set());
  const [busy, setBusy] = useState(false);
  const [busyText, setBusyText] = useState("");
  const [renaming, setRenaming] = useState<{ project: ProjectSummary; title: string; expectedTitle: string } | null>(null);
  const [confirmDelete, setConfirmDelete] = useState<ProjectSummary[] | null>(null);
  const [keepOne, setKeepOne] = useState<KeepOneDialog | null>(null);
  const [trashLast, setTrashLast] = useState<ProjectSummary[] | null>(null);
  const selectAll = useRef<HTMLInputElement>(null);
  const manager = useRef<HTMLDivElement>(null);
  const feedback = useRef<ReturnType<typeof createInlineFeedback> | undefined>(undefined);
  useEffect(() => {
    feedback.current = createInlineFeedback(manager.current!);
    return () => feedback.current?.destroy();
  }, []);
  const notify = (text: string) => feedback.current?.show(text);
  const clearNotice = () => feedback.current?.clear();
  const active = projects.filter((project) => !project.trashedAt);
  const trashed = projects.filter((project) => project.trashedAt);
  const catalog = tab === "trash" ? trashed : active;
  const normalizedQuery = query.trim().toLocaleLowerCase();
  const visible = normalizedQuery
    ? catalog.filter((project) => project.title.toLocaleLowerCase().includes(normalizedQuery))
    : catalog;
  const selectedVisible = visible.filter((project) => selected.has(project.id));
  const selectedCount = selectedVisible.length;
  const allVisibleSelected = visible.length > 0 && selectedCount === visible.length;
  const selectedProjects = selectedVisible;

  useEffect(() => {
    setSelected((previous) => {
      const next = new Set([...previous].filter((id) => projects.some(
        (project) => project.id === id && Boolean(project.trashedAt) === (tab === "trash"),
      )));
      return next.size === previous.size ? previous : next;
    });
  }, [projects, tab]);

  useEffect(() => {
    if (selectAll.current) {
      selectAll.current.indeterminate = selectedCount > 0 && !allVisibleSelected;
    }
  }, [selectedCount, allVisibleSelected]);

  useEffect(() => {
    const closeTop = (event: KeyboardEvent) => {
      if (event.key !== "Escape" || busy) return;
      if (trashLast) setTrashLast(null);
      else if (keepOne) setKeepOne(null);
      else if (confirmDelete) setConfirmDelete(null);
      else if (renaming) setRenaming(null);
      else onClose();
    };
    window.addEventListener("keydown", closeTop);
    return () => window.removeEventListener("keydown", closeTop);
  }, [busy, confirmDelete, keepOne, renaming, trashLast, onClose]);

  function chooseTab(next: "projects" | "trash") {
    if (busy || next === tab) return;
    setTab(next);
    setQuery("");
    setSelected(new Set());
    clearNotice();
  }

  function toggle(ids: string[], checked: boolean) {
    setSelected((previous) => {
      const next = new Set(previous);
      for (const id of ids) { if (checked) next.add(id); else next.delete(id); }
      return next;
    });
  }

  async function beginRename(project: ProjectSummary) {
    if (busy) return;
    setBusy(true);
    setBusyText(t("manager.busyLoadingTitle"));
    clearNotice();
    try {
      const info = await manageProject({ action: "info", projectId: project.id }, t("manager.errorFallback"));
      const title = typeof info.title === "string" ? info.title : project.title;
      setRenaming({ project, title, expectedTitle: title });
    } catch (error) {
      notify(t("manager.actionFailed", { reason: errorMessage(error, t) }));
    } finally { setBusy(false); setBusyText(""); }
  }

  async function submitRename(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!renaming || busy) return;
    const title = renaming.title.trim();
    if (!title || title.length > 100 || /[\x00-\x1f]/.test(title)) {
      notify(t("manager.invalidName"));
      return;
    }
    setBusy(true);
    setBusyText(t("manager.busyRenaming"));
    clearNotice();
    try {
      await manageProject({
        action: "rename",
        projectId: renaming.project.id,
        title,
        expectedTitle: renaming.expectedTitle,
        requestId: newRequestId("rename"),
      }, t("manager.errorFallback"));
      setRenaming(null);
      await reload();
      notify(t("manager.notifyRenamed"));
    } catch (error) {
      notify(t("manager.actionFailed", { reason: errorMessage(error, t) }));
    } finally { setBusy(false); setBusyText(""); }
  }

  async function duplicate(project: ProjectSummary) {
    if (busy) return;
    setBusy(true);
    setBusyText(t("manager.busyDuplicating"));
    clearNotice();
    try {
      await manageProject({
        action: "duplicate",
        projectId: project.id,
        requestId: newRequestId("duplicate"),
        title: (project.title + t("manager.copySuffix")).slice(0, 100),
      }, t("manager.errorFallback"));
      await reload();
      notify(t("manager.notifyDuplicated"));
    } catch (error) {
      notify(t("manager.actionFailed", { reason: errorMessage(error, t) }));
    } finally { setBusy(false); setBusyText(""); }
  }

  async function runLifecycle(action: LifecycleAction, targets: ProjectSummary[]) {
    if (busy || !targets.length) return;
    if (action === "trash" && targets.length === active.length) {
      if (active.length > 1) {
        const keepId = active.find((project) => project.id === currentProjectId)?.id ?? active[0].id;
        clearNotice();
        setKeepOne({ targets, keepId });
        return;
      }
      clearNotice();
      setTrashLast(targets);
      return;
    }
    await performLifecycle(action, targets);
  }

  async function trashLastActive() {
    if (!trashLast || busy) return;
    const targets = trashLast;
    setTrashLast(null);
    setBusy(true);
    clearNotice();
    try {
      setBusyText(t("manager.busyCreatingReplacement"));
      await createReplacementProject(targets[0].id, t);
      setBusyText(t("manager.busyTrashingLast"));
      await manageProject({ action: "trash", projectId: targets[0].id, requestId: newRequestId("trash") }, t("manager.errorFallback"));
      setSelected(new Set());
      setBusyText(t("manager.busyRefreshing"));
      await reload();
      notify(t("manager.notifyTrashLast"));
    } catch (error) {
      await reload();
      notify(t("manager.actionFailed", { reason: errorMessage(error, t) }));
    } finally {
      setBusy(false);
      setBusyText("");
    }
  }

  async function performLifecycle(action: LifecycleAction, targets: ProjectSummary[]) {
    setBusy(true);
    const progress = (done: number) =>
      action === "trash"
        ? t("manager.busyMoving", { done, total: targets.length })
        : action === "restore"
          ? t("manager.busyRestoring", { done, total: targets.length })
          : t("manager.busyDeleting", { done, total: targets.length });
    setBusyText(progress(1));
    clearNotice();
    const completed = new Set<string>();
    const failed = new Set<string>();
    let failure = "";
    try {
      for (let index = 0; index < targets.length; index++) {
        setBusyText(progress(index + 1));
        const target = targets[index];
        try {
          await manageProject({ action, projectId: target.id, requestId: newRequestId(action) }, t("manager.errorFallback"));
          completed.add(target.id);
        } catch (error) {
          failed.add(target.id);
          if (!failure) failure = errorMessage(error, t);
        }
      }
      if (completed.size) {
        setSelected(new Set(failed));
        setBusyText(t("manager.busyRefreshing"));
        await reload();
      }
      if (failed.size) {
        notify(completed.size
          ? t("manager.notifyPartial", { done: completed.size, failed: failed.size, reason: failure })
          : t("manager.actionFailed", { reason: failure }));
      } else {
        const message = action === "trash"
          ? (completed.size > 1 ? t("manager.notifyTrashMany", { count: completed.size }) : t("manager.notifyTrashOne"))
          : action === "restore"
            ? (completed.size > 1 ? t("manager.notifyRestoreMany", { count: completed.size }) : t("manager.notifyRestoreOne"))
            : (completed.size > 1 ? t("manager.notifyDeleteMany", { count: completed.size }) : t("manager.notifyDeleteOne"));
        notify(message);
      }
    } finally {
      setBusy(false);
      setBusyText("");
    }
  }

  return (
    <div className="omd-manager-backdrop" ref={manager}>
      <section className="omd-manager" role="dialog" aria-modal="true" aria-labelledby="omd-project-manager-title">
        <header className="omd-manager-head">
          <div>
            <p className="omd-manager-kicker">{t("manager.kicker")}</p>
            <h2 id="omd-project-manager-title">{t("manager.title")}</h2>
            <p className="omd-manager-hint">{t("manager.hint")}</p>
          </div>
          <button type="button" className="ui-button ui-button--ghost ui-button--sm" onClick={onClose} disabled={busy} aria-label={t("manager.closeAria")}>{t("manager.close")}</button>
        </header>
        <div className="omd-manager-tabs" role="tablist" aria-label={t("manager.tabsAria")}>
          <button type="button" role="tab" id="omd-projects-tab" aria-selected={tab === "projects"} aria-controls="omd-manager-panel" className={"omd-manager-tab" + (tab === "projects" ? " is-active" : "")} onClick={() => chooseTab("projects")}>{t("manager.tab.projects")} <span>{active.length}</span></button>
          <button type="button" role="tab" id="omd-trash-tab" aria-selected={tab === "trash"} aria-controls="omd-manager-panel" className={"omd-manager-tab" + (tab === "trash" ? " is-active" : "")} onClick={() => chooseTab("trash")}>{t("manager.tab.trash")} <span>{trashed.length}</span></button>
        </div>
        <div id="omd-manager-panel" role="tabpanel" aria-labelledby={tab === "trash" ? "omd-trash-tab" : "omd-projects-tab"}>
          <label className="omd-manager-search">
            <span className="omd-sr">{t("manager.searchAria")}</span>
            <input type="search" aria-label={t("manager.searchAria")} placeholder={t("manager.searchPlaceholder")} value={query} onChange={(event) => setQuery(event.target.value)} autoFocus />
          </label>
          <div className="omd-manager-toolbar">
            <label className="omd-manager-selectall">
              <input ref={selectAll} type="checkbox" aria-label={t("manager.selectVisibleAria")} checked={allVisibleSelected} disabled={busy || !visible.length} onChange={(event) => toggle(visible.map((project) => project.id), event.target.checked)} />
              <span>{selectedCount ? t("manager.selectedCount", { count: selectedCount }) : t("manager.selectAll")}</span>
            </label>
            {selected.size > 0 && <button type="button" className="ui-button ui-button--accent ui-button--sm omd-manager-clear" disabled={busy} onClick={() => setSelected(new Set())}>{t("manager.clearSelection")}</button>}
            <div className="omd-manager-actions">
              {tab === "projects" ? (
                <button type="button" className="ui-button ui-button--danger ui-button--sm omd-manager-bulk" aria-label={t("manager.moveSelectedAria")} disabled={busy || !selectedCount} onClick={() => void runLifecycle("trash", selectedProjects)}>{selectedCount > 1 ? t("manager.moveN", { count: selectedCount }) : t("manager.moveToTrash")}</button>
              ) : (
                <>
                  <button type="button" className="ui-button ui-button--sm omd-manager-bulk" aria-label={t("manager.restoreSelectedAria")} disabled={busy || !selectedCount} onClick={() => void runLifecycle("restore", selectedProjects)}>{selectedCount > 1 ? t("manager.restoreN", { count: selectedCount }) : t("manager.restore")}</button>
                  <button type="button" className="ui-button ui-button--danger ui-button--sm" aria-label={t("manager.deleteSelectedAria")} disabled={busy || !selectedCount} onClick={() => setConfirmDelete(selectedProjects)}>{t("manager.deletePermanent")}</button>
                </>
              )}
            </div>
          </div>
          {busyText && <div className="omd-manager-progress" role="status" aria-live="polite"><span className="omd-manager-spinner" aria-hidden="true" /><span>{busyText}</span></div>}
          <div className="omd-manager-list" aria-label={tab === "trash" ? t("manager.listAriaTrash") : t("manager.listAria")} aria-busy={loading || busy}>
            {visible.length === 0 ? (
              <p className="omd-manager-empty">{loading ? t("manager.emptyLoading") : query ? t("manager.emptySearch") : tab === "trash" ? t("manager.emptyTrash") : t("manager.emptyProjects")}</p>
            ) : visible.map((project) => (
              <div className="omd-manager-row" key={project.id}>
                <input type="checkbox" aria-label={t("manager.selectItemAria", { title: project.title })} checked={selected.has(project.id)} disabled={busy} onChange={(event) => toggle([project.id], event.target.checked)} />
                {tab === "projects" ? (
                  <button type="button" className="omd-manager-name" title={project.title} disabled={busy} onClick={() => { onClose(); onOpen(project.id); }}>{project.title}</button>
                ) : (
                  <span className="omd-manager-name is-static" title={project.title}>{project.title}</span>
                )}
                <div className="omd-manager-row-actions">
                  {tab === "projects" ? (
                    <>
                      <button type="button" className="ui-button ui-button--ghost ui-button--sm" disabled={busy} aria-label={t("manager.renameAria", { title: project.title })} onClick={() => void beginRename(project)}>{t("manager.rename")}</button>
                      <button type="button" className="ui-button ui-button--ghost ui-button--sm" disabled={busy} aria-label={t("manager.duplicateAria", { title: project.title })} onClick={() => void duplicate(project)}>{t("manager.duplicate")}</button>
                      <button type="button" className="ui-button ui-button--ghost ui-button--sm" disabled={busy} aria-label={t("manager.trashItemAria", { title: project.title })} onClick={() => void runLifecycle("trash", [project])}>{t("manager.moveToTrash")}</button>
                    </>
                  ) : (
                    <>
                      <button type="button" className="ui-button ui-button--ghost ui-button--sm" disabled={busy} aria-label={t("manager.restoreItemAria", { title: project.title })} onClick={() => void runLifecycle("restore", [project])}>{t("manager.restore")}</button>
                      <button type="button" className="ui-button ui-button--danger ui-button--sm" disabled={busy} aria-label={t("manager.deleteItemAria", { title: project.title })} onClick={() => setConfirmDelete([project])}>{t("manager.deletePermanent")}</button>
                    </>
                  )}
                </div>
              </div>
            ))}
          </div>
          <footer className="omd-manager-foot">
            <span>{tab === "trash" ? t("manager.footerTrash") : t("manager.footerProjects")}</span>
            <button type="button" className="ui-button ui-button--ghost ui-button--sm" onClick={onClose} disabled={busy}>{t("manager.done")}</button>
          </footer>
        </div>
      </section>
      {renaming && (
        <div className="omd-manager-subdialog-backdrop">
          <form className="omd-manager-subdialog" role="dialog" aria-modal="true" aria-labelledby="omd-rename-title" onSubmit={submitRename}>
            <h3 id="omd-rename-title">{t("manager.renameTitle")}</h3>
            <label>{t("manager.projectName")}
              <input autoFocus maxLength={100} value={renaming.title} disabled={busy} onChange={(event) => setRenaming({ ...renaming, title: event.target.value })} />
            </label>
            <div className="omd-manager-subdialog-actions">
              <button type="button" className="ui-button ui-button--ghost ui-button--sm" disabled={busy} onClick={() => setRenaming(null)}>{t("manager.cancel")}</button>
              <button type="submit" className="ui-button ui-button--primary ui-button--sm" disabled={busy || !renaming.title.trim()}>{busy ? t("manager.saving") : t("manager.save")}</button>
            </div>
          </form>
        </div>
      )}
      {trashLast && (
        <div className="omd-manager-subdialog-backdrop">
          <section className="omd-manager-subdialog" role="dialog" aria-modal="true" aria-labelledby="omd-trash-last-title">
            <h3 id="omd-trash-last-title">{t("manager.trashLastTitle")}</h3>
            <p>{t("manager.trashLastBody", { title: trashLast[0].title })}</p>
            <p className="omd-manager-hint">{t("manager.trashLastHint")}</p>
            <div className="omd-manager-subdialog-actions">
              <button type="button" className="ui-button ui-button--ghost ui-button--sm" disabled={busy} onClick={() => setTrashLast(null)}>{t("manager.cancel")}</button>
              <button type="button" className="ui-button ui-button--primary ui-button--sm" disabled={busy} onClick={() => void trashLastActive()}>{t("manager.trashLastConfirm")}</button>
            </div>
          </section>
        </div>
      )}
      {keepOne && (
        <div className="omd-manager-subdialog-backdrop">
          <section className="omd-manager-subdialog" role="dialog" aria-modal="true" aria-labelledby="omd-keep-one-title">
            <h3 id="omd-keep-one-title">{t("manager.keepOneTitle")}</h3>
            <p>{t("manager.keepOneBody")}</p>
            <label>{t("manager.keepOneLabel")}
              <select value={keepOne.keepId} disabled={busy} onChange={(event) => setKeepOne({ ...keepOne, keepId: event.target.value })}>
                {active.map((project) => <option key={project.id} value={project.id}>{project.title}</option>)}
              </select>
            </label>
            <p className="omd-manager-hint">{t("manager.keepOneHint", { count: keepOne.targets.length - 1 })}</p>
            <div className="omd-manager-subdialog-actions">
              <button type="button" className="ui-button ui-button--ghost ui-button--sm" disabled={busy} onClick={() => setKeepOne(null)}>{t("manager.cancel")}</button>
              <button type="button" className="ui-button ui-button--primary ui-button--sm" disabled={busy} onClick={() => {
                const targets = keepOne.targets.filter((project) => project.id !== keepOne.keepId);
                setKeepOne(null);
                void runLifecycle("trash", targets);
              }}>{t("manager.keepOneConfirm", { count: keepOne.targets.length - 1 })}</button>
            </div>
          </section>
        </div>
      )}
      {confirmDelete && (
        <div className="omd-manager-subdialog-backdrop">
          <section className="omd-manager-subdialog" role="alertdialog" aria-modal="true" aria-labelledby="omd-delete-title" aria-describedby="omd-delete-description">
            <h3 id="omd-delete-title">{t("manager.deleteTitle")}</h3>
            <p id="omd-delete-description">{confirmDelete.length === 1
              ? t("manager.deleteBodyOne", { title: confirmDelete[0].title })
              : t("manager.deleteBodyMany", { count: confirmDelete.length })}</p>
            <p className="omd-manager-hint">{t("manager.deleteHint")}</p>
            <div className="omd-manager-subdialog-actions">
              <button type="button" className="ui-button ui-button--ghost ui-button--sm" disabled={busy} onClick={() => setConfirmDelete(null)}>{t("manager.cancel")}</button>
              <button type="button" className="ui-button ui-button--danger ui-button--sm" disabled={busy} onClick={() => { const targets = confirmDelete; setConfirmDelete(null); void runLifecycle("delete", targets); }}>{t("manager.deleteConfirm")}</button>
            </div>
          </section>
        </div>
      )}
    </div>
  );
}
