import { afterEach, expect, it, vi } from "vitest";
import { describeResponse, fetchHostStatus } from "../src/hostStatus";

afterEach(() => vi.unstubAllGlobals());

it("returns the status body on success", async () => {
  vi.stubGlobal("fetch", vi.fn(async () => Response.json({ studioUrl: "http://127.0.0.1:4173" })));
  await expect(fetchHostStatus()).resolves.toEqual({ studioUrl: "http://127.0.0.1:4173" });
});

it("reports the HTTP status of an auth refusal", async () => {
  vi.stubGlobal("fetch", vi.fn(async () => new Response("", { status: 401, statusText: "Unauthorized" })));
  await expect(fetchHostStatus()).rejects.toThrow("OpenMotion host status failed: HTTP 401 Unauthorized (empty response). Restart DSH and inspect its log.");
});

it("includes a short, single-line body snippet for handler failures", async () => {
  vi.stubGlobal("fetch", vi.fn(async () => new Response("ctx.tools.definitions\n  is not a function", { status: 400 })));
  await expect(fetchHostStatus()).rejects.toThrow("HTTP 400: ctx.tools.definitions is not a function");
});

it("caps long bodies", async () => {
  const text = await describeResponse(new Response("x".repeat(500), { status: 500 }));
  expect(text).toBe(`HTTP 500: ${"x".repeat(200)}…`);
});

it("keeps the connection message when the host cannot be reached", async () => {
  vi.stubGlobal("fetch", vi.fn(async () => { throw new TypeError("Failed to fetch"); }));
  await expect(fetchHostStatus()).rejects.toThrow("OpenMotion host connection is unavailable (Failed to fetch). Restart DSH and inspect its log.");
});
