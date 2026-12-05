// Canvas selection diagnostics — grep [hf-select]. Enable the select channel in hf-studio-debug.
//
// Selection failures are silent by nature: a handler returns early and nothing
// happens, which looks identical to a click that never landed. These lines say
// which branch ran and what it decided.
import { makeStudioDebugLogger } from "./studioDebug";

export const logSelect = makeStudioDebugLogger("select");
