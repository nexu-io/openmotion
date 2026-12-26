import { execFile } from "node:child_process";
import { createRequire } from "node:module";
import { promisify } from "node:util";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { studioOrigin } from "../../config.ts";
import type { IncomingMessage, ServerResponse } from "node:http";
import { registerOpenMotionTemplateCards } from "./templateRecommendationCards.ts";
import { projectCreationArguments, projectManagementArguments } from "./projectManagement.ts";
import style from "./style.css";

export type Config = {
  root: string;
  dataDirectory: string;
  node?: string;
  templateSource?: "repository" | "hosted";
};
const execute = promisify(execFile);
type RoutePolicy = "anonymous" | "required" | "deny";
type Route = {
  kind: "exact" | "prefix";
  path: string;
  auth?: RoutePolicy | ((request: { method?: string }) => RoutePolicy);
  handler: (req: IncomingMessage, res: ServerResponse) => Promise<void>;
};
type McpClient = typeof import("@deepseek-ai/dsh-mcp-client");
type Llm = typeof import("@deepseek-ai/dsh-llm");
type HostContext = Parameters<McpClient["apply"]>[0] & {
  webServer: { register: (route: Route) => () => void };
  tools: { getAll: () => readonly { name: string }[] };
};

/**
 * Load one DSH package from the OpenMotion checkout's own installation. DSH
 * ships these packages inside the application, not with a profile plugin, so
 * resolving them here keeps a profile install self-contained and uses the same
 * copies a source checkout already installs. A source build also resolves from
 * its own install, which keeps older layouts working.
 */
export async function loadCheckoutModule<T>(root: string, specifier: string): Promise<T> {
  const bases: string[] = [];
  try {
    // Prefer the DSH packages installed beside this built plugin, which is the
    // matching copy when a source checkout links the plugin into a profile.
    bases.push(fileURLToPath(new URL("../package.json", import.meta.url)));
  } catch {
    // A test runner or other non-file loader has no package directory to add.
  }
  bases.push(path.join(root, "integrations/dsh/package.json"));
  for (const base of bases) {
    try {
      return await import(pathToFileURL(createRequire(base).resolve(specifier)).href) as T;
    } catch (error) {
      const code = (error as NodeJS.ErrnoException).code;
      if (code !== "ERR_MODULE_NOT_FOUND" && code !== "MODULE_NOT_FOUND" && code !== "ERR_PACKAGE_PATH_NOT_EXPORTED") throw error;
    }
  }
  throw new Error(`OpenMotion cannot load ${specifier}; run \`npm ci --prefix integrations/dsh\` in ${root}, then retry.`);
}

async function requestText(req: IncomingMessage, limit = 16 * 1024): Promise<string> {
  let size = 0;
  const chunks: Buffer[] = [];
  for await (const chunk of req) {
    size += chunk.length;
    if (size > limit) throw new Error("REQUEST_TOO_LARGE");
    chunks.push(Buffer.from(chunk));
  }
  return Buffer.concat(chunks).toString("utf8");
}

/**
 * A project mutation from the browser is only admitted as a same-origin JSON
 * request. Requiring a JSON media type also forces a CORS preflight for a
 * cross-origin fetch; the Origin and Fetch Metadata checks reject a form or
 * no-cors POST that never reaches a preflight.
 */
export function isTrustedProjectMutation(req: IncomingMessage): boolean {
  const contentType = req.headers["content-type"];
  if (typeof contentType !== "string" || contentType.split(";", 1)[0].trim().toLowerCase() !== "application/json") return false;
  const site = req.headers["sec-fetch-site"];
  if (site !== undefined && site !== "same-origin") return false;
  const origin = req.headers.origin;
  const host = req.headers.host;
  if (typeof origin !== "string" || typeof host !== "string") return false;
  try {
    const originUrl = new URL(origin);
    if (originUrl.protocol !== "http:" && originUrl.protocol !== "https:") return false;
    return originUrl.host === new URL(originUrl.protocol + "//" + host).host;
  } catch {
    return false;
  }
}

export function dataBridgeAuthPolicy(request: { method?: string }): RoutePolicy {
  // Reads stay available to the host page; project changes use the host's
  // authenticated browser session instead of the anonymous data route.
  return request.method === "POST" ? "required" : "anonymous";
}

export const inject = ["webServer", "tools"];
export async function apply(ctx: HostContext, config: Config) {
  if (!config?.root || !config.dataDirectory)
    throw new Error(
      "OpenMotion needs its checkout and workspace: set config.root and config.dataDirectory on the openmotion-workspace row, or run `node integrations/dsh/install.ts --profile <name> --data-dir <absolute path>`.",
    );
  const root = path.resolve(config.root),
    data = path.resolve(config.dataDirectory);
  const executable = config.node || process.execPath;
  const mcpClient = await loadCheckoutModule<McpClient>(root, "@deepseek-ai/dsh-mcp-client");
  const { createUserMessage } = await loadCheckoutModule<Llm>(root, "@deepseek-ai/dsh-llm");
  const env = {
    ...process.env,
    MOTION_DATA_DIR: data,
    ...(config.templateSource
      ? { MOTION_TEMPLATE_SOURCE: config.templateSource }
      : {}),
  };
  const { stdout } = await execute(
    executable,
    ["--experimental-strip-types", "preview.ts"],
    { cwd: root, env, timeout: 120_000 },
  );
  const origin = studioOrigin(JSON.parse(stdout).previewUrl);
  const { resolveDesignSystemFile } = await import(pathToFileURL(path.join(root, "packages/design-system/index.js")).href);
  // Use DSH's maintained MCP adapter, including disposal and credential scrubbing.
  await mcpClient.apply(ctx, {
    serverName: "openmotion",
    transport: "stdio",
    command: executable,
    args: ["--experimental-strip-types", path.join(root, "mcp.ts")],
    cwd: root,
    env: {
      MOTION_DATA_DIR: data,
      ...(config.templateSource
        ? { MOTION_TEMPLATE_SOURCE: config.templateSource }
        : {}),
    },
    failOnStartupError: true,
    toolCallTimeoutMs: 180_000,
    closeTimeoutMs: 5_000,
    expandTemplates: false,
    toolLoading: "eager",
    catalogDescriptionMaxLength: 160,
  });
  // Register when optional services become available, including after this plugin starts.
  ctx.inject(["skills", "actionCards"], (inner) => registerOpenMotionTemplateCards(inner, createUserMessage));
  ctx.effect(() =>
    ctx.webServer.register({
      kind: "prefix", path: "/openmotion-dsh/design-system", auth: "anonymous",
      handler: async (req, res) => {
        const pathname = new URL(req.url || "/", "http://localhost").pathname.slice("/openmotion-dsh".length);
        if (req.method !== "GET" || !resolveDesignSystemFile(pathname)) { res.writeHead(404); res.end(); return; }
        try {
          const response = await fetch(origin + pathname, { signal: AbortSignal.timeout(5000), redirect: "error" });
          res.writeHead(response.status, { "Content-Type": response.headers.get("content-type") || "application/octet-stream" });
          res.end(Buffer.from(await response.arrayBuffer()));
        } catch { res.writeHead(503); res.end(); }
      },
    }),
  );
  ctx.effect(() =>
    ctx.webServer.register({
      kind: "exact",
      path: "/openmotion-dsh/status",
      auth: "anonymous",
      handler: async (req, res) => {
        if (req.method !== "GET") {
          res.writeHead(405);
          res.end();
          return;
        }
        const tools = ctx.tools
          .getAll()
          .map((tool) => tool.name)
          .filter((name) => name.startsWith("mcp__openmotion__"));
        res.writeHead(200, {
          "Content-Type": "application/json",
          "Cache-Control": "no-store",
        });
        res.end(JSON.stringify({ studioUrl: origin, applicationRoot: root, dataDirectory: data,
          nativeCardsAvailable: Boolean(ctx.get("actionCards") && ctx.get("skills")), tools }));
      },
    }),
  );
  ctx.effect(() =>
    ctx.webServer.register({
      kind: "exact",
      path: "/openmotion-dsh/style.css",
      auth: "anonymous",
      handler: async (_req, res) => {
        res.writeHead(200, { "Content-Type": "text/css" });
        res.end(style);
      },
    }),
  );
  // Browser presentation is read-only except for the explicit project manager
  // actions. Everything else stays in Studio and the existing MCP tools.
  ctx.effect(() =>
    ctx.webServer.register({
      kind: "prefix",
      path: "/openmotion-dsh/data",
      auth: dataBridgeAuthPolicy,
      handler: createDataBridgeHandler(origin),
    }),
  );
}

export function createDataBridgeHandler(origin: string) {
  return async (req: IncomingMessage, res: ServerResponse): Promise<void> => {
    const url = new URL(req.url || "/", "http://127.0.0.1");
    const endpoint = url.pathname.slice("/openmotion-dsh/data".length);
    const unavailable = () => {
      res.writeHead(503, { "Content-Type": "application/json" });
      res.end(JSON.stringify({
        error: "OpenMotion Studio is unavailable. Restart the integration.",
      }));
    };
    const isProjectMutation =
      req.method === "POST" &&
      (endpoint === "/motion-api/projects" || endpoint === "/motion-api/phase1/call");
    if (isProjectMutation && !isTrustedProjectMutation(req)) {
      res.writeHead(403, { "Content-Type": "application/json", "Cache-Control": "no-store" });
      res.end(JSON.stringify({ error: "Project changes require a same-origin JSON request." }));
      return;
    }
    const listing =
      req.method === "GET" &&
      ["/motion-api/projects", "/api/template-catalog", "/motion-api/project/status"].includes(endpoint);
    if (listing) {
      try {
        const response = await fetch(origin + endpoint + url.search, {
          signal: AbortSignal.timeout(20_000),
          redirect: "error",
        });
        const body = await response.text();
        res.writeHead(response.status, {
          "Content-Type": "application/json",
          "Cache-Control": "no-store",
        });
        res.end(body);
      } catch { unavailable(); }
      return;
    }
    if (endpoint === "/motion-api/projects" && req.method === "POST") {
      let args = null;
      try {
        args = projectCreationArguments(JSON.parse(await requestText(req)));
      } catch { args = null; }
      if (!args) {
        res.writeHead(400, {
          "Content-Type": "application/json",
          "Cache-Control": "no-store",
        });
        res.end(JSON.stringify({ error: "Unsupported project creation request." }));
        return;
      }
      try {
        const response = await fetch(origin + endpoint, {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
            Origin: new URL(origin).origin,
          },
          body: JSON.stringify(args),
          signal: AbortSignal.timeout(120_000),
          redirect: "error",
        });
        const body = await response.text();
        res.writeHead(response.status, {
          "Content-Type": "application/json",
          "Cache-Control": "no-store",
        });
        res.end(body);
      } catch { unavailable(); }
      return;
    }
    if (endpoint === "/motion-api/phase1/call") {
      if (req.method !== "POST") {
        res.writeHead(405, { Allow: "POST" });
        res.end();
        return;
      }
      let error: unknown;
      let args = null;
      try {
        args = projectManagementArguments(JSON.parse(await requestText(req)));
        if (!args) error = new Error("Unsupported project management request.");
      } catch (caught) { error = caught; }
      if (error || !args) {
        res.writeHead(400, {
          "Content-Type": "application/json",
          "Cache-Control": "no-store",
        });
        res.end(JSON.stringify({ error: "Unsupported project management request." }));
        return;
      }
      try {
        const response = await fetch(origin + endpoint, {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
            Origin: new URL(origin).origin,
          },
          body: JSON.stringify({ name: "openmotion_manage_project", arguments: args }),
          signal: AbortSignal.timeout(120_000),
          redirect: "error",
        });
        const body = await response.text();
        res.writeHead(response.status, {
          "Content-Type": "application/json",
          "Cache-Control": "no-store",
        });
        res.end(body);
      } catch { unavailable(); }
      return;
    }
    res.writeHead(404);
    res.end();
  };
}
