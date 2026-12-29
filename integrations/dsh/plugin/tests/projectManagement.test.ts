import { expect, it } from "vitest";
import { projectCreationArguments, projectManagementArguments } from "../src/projectManagement";

const id = "11111111-1111-4111-8111-111111111111";
const call = (action: string, extra: Record<string, unknown> = {}) => ({
  name: "openmotion_manage_project",
  arguments: { action, projectId: id, requestId: "request-1", ...extra },
});

it("accepts the bounded project manager actions and strips unrelated fields", () => {
  expect(projectManagementArguments({ name: "openmotion_manage_project", arguments: { action: "info", projectId: id, unknown: true } }))
    .toEqual({ action: "info", projectId: id });
  expect(projectManagementArguments(call("trash"))).toEqual({ action: "trash", projectId: id, requestId: "request-1" });
  expect(projectManagementArguments(call("restore"))).toMatchObject({ action: "restore", projectId: id });
  expect(projectManagementArguments(call("delete"))).toMatchObject({ action: "delete", projectId: id });
  expect(projectManagementArguments(call("rename", { title: "New name", expectedTitle: "Old name" })))
    .toMatchObject({ action: "rename", title: "New name", expectedTitle: "Old name" });
  expect(projectManagementArguments(call("duplicate", { title: "Old name (copy)", unexpected: "drop" })))
    .toEqual({ action: "duplicate", projectId: id, requestId: "request-1", title: "Old name (copy)" });
});

it("rejects management calls outside the DSH manager bridge", () => {
  expect(projectManagementArguments(call("comments"))).toBeNull();
  expect(projectManagementArguments(call("reveal"))).toBeNull();
  expect(projectManagementArguments(call("info"))).not.toBeNull();
  expect(projectManagementArguments({ name: "openmotion_edit_project", arguments: { action: "trash", projectId: id, requestId: "r" } })).toBeNull();
  expect(projectManagementArguments({ name: "openmotion_manage_project", arguments: { action: "trash", projectId: id } })).toBeNull();
  expect(projectManagementArguments({ name: "openmotion_manage_project", arguments: { action: "trash", projectId: "../outside", requestId: "r" } })).toBeNull();
  expect(projectManagementArguments(call("rename", { title: "New name" }))).toBeNull();
  expect(projectManagementArguments(call("rename", { title: "x".repeat(101), expectedTitle: "Old" }))).toBeNull();
  expect(projectManagementArguments(call("duplicate", { title: "" }))).toBeNull();
});

it("accepts only the bounded blank-project creation request", () => {
  const valid = { expectedRevision: "a".repeat(64), expectedProjectId: id, title: "New project", ignored: "drop" };
  expect(projectCreationArguments(valid)).toEqual({ expectedRevision: "a".repeat(64), expectedProjectId: id, title: "New project" });
  expect(projectCreationArguments({ ...valid, instruction: "Make a short intro" })).toMatchObject({ instruction: "Make a short intro" });
  expect(projectCreationArguments({ ...valid, expectedRevision: "short" })).toBeNull();
  expect(projectCreationArguments({ ...valid, expectedProjectId: "/tmp/outside" })).toBeNull();
  expect(projectCreationArguments({ ...valid, title: "" })).toBeNull();
  expect(projectCreationArguments({ ...valid, title: "x".repeat(101) })).toBeNull();
  expect(projectCreationArguments({ ...valid, instruction: 3 })).toBeNull();
  expect(projectCreationArguments({ ...valid, requestId: "dsh-new-project-one" })).toMatchObject({ requestId: "dsh-new-project-one" });
  expect(projectCreationArguments({ ...valid, requestId: "contains a space" })).toBeNull();
  expect(projectCreationArguments(null)).toBeNull();
});
