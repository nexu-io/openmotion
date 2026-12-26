export type ProjectManagementAction =
  | "info"
  | "rename"
  | "duplicate"
  | "trash"
  | "restore"
  | "delete";

export type ProjectManagementCommand = {
  action: ProjectManagementAction;
  projectId: string;
  requestId?: string;
  title?: string;
  expectedTitle?: string;
};

export type ProjectCreationCommand = {
  expectedRevision: string;
  expectedProjectId: string;
  title: string;
  instruction?: string;
  requestId?: string;
};

const PROJECT_ID = /^(project|[a-f0-9]{8}(-[a-f0-9]{4}){3}-[a-f0-9]{12})$/;
const REQUEST_ID = /^[\w-]{1,100}$/;
const REVISION = /^[a-f0-9]{64}$/;
const ACTIONS = new Set<ProjectManagementAction>([
  "info",
  "rename",
  "duplicate",
  "trash",
  "restore",
  "delete",
]);

function record(value: unknown): Record<string, unknown> | null {
  return value !== null && typeof value === "object" && !Array.isArray(value)
    ? value as Record<string, unknown>
    : null;
}

/** Keep the browser bridge limited to local project administration. */
export function projectManagementArguments(
  input: unknown,
): ProjectManagementCommand | null {
  const request = record(input);
  const args = record(request?.arguments);
  if (request?.name !== "openmotion_manage_project" || !args) return null;
  const action = args.action as ProjectManagementAction;
  if (typeof args.action !== "string" || !ACTIONS.has(action)) return null;
  if (typeof args.projectId !== "string" || !PROJECT_ID.test(args.projectId)) return null;
  if (action === "info") return { action, projectId: args.projectId };
  if (typeof args.requestId !== "string" || !REQUEST_ID.test(args.requestId)) return null;
  if (action === "rename") {
    if (typeof args.title !== "string" || typeof args.expectedTitle !== "string") return null;
    if (!args.title.length || args.title.length > 100 || !args.expectedTitle.length || args.expectedTitle.length > 100) return null;
    return { action, projectId: args.projectId, requestId: args.requestId, title: args.title, expectedTitle: args.expectedTitle };
  }
  if (action === "duplicate") {
    if (typeof args.title !== "string" || !args.title.length || args.title.length > 100) return null;
    return { action, projectId: args.projectId, requestId: args.requestId, title: args.title };
  }
  return { action, projectId: args.projectId, requestId: args.requestId };
}

/** New blank fallback for the last active project. All fields are local and bounded. */
export function projectCreationArguments(input: unknown): ProjectCreationCommand | null {
  const body = record(input);
  if (!body) return null;
  if (typeof body.expectedRevision !== "string" || !REVISION.test(body.expectedRevision)) return null;
  if (typeof body.expectedProjectId !== "string" || !PROJECT_ID.test(body.expectedProjectId)) return null;
  if (typeof body.title !== "string" || !body.title.length || body.title.length > 100) return null;
  if (body.instruction !== undefined && (typeof body.instruction !== "string" || body.instruction.length > 8000)) return null;
  if (body.requestId !== undefined && (typeof body.requestId !== "string" || !REQUEST_ID.test(body.requestId))) return null;
  return {
    expectedRevision: body.expectedRevision,
    expectedProjectId: body.expectedProjectId,
    title: body.title,
    ...(body.instruction === undefined ? {} : { instruction: body.instruction }),
    ...(body.requestId === undefined ? {} : { requestId: body.requestId }),
  };
}
