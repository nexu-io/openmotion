// Preview full-reload diagnostics — grep [hf-reload]. Enable the reload channel in hf-studio-debug.
//
// A full reload no longer blanks the stage (see useShadowPreviewReload.ts). These lines answer
// who asked for a reload and why the write was not recognised as Studio's own.
import { makeStudioDebugLogger } from "./studioDebug";

export const logReload = makeStudioDebugLogger("reload");
