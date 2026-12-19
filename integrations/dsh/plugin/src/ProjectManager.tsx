import React, { useEffect, useRef, useState } from "react";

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
type Notice = { kind: "error" | "status"; text: string };

function newRequestId(action: string): string {
  const token = typeof crypto !== "undefined" && "randomUUID" in crypto
    ? crypto.randomUUID()
    : Math.random().toString(36).slice(2) + Date.now().toString(36);
  return "dsh-" + action + "-" + token;
}

function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : "Project action failed";
}

async function manageProject(input: Record<string, unknown>): Promise<Record<string, unknown>> {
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
    const message = typeof payload?.error === "string" ? payload.error : "Project action failed";
    throw new Error(message);
  }
  return payload ?? {};
}

async function createReplacementProject(expectedProjectId: string): Promise<void> {
  const statusResponse = await fetch("/openmotion-dsh/data/motion-api/project/status", { cache: "no-store" });
  let status: Record<string, unknown> | null = null;
  try {
    const value: unknown = await statusResponse.json();
    if (value && typeof value === "object") status = value as Record<string, unknown>;
  } catch {}
  if (!statusResponse.ok) {
    throw new Error(typeof status?.error === "string" ? status.error : "Project action failed");
  }
  if (typeof status?.revision !== "string") throw new Error("Could not read the current project state");
  if (status.projectId !== expectedProjectId) throw new Error("The active project changed. Refresh and try again.");
  const response = await fetch("/openmotion-dsh/data/motion-api/projects", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      expectedRevision: status.revision,
      expectedProjectId,
      title: "New project",
      requestId: newRequestId("new-project"),
    }),
  });
  let payload: Record<string, unknown> | null = null;
  try {
    const value: unknown = await response.json();
    if (value && typeof value === "object") payload = value as Record<string, unknown>;
  } catch {}
  if (!response.ok) {
    throw new Error(typeof payload?.error === "string" ? payload.error : "Could not create a replacement project");
  }
}

export function ProjectManager({ projects, loading, currentProjectId, onClose, onOpen, reload }: ManagerProps) {
  const [tab, setTab] = useState<"projects" | "trash">("projects");
  const [query, setQuery] = useState("");
  const [selected, setSelected] = useState<Set<string>>(() => new Set());
  const [busy, setBusy] = useState(false);
  const [busyText, setBusyText] = useState("");
  const [notice, setNotice] = useState<Notice | null>(null);
  const [renaming, setRenaming] = useState<{ project: ProjectSummary; title: string; expectedTitle: string } | null>(null);
  const [confirmDelete, setConfirmDelete] = useState<ProjectSummary[] | null>(null);
  const [keepOne, setKeepOne] = useState<KeepOneDialog | null>(null);
  const [trashLast, setTrashLast] = useState<ProjectSummary[] | null>(null);
  const selectAll = useRef<HTMLInputElement>(null);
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
    setNotice(null);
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
    setBusyText("Loading project title…");
    setNotice(null);
    try {
      const info = await manageProject({ action: "info", projectId: project.id });
      const title = typeof info.title === "string" ? info.title : project.title;
      setRenaming({ project, title, expectedTitle: title });
    } catch (error) {
      setNotice({ kind: "error", text: "Project action failed: " + errorMessage(error) });
    } finally { setBusy(false); setBusyText(""); }
  }

  async function submitRename(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!renaming || busy) return;
    const title = renaming.title.trim();
    if (!title || title.length > 100 || /[\x00-\x1f]/.test(title)) {
      setNotice({ kind: "error", text: "Use a project name with 1–100 characters." });
      return;
    }
    setBusy(true);
    setBusyText("Renaming project…");
    setNotice(null);
    try {
      await manageProject({
        action: "rename",
        projectId: renaming.project.id,
        title,
        expectedTitle: renaming.expectedTitle,
        requestId: newRequestId("rename"),
      });
      setRenaming(null);
      await reload();
      setNotice({ kind: "status", text: "Project renamed" });
    } catch (error) {
      setNotice({ kind: "error", text: "Project action failed: " + errorMessage(error) });
    } finally { setBusy(false); setBusyText(""); }
  }

  async function duplicate(project: ProjectSummary) {
    if (busy) return;
    setBusy(true);
    setBusyText("Duplicating project…");
    setNotice(null);
    try {
      await manageProject({
        action: "duplicate",
        projectId: project.id,
        requestId: newRequestId("duplicate"),
        title: (project.title + " (copy)").slice(0, 100),
      });
      await reload();
      setNotice({ kind: "status", text: "Project duplicated" });
    } catch (error) {
      setNotice({ kind: "error", text: "Project action failed: " + errorMessage(error) });
    } finally { setBusy(false); setBusyText(""); }
  }

  async function runLifecycle(action: LifecycleAction, targets: ProjectSummary[]) {
    if (busy || !targets.length) return;
    if (action === "trash" && targets.length === active.length) {
      if (active.length > 1) {
        const keepId = active.find((project) => project.id === currentProjectId)?.id ?? active[0].id;
        setNotice(null);
        setKeepOne({ targets, keepId });
        return;
      }
      setNotice(null);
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
    setNotice(null);
    try {
      setBusyText("Creating a blank replacement project…");
      await createReplacementProject(targets[0].id);
      setBusyText("Moving the last active project to Trash…");
      await manageProject({ action: "trash", projectId: targets[0].id, requestId: newRequestId("trash") });
      setSelected(new Set());
      setBusyText("Refreshing project list…");
      await reload();
      setNotice({ kind: "status", text: "Project moved to Trash. A new blank project is ready." });
    } catch (error) {
      await reload();
      setNotice({ kind: "error", text: "Project action failed: " + errorMessage(error) });
    } finally {
      setBusy(false);
      setBusyText("");
    }
  }

  async function performLifecycle(action: LifecycleAction, targets: ProjectSummary[]) {
    setBusy(true);
    setBusyText(`${action === "trash" ? "Moving" : action === "restore" ? "Restoring" : "Deleting"} 1 of ${targets.length}…`);
    setNotice(null);
    const completed = new Set<string>();
    const failed = new Set<string>();
    let failure = "";
    try {
      for (let index = 0; index < targets.length; index++) {
        setBusyText(`${action === "trash" ? "Moving" : action === "restore" ? "Restoring" : "Deleting"} ${index + 1} of ${targets.length}…`);
        const target = targets[index];
        try {
          await manageProject({ action, projectId: target.id, requestId: newRequestId(action) });
          completed.add(target.id);
        } catch (error) {
          failed.add(target.id);
          if (!failure) failure = errorMessage(error);
        }
      }
      if (completed.size) {
        setSelected(new Set(failed));
        setBusyText("Refreshing project list…");
        await reload();
      }
      if (failed.size) {
        setNotice({ kind: "error", text: completed.size
          ? `Updated ${completed.size}; ${failed.size} failed: ${failure}`
          : `Project action failed: ${failure}` });
      } else {
        const message = action === "trash"
          ? (completed.size > 1 ? `Projects moved to Trash: ${completed.size}` : "Project moved to Trash")
          : action === "restore"
            ? (completed.size > 1 ? `Projects restored: ${completed.size}` : "Project restored")
            : (completed.size > 1 ? `Projects permanently deleted: ${completed.size}` : "Project permanently deleted");
        setNotice({ kind: "status", text: message });
      }
    } finally {
      setBusy(false);
      setBusyText("");
    }
  }

  return (
    <div className="omd-manager-backdrop">
      <section className="omd-manager" role="dialog" aria-modal="true" aria-labelledby="omd-project-manager-title">
        <header className="omd-manager-head">
          <div>
            <p className="omd-manager-kicker">OpenMotion / Projects</p>
            <h2 id="omd-project-manager-title">All projects</h2>
            <p className="omd-manager-hint">Select project checkboxes to move, restore or delete several at once.</p>
          </div>
          <button type="button" className="ui-button ui-button--ghost ui-button--sm" onClick={onClose} disabled={busy} aria-label="Close project manager">Close</button>
        </header>
        <div className="omd-manager-tabs" role="tablist" aria-label="Project status">
          <button type="button" role="tab" id="omd-projects-tab" aria-selected={tab === "projects"} aria-controls="omd-manager-panel" className={"omd-manager-tab" + (tab === "projects" ? " is-active" : "")} onClick={() => chooseTab("projects")}>Projects <span>{active.length}</span></button>
          <button type="button" role="tab" id="omd-trash-tab" aria-selected={tab === "trash"} aria-controls="omd-manager-panel" className={"omd-manager-tab" + (tab === "trash" ? " is-active" : "")} onClick={() => chooseTab("trash")}>Trash <span>{trashed.length}</span></button>
        </div>
        <div id="omd-manager-panel" role="tabpanel" aria-labelledby={tab === "trash" ? "omd-trash-tab" : "omd-projects-tab"}>
          <label className="omd-manager-search">
            <span className="omd-sr">Search all projects</span>
            <input type="search" aria-label="Search all projects" placeholder="Search projects…" value={query} onChange={(event) => setQuery(event.target.value)} autoFocus />
          </label>
          <div className="omd-manager-toolbar">
            <label className="omd-manager-selectall">
              <input ref={selectAll} type="checkbox" aria-label="Select visible projects" checked={allVisibleSelected} disabled={busy || !visible.length} onChange={(event) => toggle(visible.map((project) => project.id), event.target.checked)} />
              <span>{selectedCount ? `${selectedCount} selected` : "Select all"}</span>
            </label>
            {selected.size > 0 && <button type="button" className="ui-button ui-button--accent ui-button--sm omd-manager-clear" disabled={busy} onClick={() => setSelected(new Set())}>Clear project selection</button>}
            <div className="omd-manager-actions">
              {tab === "projects" ? (
                <button type="button" className="ui-button ui-button--danger ui-button--sm omd-manager-bulk" aria-label="Move selected projects to Trash" disabled={busy || !selectedCount} onClick={() => void runLifecycle("trash", selectedProjects)}>{selectedCount > 1 ? `Move ${selectedCount} to trash` : "Move to trash"}</button>
              ) : (
                <>
                  <button type="button" className="ui-button ui-button--sm omd-manager-bulk" aria-label="Restore selected projects" disabled={busy || !selectedCount} onClick={() => void runLifecycle("restore", selectedProjects)}>{selectedCount > 1 ? `Restore ${selectedCount}` : "Restore"}</button>
                  <button type="button" className="ui-button ui-button--danger ui-button--sm" aria-label="Delete selected projects permanently" disabled={busy || !selectedCount} onClick={() => setConfirmDelete(selectedProjects)}>Delete permanently</button>
                </>
              )}
            </div>
          </div>
          {busyText && <div className="omd-manager-progress" role="status" aria-live="polite"><span className="omd-manager-spinner" aria-hidden="true" /><span>{busyText}</span></div>}
          {notice && <div className={"omd-manager-notice " + (notice.kind === "error" ? "is-error" : "is-status")} role={notice.kind === "error" ? "alert" : "status"}>{notice.text}</div>}
          <div className="omd-manager-list" aria-label={tab === "trash" ? "Trash" : "Project list"} aria-busy={loading || busy}>
            {visible.length === 0 ? (
              <p className="omd-manager-empty">{loading ? "Loading projects…" : query ? "No matching projects" : tab === "trash" ? "Trash is empty" : "Create a project with your Agent to start editing."}</p>
            ) : visible.map((project) => (
              <div className="omd-manager-row" key={project.id}>
                <input type="checkbox" aria-label={`Select ${project.title}`} checked={selected.has(project.id)} disabled={busy} onChange={(event) => toggle([project.id], event.target.checked)} />
                {tab === "projects" ? (
                  <button type="button" className="omd-manager-name" title={project.title} disabled={busy} onClick={() => { onClose(); onOpen(project.id); }}>{project.title}</button>
                ) : (
                  <span className="omd-manager-name is-static" title={project.title}>{project.title}</span>
                )}
                <div className="omd-manager-row-actions">
                  {tab === "projects" ? (
                    <>
                      <button type="button" className="ui-button ui-button--ghost ui-button--sm" disabled={busy} aria-label={`Rename ${project.title}`} onClick={() => void beginRename(project)}>Rename</button>
                      <button type="button" className="ui-button ui-button--ghost ui-button--sm" disabled={busy} aria-label={`Duplicate ${project.title}`} onClick={() => void duplicate(project)}>Duplicate</button>
                      <button type="button" className="ui-button ui-button--ghost ui-button--sm" disabled={busy} aria-label={`Move ${project.title} to Trash`} onClick={() => void runLifecycle("trash", [project])}>Move to trash</button>
                    </>
                  ) : (
                    <>
                      <button type="button" className="ui-button ui-button--ghost ui-button--sm" disabled={busy} aria-label={`Restore ${project.title}`} onClick={() => void runLifecycle("restore", [project])}>Restore</button>
                      <button type="button" className="ui-button ui-button--danger ui-button--sm" disabled={busy} aria-label={`Delete ${project.title} permanently`} onClick={() => setConfirmDelete([project])}>Delete permanently</button>
                    </>
                  )}
                </div>
              </div>
            ))}
          </div>
          <footer className="omd-manager-foot">
            <span>{tab === "trash" ? "Projects in Trash can be restored. Permanent deletion cannot be undone." : "Changes apply to your local OpenMotion workspace."}</span>
            <button type="button" className="ui-button ui-button--ghost ui-button--sm" onClick={onClose} disabled={busy}>Done</button>
          </footer>
        </div>
      </section>
      {renaming && (
        <div className="omd-manager-subdialog-backdrop">
          <form className="omd-manager-subdialog" role="dialog" aria-modal="true" aria-labelledby="omd-rename-title" onSubmit={submitRename}>
            <h3 id="omd-rename-title">Rename project</h3>
            <label>Project name
              <input autoFocus maxLength={100} value={renaming.title} disabled={busy} onChange={(event) => setRenaming({ ...renaming, title: event.target.value })} />
            </label>
            <div className="omd-manager-subdialog-actions">
              <button type="button" className="ui-button ui-button--ghost ui-button--sm" disabled={busy} onClick={() => setRenaming(null)}>Cancel</button>
              <button type="submit" className="ui-button ui-button--primary ui-button--sm" disabled={busy || !renaming.title.trim()}>{busy ? "Saving…" : "Save"}</button>
            </div>
          </form>
        </div>
      )}
      {trashLast && (
        <div className="omd-manager-subdialog-backdrop">
          <section className="omd-manager-subdialog" role="dialog" aria-modal="true" aria-labelledby="omd-trash-last-title">
            <h3 id="omd-trash-last-title">Move the last active project to Trash?</h3>
            <p>OpenMotion needs at least one active project. It will create a new blank project first, then move “{trashLast[0].title}” to Trash.</p>
            <p className="omd-manager-hint">You can permanently delete the old project from Trash afterward.</p>
            <div className="omd-manager-subdialog-actions">
              <button type="button" className="ui-button ui-button--ghost ui-button--sm" disabled={busy} onClick={() => setTrashLast(null)}>Cancel</button>
              <button type="button" className="ui-button ui-button--primary ui-button--sm" disabled={busy} onClick={() => void trashLastActive()}>Create blank project and move to Trash</button>
            </div>
          </section>
        </div>
      )}
      {keepOne && (
        <div className="omd-manager-subdialog-backdrop">
          <section className="omd-manager-subdialog" role="dialog" aria-modal="true" aria-labelledby="omd-keep-one-title">
            <h3 id="omd-keep-one-title">Leave one project active</h3>
            <p>OpenMotion needs at least one project outside Trash. Choose the project to keep:</p>
            <label>Project to keep
              <select value={keepOne.keepId} disabled={busy} onChange={(event) => setKeepOne({ ...keepOne, keepId: event.target.value })}>
                {active.map((project) => <option key={project.id} value={project.id}>{project.title}</option>)}
              </select>
            </label>
            <p className="omd-manager-hint">The other selected {keepOne.targets.length - 1 === 1 ? "project" : "projects"} will move to Trash.</p>
            <div className="omd-manager-subdialog-actions">
              <button type="button" className="ui-button ui-button--ghost ui-button--sm" disabled={busy} onClick={() => setKeepOne(null)}>Cancel</button>
              <button type="button" className="ui-button ui-button--primary ui-button--sm" disabled={busy} onClick={() => {
                const targets = keepOne.targets.filter((project) => project.id !== keepOne.keepId);
                setKeepOne(null);
                void runLifecycle("trash", targets);
              }}>{`Move ${keepOne.targets.length - 1} ${keepOne.targets.length - 1 === 1 ? "project" : "projects"} to Trash`}</button>
            </div>
          </section>
        </div>
      )}
      {confirmDelete && (
        <div className="omd-manager-subdialog-backdrop">
          <section className="omd-manager-subdialog" role="alertdialog" aria-modal="true" aria-labelledby="omd-delete-title" aria-describedby="omd-delete-description">
            <h3 id="omd-delete-title">Delete permanently?</h3>
            <p id="omd-delete-description">{confirmDelete.length === 1
              ? `This permanently deletes “${confirmDelete[0].title}” and its local files.`
              : `This permanently deletes ${confirmDelete.length} selected projects and their local files.`}</p>
            <p className="omd-manager-hint">This cannot be undone.</p>
            <div className="omd-manager-subdialog-actions">
              <button type="button" className="ui-button ui-button--ghost ui-button--sm" disabled={busy} onClick={() => setConfirmDelete(null)}>Cancel</button>
              <button type="button" className="ui-button ui-button--danger ui-button--sm" disabled={busy} onClick={() => { const targets = confirmDelete; setConfirmDelete(null); void runLifecycle("delete", targets); }}>Delete permanently</button>
            </div>
          </section>
        </div>
      )}
    </div>
  );
}
