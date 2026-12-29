import { access } from "node:fs/promises";
import path from "node:path";

type ToolDefinition = { name: string };

/**
 * The host tool registry across DSH releases: 0.3 exposes `getAll()`, while
 * 0.2 exposed `definitions()`. Both are optional so either host satisfies it.
 */
export type ToolCatalog = {
  getAll?: () => readonly ToolDefinition[];
  definitions?: () => readonly ToolDefinition[];
};

/**
 * DSH 0.3 routes default to `auth: "required"`. The browser-facing routes
 * below only serve local read-only presentation data, so they opt in to
 * anonymous admission. Anonymous routes still pass DSH Connection's source
 * checks (loopback or trusted Host, same-authority Origin, no cross-site
 * fetches), so other sites and DNS-rebinding pages remain refused. DSH 0.2
 * ignores the field.
 */
export const READ_ONLY_ROUTE_AUTH = "anonymous" as const;

/** Entry points the host plugin launches from the configured OpenMotion root. */
export const ENTRYPOINTS = ["preview.ts", "mcp.ts"] as const;

/**
 * OpenMotion MCP tool names for the status diagnostic. The list is
 * informational: a registry that is missing or throws (for example while DSH
 * reloads its tool set) yields an empty list instead of failing the handshake.
 */
export function openMotionToolNames(tools: ToolCatalog | undefined): string[] {
  let definitions: readonly ToolDefinition[] = [];
  try {
    definitions =
      (typeof tools?.getAll === "function" ? tools.getAll() : tools?.definitions?.()) ?? [];
  } catch {
    definitions = [];
  }
  return definitions
    .map((tool) => tool?.name)
    .filter((name): name is string => typeof name === "string" && name.startsWith("mcp__openmotion__"));
}

/** Entry points absent from `root`, so a mismatched checkout fails with a clear message. */
export async function missingEntrypoints(root: string): Promise<string[]> {
  const missing: string[] = [];
  for (const file of ENTRYPOINTS) {
    try {
      await access(path.join(root, file));
    } catch {
      missing.push(file);
    }
  }
  return missing;
}
