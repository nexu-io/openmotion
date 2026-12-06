import { afterAll } from "vitest";
import { preloadAllLocales } from "./motion/i18n/messages";
import { getModelContext, isPolyfilledModelContext } from "./webmcp/types";

if (typeof globalThis.CSS === "undefined") {
  (globalThis as Record<string, unknown>).CSS = {};
}
if (typeof CSS.escape !== "function") {
  CSS.escape = (value: string) => value.replace(/([^\w-])/g, "\\$1");
}

// happy-dom does not implement `window.confirm`. Vitest 3 let `vi.spyOn` invent
// a missing property; Vitest 4 refuses with "can only spy on a function", so the
// environment has to supply a real one for the guard tests to replace. Declining
// is the safe default: no test calls it without stubbing a return value first.
if (typeof globalThis.confirm !== "function") {
  (globalThis as Record<string, unknown>).confirm = () => false;
}

// Preload all lazy per-locale dictionaries once per Vitest worker so existing
// synchronous UI and i18n suites keep working without mocking dynamic imports.
await preloadAllLocales();

// Components that register agent tools load the real `@mcp-b/global` polyfill. Its in-page MCP
// server dispatches a `toolchange` event on a timer after each tool change, so the last unmount in
// a file can leave one queued. If it fires after happy-dom is torn down, `new Event()` resolves to
// Node's Event and dispatchEvent throws; Vitest 5 reports that as an unhandled error. Close the
// server Studio's loader installed while the DOM environment is still in place.
afterAll(async () => {
  if (typeof document === "undefined" || !isPolyfilledModelContext(getModelContext())) return;
  const { cleanupWebModelContext } = await import("@mcp-b/global");
  cleanupWebModelContext?.();
});
