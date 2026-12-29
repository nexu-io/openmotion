// @vitest-environment node
import { mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { missingEntrypoints, openMotionToolNames, READ_ONLY_ROUTE_AUTH } from "../src/host";

vi.mock("node:child_process", async (original) => ({
  ...(await original<typeof import("node:child_process")>()),
  execFile: vi.fn((_command: string, _args: string[], _options: unknown, done: (error: null, result: unknown) => void) =>
    done(null, { stdout: JSON.stringify({ previewUrl: "http://127.0.0.1:4173/" }), stderr: "" })),
}));
vi.mock("@deepseek-ai/dsh-mcp-client", () => ({ apply: vi.fn(async () => undefined) }));

const tool = (name: string) => ({ name });

describe("openMotionToolNames", () => {
  it("reads the DSH 0.3 getAll() registry", () => {
    expect(openMotionToolNames({ getAll: () => [tool("mcp__openmotion__a"), tool("bash")] })).toEqual(["mcp__openmotion__a"]);
  });

  it("falls back to the DSH 0.2 definitions() registry", () => {
    expect(openMotionToolNames({ definitions: () => [tool("mcp__openmotion__b")] })).toEqual(["mcp__openmotion__b"]);
  });

  it("prefers getAll() when both are present", () => {
    expect(openMotionToolNames({ getAll: () => [tool("mcp__openmotion__new")], definitions: () => [tool("mcp__openmotion__old")] }))
      .toEqual(["mcp__openmotion__new"]);
  });

  it("returns an empty list when the registry is missing or throws", () => {
    expect(openMotionToolNames(undefined)).toEqual([]);
    expect(openMotionToolNames({})).toEqual([]);
    expect(openMotionToolNames({ getAll: () => { throw new Error("tool set reloading"); } })).toEqual([]);
  });
});

describe("host plugin", () => {
  let root: string;
  beforeEach(async () => {
    root = await mkdtemp(path.join(tmpdir(), "openmotion-dsh-"));
    await writeFile(path.join(root, "preview.ts"), "");
    await writeFile(path.join(root, "mcp.ts"), "");
    await mkdir(path.join(root, "packages/design-system"), { recursive: true });
    await writeFile(path.join(root, "packages/design-system/index.js"), "export const resolveDesignSystemFile = () => true;\n");
  });
  afterEach(async () => {
    await rm(root, { recursive: true, force: true });
  });

  function hostContext(tools: object) {
    const routes: any[] = [];
    const ctx = {
      webServer: { register: vi.fn((route: any) => { routes.push(route); return () => undefined; }) },
      tools,
      inject: vi.fn(),
      effect: (callback: () => unknown) => callback(),
      get: () => undefined,
    };
    return { ctx, routes };
  }

  function response() {
    const result = {
      status: 0,
      body: "",
      writeHead(status: number) { result.status = status; return result; },
      end(body?: string) { result.body = body ?? ""; },
    };
    return result;
  }

  async function statusOf(tools: object) {
    const { apply } = await import("../src/index");
    const { ctx, routes } = hostContext(tools);
    await apply(ctx as any, { root, dataDirectory: path.join(root, "data") });
    const res = response();
    await routes.find((route) => route.path === "/openmotion-dsh/status").handler({ method: "GET", url: "/openmotion-dsh/status" }, res);
    return { routes, res };
  }

  it("registers the browser-facing read-only routes with anonymous admission", async () => {
    const { routes } = await statusOf({ getAll: () => [] });
    expect(routes.map((route) => [route.path, route.auth]).sort()).toEqual([
      ["/openmotion-dsh/data", READ_ONLY_ROUTE_AUTH],
      ["/openmotion-dsh/design-system", READ_ONLY_ROUTE_AUTH],
      ["/openmotion-dsh/status", READ_ONLY_ROUTE_AUTH],
      ["/openmotion-dsh/style.css", READ_ONLY_ROUTE_AUTH],
    ]);
    expect(READ_ONLY_ROUTE_AUTH).toBe("anonymous");
  });

  it("answers status on a DSH 0.3 host that only exposes getAll()", async () => {
    const { res } = await statusOf({ getAll: () => [tool("mcp__openmotion__openmotion_get_project"), tool("bash")] });
    expect(res.status).toBe(200);
    expect(JSON.parse(res.body)).toMatchObject({ studioUrl: "http://127.0.0.1:4173", tools: ["mcp__openmotion__openmotion_get_project"] });
  });

  it("still answers status when the tool registry throws", async () => {
    const { res } = await statusOf({ getAll: () => { throw new Error("tool set reloading"); } });
    expect(res.status).toBe(200);
    expect(JSON.parse(res.body).tools).toEqual([]);
  });

  it("names missing entry points instead of failing inside the launcher", async () => {
    await rm(path.join(root, "preview.ts"));
    await rm(path.join(root, "mcp.ts"));
    expect(await missingEntrypoints(root)).toEqual(["preview.ts", "mcp.ts"]);
    const { apply } = await import("../src/index");
    const { ctx } = hostContext({ getAll: () => [] });
    await expect(apply(ctx as any, { root, dataDirectory: path.join(root, "data") })).rejects.toThrow(/has no preview\.ts or mcp\.ts\. Use an OpenMotion v0\.2\.1 checkout/);
  });
});
