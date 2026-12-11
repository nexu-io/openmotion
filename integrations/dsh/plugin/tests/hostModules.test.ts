import { mkdtemp, mkdir, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterEach, expect, test } from "vitest";
import { loadCheckoutModule } from "../src/index.ts";

const directories: string[] = [];
afterEach(async () => {
  await Promise.all(directories.splice(0).map((directory) => rm(directory, { recursive: true, force: true })));
});

async function checkout(): Promise<string> {
  const root = await mkdtemp(path.join(tmpdir(), "openmotion-dsh-"));
  directories.push(root);
  await mkdir(path.join(root, "integrations/dsh"), { recursive: true });
  await writeFile(
    path.join(root, "integrations/dsh/package.json"),
    JSON.stringify({ name: "openmotion-dsh-integration", private: true }) + "\n",
  );
  return root;
}

async function install(root: string, name: string, source: string): Promise<void> {
  const directory = path.join(root, "integrations/dsh/node_modules", name);
  await mkdir(directory, { recursive: true });
  await writeFile(
    path.join(directory, "package.json"),
    JSON.stringify({ name, version: "1.0.0", type: "module", main: "index.js" }) + "\n",
  );
  await writeFile(path.join(directory, "index.js"), source);
}

test("loads the host adapter from the checkout's integration install", async () => {
  const root = await checkout();
  await install(root, "@deepseek-ai/stub", "export const ok = true;\n");
  const module = await loadCheckoutModule<{ ok: boolean }>(root, "@deepseek-ai/stub");
  expect(module.ok).toBe(true);
});

test("names the integration install when the adapter is missing", async () => {
  const root = await checkout();
  await expect(loadCheckoutModule(root, "@deepseek-ai/stub")).rejects.toThrow(/npm ci --prefix integrations\/dsh/);
});
