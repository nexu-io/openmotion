import assert from "node:assert/strict";
import { mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { describe, it } from "node:test";
import { fileURLToPath } from "node:url";
import { MOTION_RUNTIME_CONFIG_ROUTE } from "../../shared/spa-routes.ts";
import type { StoragePort } from "../../src/contracts/storage.ts";
import type { Database } from "../../src/db/client.ts";
import {
  createApiApp,
  type ApiEventBusPort,
  type ApiQueuesPort,
} from "../../src/entrypoints/api.ts";
import { parseConfig } from "../../src/infra/config.ts";

const runtimeRoot = fileURLToPath(new URL("../../", import.meta.url));

function createApp(previewOrigin?: string, root = runtimeRoot) {
  const config = parseConfig({
    NODE_ENV: "test",
    WORKER_ROLE: "api",
    AUTH_MODE: "dev",
    MODEL_GATEWAY_MODE: "mock",
    APP_PUBLIC_ORIGIN: "https://motion.example.test",
    PREVIEW_PUBLIC_ORIGIN: previewOrigin,
    DATABASE_URL: "postgres://postgres:postgres@127.0.0.1:5432/openmotion",
    REDIS_URL: "redis://127.0.0.1:6379",
  });
  const eventBus = {
    publish: async () => {},
    subscribe: () => () => {},
    checkHealth: async () => true,
  } as unknown as ApiEventBusPort;
  return createApiApp({
    config,
    db: {} as unknown as Database,
    storage: {} as unknown as StoragePort,
    queues: {} as unknown as ApiQueuesPort,
    eventBus,
    runtimeRoot: root,
    disableWelcomeBootstrap: true,
  }).app;
}

describe("Studio runtime descriptor", () => {
  for (const [setting, previewOrigin, expected] of [
    ["no preview host", undefined, null],
    ["a preview host equal to the application host", "https://motion.example.test", null],
    ["an isolated preview host", "https://preview.example.test", "https://preview.example.test"],
  ] as const) {
    it(`reports the preview origin with ${setting}`, async () => {
      const app = createApp(previewOrigin);
      for (const route of ["/__hyperframes_config", MOTION_RUNTIME_CONFIG_ROUTE]) {
        const response = await app.request(route);
        assert.equal(response.status, 200, route);
        const body = (await response.json()) as { diskless?: unknown; previewOrigin?: unknown };
        assert.equal(body.diskless, true, route);
        assert.equal(body.previewOrigin, expected, route);
      }
    });
  }

  it("serves the descriptor under the Motion API path", () => {
    assert.match(MOTION_RUNTIME_CONFIG_ROUTE, /^\/api\/motion\/[^/]+$/);
  });

  it("sends the document hints a hosting page has to reproduce", async () => {
    const root = await mkdtemp(path.join(tmpdir(), "om-runtime-hints-"));
    try {
      await mkdir(path.join(root, "studio/build"), { recursive: true });
      await writeFile(
        path.join(root, "studio/build/index.html"),
        "<!doctype html><html><head></head><body></body></html>",
      );
      for (const [previewOrigin, isolated] of [
        [undefined, false],
        ["https://motion.example.test", false],
        ["https://preview.example.test", true],
      ] as const) {
        const response = await createApp(previewOrigin, root).request("/explore");
        const html = await response.text();
        assert.match(
          html,
          /<link rel="preconnect" href="https:\/\/r\.open-design\.ai" crossorigin>/,
        );
        assert.equal(
          html.includes('<link rel="preconnect" href="https://preview.example.test" crossorigin>'),
          isolated,
        );
        assert.equal(response.headers.get("origin-agent-cluster"), isolated ? "?1" : null);
      }
    } finally {
      await rm(root, { recursive: true, force: true });
    }
  });
});
