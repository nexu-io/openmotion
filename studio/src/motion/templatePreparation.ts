import type { GalleryTemplate } from "../../../shared/catalog";

export class TemplatePreparationBlockedError extends Error {}

export async function prepareTemplateAfterSaves(
  template: GalleryTemplate,
  projectId: string | undefined,
  requestId: string,
  flushEdits: () => Promise<void>,
  fallbackMessage: string,
) {
  let prepare: typeof import("./templateHandoff").prepareTemplateProject;
  try {
    await flushEdits();
    ({ prepareTemplateProject: prepare } = await import("./templateHandoff"));
  } catch (error) {
    throw new TemplatePreparationBlockedError(
      error instanceof Error ? error.message : fallbackMessage,
    );
  }
  return prepare(template, projectId, requestId);
}
