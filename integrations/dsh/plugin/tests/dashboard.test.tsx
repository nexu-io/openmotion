import React, { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, expect, it, vi } from "vitest";
import { Dashboard } from "../src/client";
import { configureStudio } from "../src/studio";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
let root: Root | undefined;
afterEach(() => {
  act(() => root?.unmount());
  document.body.replaceChildren();
  localStorage.clear();
  vi.unstubAllGlobals();
});

function mount(openProject = vi.fn()) {
  configureStudio("http://127.0.0.1:4173");
  const container = document.createElement("div");
  document.body.append(container);
  root = createRoot(container);
  act(() => root!.render(<Dashboard begin={vi.fn()} openConversation={vi.fn()} openProject={openProject} />));
  return openProject;
}

type TestProject = { id: string; title: string; trashedAt?: number };

function managerBackend(initial: TestProject[], beforeAction?: (args: Record<string, any>) => Promise<void> | void, splitCatalog = false) {
  let projects = initial.map(project => ({ ...project }));
  const posts: { name: string; arguments: Record<string, unknown> }[] = [];
  const creates: Record<string, any>[] = [];
  let copies = 0;
  let created = 0;
  const fetcher = vi.fn(async (url: string, init?: RequestInit) => {
    if (url.includes("template-catalog")) return Response.json({ items: [] });
    if (url.includes("/motion-api/project/status")) return Response.json({ revision: "a".repeat(64), projectId: projects.find(project => !project.trashedAt)?.id || "" });
    if (url.includes("/motion-api/projects") && init?.method === "POST") {
      const body = JSON.parse(String(init.body || "{}")); creates.push(body); created += 1;
      projects.push({ id: "new-" + created, title: body.title || "New project" });
      return Response.json({ projectId: "new-" + created }, { status: 201 });
    }
    if (url.includes("/phase1/call")) {
      const payload = JSON.parse(String(init?.body || "{}")) as { name: string; arguments: Record<string, any> };
      posts.push(payload);
      const args = payload.arguments;
      await beforeAction?.(args);
      const target = projects.find(project => project.id === args.projectId);
      if (args.action === "info") return Response.json({ title: target?.title || "", path: "/tmp/" + args.projectId });
      if (args.action === "trash") {
        if (!target) return Response.json({ error: "PROJECT_NOT_FOUND" }, { status: 400 });
        if (projects.filter(project => !project.trashedAt).length <= 1) return Response.json({ error: "PROJECT_DELETE_LAST_ACTIVE" }, { status: 400 });
        target.trashedAt = Date.now();
        return Response.json({ projectId: args.projectId, activeProjectId: projects.find(project => !project.trashedAt)?.id || "" });
      }
      if (args.action === "restore") { delete target!.trashedAt; return Response.json({ projectId: args.projectId }); }
      if (args.action === "delete") { projects = projects.filter(project => project.id !== args.projectId); return Response.json({ projectId: args.projectId, deleted: true }); }
      if (args.action === "rename") {
        if (!target || target.title !== args.expectedTitle) return Response.json({ error: "PROJECT_NAME_CONFLICT" }, { status: 400 });
        target.title = args.title; return Response.json({ projectId: args.projectId, title: target.title });
      }
      if (args.action === "duplicate") { copies += 1; projects.push({ id: "copy-" + copies, title: args.title }); return Response.json({ projectId: "copy-" + copies }); }
      return Response.json({ error: "Unsupported project action" }, { status: 400 });
    }
    if (url.includes("/motion-api/projects")) {
      const snapshot = projects.map(project => ({ ...project }));
      if (!splitCatalog) return Response.json({ projects: snapshot });
      return Response.json({
        activeId: snapshot.find(project => !project.trashedAt)?.id || "",
        projects: snapshot.filter(project => !project.trashedAt),
        trashedProjects: snapshot.filter(project => project.trashedAt),
        sessions: [],
      });
    }
    return Response.json({});
  });
  vi.stubGlobal("fetch", fetcher);
  return { fetcher, posts, creates };
}

function buttonByText(text: string) {
  const button = [...document.querySelectorAll("button")].find(element => element.textContent?.trim() === text);
  if (!button) throw new Error("Missing button: " + text);
  return button as HTMLButtonElement;
}
function buttonByLabel(label: string) {
  const button = document.querySelector('button[aria-label="' + label + '"]');
  if (!button) throw new Error("Missing labeled button: " + label);
  return button as HTMLButtonElement;
}
function checkboxByLabel(label: string) {
  const input = document.querySelector('input[type="checkbox"][aria-label="' + label + '"]');
  if (!input) throw new Error("Missing checkbox: " + label);
  return input as HTMLInputElement;
}
async function flush() { await act(async () => { await new Promise(resolve => setTimeout(resolve, 0)); }); }

it("omits unknown duration badges and resolves local template covers", async () => {
  vi.stubGlobal("fetch", vi.fn(async (url: string) => Response.json(url.includes("template-catalog")
    ? { items: [{ id: "unknown", title: "Unknown duration", posterUrl: "/api/templates/example/poster" }, { id: "known", title: "Known duration", duration: 20 }] }
    : { projects: [] })));
  await act(async () => mount());
  expect(document.querySelectorAll(".omd-duration")).toHaveLength(1);
  expect(document.querySelector(".omd-duration")?.textContent).toBe("20s");
  expect(document.body.textContent).not.toContain("NaN");
  expect(document.querySelector(".omd-template-art img")?.getAttribute("src")).toBe("http://127.0.0.1:4173/api/templates/example/poster");
});

it("shows projects while templates are pending and recovers templates independently", async () => {
  let finishTemplates!: (response: Response) => void;
  const templates = new Promise<Response>(resolve => { finishTemplates = resolve; });
  let failTemplates = true;
  const fetcher = vi.fn((url: string) => {
    if (url.includes("template-catalog")) return failTemplates ? templates : Promise.resolve(Response.json({ items: [{ id: "t", title: "Recovered template" }] }));
    return Promise.resolve(Response.json({ projects: [{ id: "p", title: "Saved project" }, { id: "trash", title: "Trashed project", trashedAt: 123 }] }));
  });
  vi.stubGlobal("fetch", fetcher);
  mount();
  expect(document.querySelectorAll("[aria-label='Projects'] .ui-skeleton").length).toBeGreaterThan(0);
  await act(async () => {});
  expect(document.body.textContent).toContain("Saved project");
  expect(document.body.textContent).not.toContain("Trashed project");
  expect(document.querySelector("[aria-label='Templates']")?.getAttribute("aria-busy")).toBe("true");
  expect(document.querySelectorAll("[aria-label='Templates'] .ui-skeleton").length).toBeGreaterThan(0);
  await act(async () => finishTemplates(new Response("unavailable", { status: 503 })));
  expect(document.body.textContent).toContain("Saved project");
  expect(document.querySelector("[aria-label='Templates'] [role=alert]")?.textContent).toContain("Could not load templates");
  failTemplates = false;
  await act(async () => (document.querySelector("[aria-label='Templates'] [role=alert] button") as HTMLButtonElement).click());
  expect(document.body.textContent).toContain("Recovered template");
  expect(fetcher.mock.calls.filter(([url]) => !url.includes("template-catalog"))).toHaveLength(1);
});

it("keeps templates usable when projects fail and retries only projects", async () => {
  let failProjects = true;
  const fetcher = vi.fn(async (url: string) => {
    if (url.includes("template-catalog")) return Response.json({ items: [{ id: "t", title: "Available template" }] });
    return failProjects ? new Response("unavailable", { status: 503 }) : Response.json({ projects: [{ id: "p", title: "Recovered project" }] });
  });
  vi.stubGlobal("fetch", fetcher);
  await act(async () => mount());
  expect(document.body.textContent).toContain("Available template");
  expect(document.querySelector("[aria-label='Projects'] [role=alert]")?.textContent).toContain("Could not load projects");
  failProjects = false;
  await act(async () => (document.querySelector("[aria-label='Projects'] [role=alert] button") as HTMLButtonElement).click());
  expect(document.body.textContent).toContain("Recovered project");
  expect(fetcher.mock.calls.filter(([url]) => url.includes("template-catalog"))).toHaveLength(1);
});

function setInputValue(input: HTMLInputElement, value: string) {
  const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!;
  setter.call(input, value);
  input.dispatchEvent(new Event("input", { bubbles: true }));
}

it("opens a project manager and moves a selected project to Trash", async () => {
  const backend = managerBackend([
    { id: "alpha", title: "Alpha" },
    { id: "beta", title: "Beta" },
    { id: "gamma", title: "Gamma" },
    { id: "old", title: "Old", trashedAt: 123 },
  ]);
  await act(async () => mount());
  await flush();
  await act(async () => { buttonByText("Manage projects").click(); });
  expect(document.querySelector("[role=dialog][aria-labelledby=omd-project-manager-title]")).not.toBeNull();
  expect(document.querySelector("#omd-projects-tab")?.textContent?.replace(/\s+/g, " ")).toContain("Projects 3");
  expect(document.querySelector("#omd-trash-tab")?.textContent?.replace(/\s+/g, " ")).toContain("Trash 1");
  await act(async () => { checkboxByLabel("Select Beta").click(); });
  expect(document.body.textContent).toContain("1 selected");
  expect(buttonByText("Clear project selection").className).toContain("ui-button--accent");
  expect(buttonByLabel("Move selected projects to Trash").className).toContain("ui-button--danger");
  await act(async () => { buttonByLabel("Move selected projects to Trash").click(); });
  await flush();
  await flush();
  expect(backend.posts).toHaveLength(1);
  expect(backend.posts[0].name).toBe("openmotion_manage_project");
  expect(backend.posts[0].arguments).toMatchObject({ action: "trash", projectId: "beta" });
  expect(String(backend.posts[0].arguments.requestId)).toMatch(/^dsh-trash-/);
  expect(document.querySelector('input[aria-label="Select Beta"]')).toBeNull();
  expect(document.body.textContent).toContain("Project moved to Trash");
  expect(buttonByLabel("Move selected projects to Trash").disabled).toBe(true);
  const toast = document.querySelector<HTMLElement>(".motion-inline-toast");
  expect(toast?.textContent).toBe("Project moved to Trash");
  expect(toast?.hidden).toBe(false);
  expect(toast?.getAttribute("role")).toBe("status");
  expect(document.querySelector(".omd-manager")?.textContent).not.toContain("Project moved to Trash");
});

it("restores a selected project from Trash and updates the tab counts", async () => {
  const backend = managerBackend([
    { id: "alpha", title: "Alpha" },
    { id: "beta", title: "Beta", trashedAt: 123 },
  ]);
  await act(async () => mount());
  await flush();
  await act(async () => { buttonByText("Manage projects").click(); });
  await act(async () => { (document.querySelector("#omd-trash-tab") as HTMLButtonElement).click(); });
  await act(async () => { checkboxByLabel("Select Beta").click(); });
  await act(async () => { buttonByLabel("Restore selected projects").click(); });
  await flush();
  await flush();
  expect(backend.posts.map(post => [post.arguments.action, post.arguments.projectId])).toEqual([["restore", "beta"]]);
  expect(document.body.textContent).toContain("Project restored");
  expect(document.body.textContent).toContain("Trash is empty");
  expect(document.querySelector("#omd-trash-tab")?.textContent?.replace(/\s+/g, " ")).toContain("Trash 0");
  await act(async () => { (document.querySelector("#omd-projects-tab") as HTMLButtonElement).click(); });
  expect(document.querySelector('input[aria-label="Select Beta"]')).not.toBeNull();
});

it("requires confirmation before permanently deleting selected Trash items", async () => {
  const backend = managerBackend([
    { id: "alpha", title: "Alpha" },
    { id: "beta", title: "Beta", trashedAt: 123 },
  ]);
  await act(async () => mount());
  await flush();
  await act(async () => { buttonByText("Manage projects").click(); });
  await act(async () => { (document.querySelector("#omd-trash-tab") as HTMLButtonElement).click(); });
  await act(async () => { checkboxByLabel("Select Beta").click(); });
  await act(async () => { buttonByLabel("Delete selected projects permanently").click(); });
  let dialog = document.querySelector("[role=alertdialog]");
  expect(dialog?.textContent).toContain("Delete permanently?");
  expect(dialog?.textContent).toContain("Beta");
  await act(async () => {
    [...dialog!.querySelectorAll("button")].find(button => button.textContent?.trim() === "Cancel")!.click();
  });
  expect(document.querySelector("[role=alertdialog]")).toBeNull();
  expect(backend.posts).toHaveLength(0);
  await act(async () => { buttonByLabel("Delete selected projects permanently").click(); });
  await act(async () => {
    dialog = document.querySelector("[role=alertdialog]");
    [...dialog!.querySelectorAll("button")].find(button => button.textContent?.trim() === "Delete permanently")!.click();
  });
  await flush();
  await flush();
  expect(backend.posts[0].arguments).toMatchObject({ action: "delete", projectId: "beta" });
  expect(String(backend.posts[0].arguments.requestId)).toMatch(/^dsh-delete-/);
  expect(document.body.textContent).toContain("Trash is empty");
  expect(document.body.textContent).toContain("Project permanently deleted");
});

it("renames with the expected title and duplicates a project", async () => {
  const backend = managerBackend([{ id: "alpha", title: "Alpha" }]);
  await act(async () => mount());
  await flush();
  await act(async () => { buttonByText("Manage projects").click(); });
  await act(async () => { buttonByLabel("Rename Alpha").click(); });
  await flush();
  const renameDialog = document.querySelector(".omd-manager-subdialog");
  expect(renameDialog?.textContent).toContain("Rename project");
  const input = renameDialog!.querySelector("input") as HTMLInputElement;
  expect(input.value).toBe("Alpha");
  await act(async () => { setInputValue(input, "Alpha Renamed"); });
  await act(async () => { buttonByText("Save").click(); });
  await flush();
  await flush();
  expect(backend.posts[0].arguments).toMatchObject({ action: "info", projectId: "alpha" });
  expect(backend.posts[1].arguments).toMatchObject({ action: "rename", projectId: "alpha", title: "Alpha Renamed", expectedTitle: "Alpha" });
  expect(String(backend.posts[1].arguments.requestId)).toMatch(/^dsh-rename-/);
  expect(document.body.textContent).toContain("Project renamed");
  expect(document.querySelector('input[aria-label="Select Alpha Renamed"]')).not.toBeNull();
  await act(async () => { buttonByLabel("Duplicate Alpha Renamed").click(); });
  await flush();
  await flush();
  expect(backend.posts[2].arguments).toMatchObject({ action: "duplicate", projectId: "alpha", title: "Alpha Renamed (copy)" });
  expect(document.body.textContent).toContain("Project duplicated");
  expect(document.querySelector('input[aria-label="Select Alpha Renamed (copy)"]')).not.toBeNull();
});

it("filters rows and creates a blank replacement when the last active project is moved to Trash", async () => {
  const backend = managerBackend([{ id: "alpha", title: "Alpha" }, { id: "beta", title: "Beta" }]);
  await act(async () => mount());
  await flush();
  await act(async () => { buttonByText("Manage projects").click(); });
  const search = document.querySelector('input[type="search"]') as HTMLInputElement;
  await act(async () => { setInputValue(search, "Beta"); });
  expect(document.querySelector('input[aria-label="Select Beta"]')).not.toBeNull();
  expect(document.querySelector('input[aria-label="Select Alpha"]')).toBeNull();
  await act(async () => { checkboxByLabel("Select visible projects").click(); });
  await act(async () => { buttonByLabel("Move selected projects to Trash").click(); });
  await flush();
  await flush();
  expect(backend.posts[0].arguments).toMatchObject({ action: "trash", projectId: "beta" });
  await act(async () => { setInputValue(search, ""); });
  await act(async () => { checkboxByLabel("Select visible projects").click(); });
  await act(async () => { buttonByLabel("Move selected projects to Trash").click(); });
  const lastDialog = document.querySelector("[role=dialog][aria-labelledby=omd-trash-last-title]") as HTMLElement | null;
  expect(lastDialog).not.toBeNull();
  expect(lastDialog!.textContent).toContain("Move the last active project to Trash?");
  expect(lastDialog!.textContent).toContain("new blank project");
  expect(backend.posts).toHaveLength(1);
  await act(async () => {
    [...lastDialog!.querySelectorAll("button")].find(button => button.textContent?.includes("Create blank project and move to Trash"))!.click();
  });
  await flush();
  await flush();
  await flush();
  expect(backend.creates).toHaveLength(1);
  expect(backend.creates[0]).toMatchObject({ expectedRevision: "a".repeat(64), expectedProjectId: "alpha", title: "New project" });
  expect(backend.creates[0].requestId).toMatch(/^dsh-new-project-/);
  expect(backend.posts[1].arguments).toMatchObject({ action: "trash", projectId: "alpha" });
  expect(document.querySelector('input[aria-label="Select New project"]')).not.toBeNull();
  expect(document.body.textContent).toContain("Project moved to Trash. A new blank project is ready.");
});

it("offers a keep-one chooser instead of a dead-end error when selecting all active projects", async () => {
  localStorage.setItem("openmotion-dsh-project", "beta");
  const backend = managerBackend([
    { id: "alpha", title: "Alpha" },
    { id: "beta", title: "Beta" },
    { id: "gamma", title: "Gamma" },
  ]);
  await act(async () => mount());
  await flush();
  await act(async () => { buttonByText("Manage projects").click(); });
  await act(async () => { checkboxByLabel("Select visible projects").click(); });
  expect(document.querySelector("#omd-projects-tab")?.textContent?.replace(/\s+/g, " ")).toContain("Projects 3");
  expect(document.querySelector(".omd-manager-toolbar")?.textContent).toContain("3 selected");
  await act(async () => { buttonByLabel("Move selected projects to Trash").click(); });
  const chooser = document.querySelector("[role=dialog][aria-labelledby=omd-keep-one-title]") as HTMLElement | null;
  expect(chooser).not.toBeNull();
  expect(chooser?.textContent).toContain("Leave one project active");
  const keeper = chooser!.querySelector("select") as HTMLSelectElement;
  expect(keeper.value).toBe("beta");
  expect([...keeper.options].map(option => option.value)).toEqual(["alpha", "beta", "gamma"]);
  expect(chooser!.textContent).toContain("Move 2 projects to Trash");
  expect(backend.posts).toHaveLength(0);
  await act(async () => {
    keeper.value = "gamma";
    keeper.dispatchEvent(new Event("change", { bubbles: true }));
  });
  await act(async () => {
    [...chooser!.querySelectorAll("button")].find(button => button.textContent?.includes("to Trash"))!.click();
  });
  await flush();
  await flush();
  expect(backend.posts.map(post => post.arguments.projectId)).toEqual(["alpha", "beta"]);
  expect(backend.posts.map(post => post.arguments.action)).toEqual(["trash", "trash"]);
  expect(document.querySelector('input[aria-label="Select Gamma"]')).not.toBeNull();
  expect(document.querySelector('input[aria-label="Select Alpha"]')).toBeNull();
  expect(document.body.textContent).toContain("Projects moved to Trash: 2");
});

it("shows named progress while a bulk trash action is in flight", async () => {
  let release!: () => void;
  const gate = new Promise<void>(resolve => { release = resolve; });
  const backend = managerBackend([
    { id: "alpha", title: "Alpha" },
    { id: "beta", title: "Beta" },
  ], async (args) => { if (args.action === "trash") await gate; });
  await act(async () => mount());
  await flush();
  await act(async () => { buttonByText("Manage projects").click(); });
  await act(async () => { checkboxByLabel("Select Alpha").click(); });
  await act(async () => { buttonByLabel("Move selected projects to Trash").click(); });
  await flush();
  expect(document.querySelector(".omd-manager-progress")?.textContent).toContain("Moving 1 of 1…");
  expect(document.querySelector(".omd-manager-progress")?.getAttribute("role")).toBe("status");
  expect(buttonByLabel("Move selected projects to Trash").disabled).toBe(true);
  await act(async () => { release(); });
  await flush();
  await flush();
  expect(backend.posts).toHaveLength(1);
  expect(document.querySelector(".omd-manager-progress")).toBeNull();
  expect(document.body.textContent).toContain("Project moved to Trash");
});

it("lists the separate trashedProjects array returned by the current catalog API", async () => {
  const backend = managerBackend([
    { id: "alpha", title: "Alpha" },
    { id: "old", title: "Old project", trashedAt: 1 },
  ], undefined, true);
  await act(async () => mount());
  await flush();
  await act(async () => { buttonByText("Manage projects").click(); });
  expect(document.querySelector("#omd-trash-tab")?.textContent).toContain("Trash 1");
  await act(async () => { (document.querySelector("#omd-trash-tab") as HTMLButtonElement).click(); });
  await flush();
  expect(document.body.textContent).toContain("Old project");
  await act(async () => { buttonByLabel("Restore Old project").click(); });
  await flush();
  await flush();
  expect(backend.posts[0].arguments).toMatchObject({ action: "restore", projectId: "old" });
});

it("only moves the visible selected rows when a search hides another selection", async () => {
  const backend = managerBackend([{ id: "alpha", title: "Alpha" }, { id: "beta", title: "Beta" }]);
  await act(async () => mount());
  await flush();
  await act(async () => { buttonByText("Manage projects").click(); });
  await act(async () => { checkboxByLabel("Select Alpha").click(); });
  const search = document.querySelector('input[type="search"]') as HTMLInputElement;
  await act(async () => { setInputValue(search, "Beta"); });
  expect(document.querySelector('input[aria-label="Select Alpha"]')).toBeNull();
  await act(async () => { checkboxByLabel("Select visible projects").click(); });
  expect(document.querySelector(".omd-manager-toolbar")?.textContent).toContain("1 selected");
  await act(async () => { buttonByLabel("Move selected projects to Trash").click(); });
  await flush();
  await flush();
  expect(backend.posts).toHaveLength(1);
  expect(backend.posts[0].arguments).toMatchObject({ action: "trash", projectId: "beta" });
  await act(async () => { setInputValue(search, ""); });
  expect(document.querySelector('input[aria-label="Select Alpha"]')).not.toBeNull();
});
