import { Readable } from "node:stream";
import type { IncomingMessage, ServerResponse } from "node:http";
import { afterEach, expect, it, vi } from "vitest";
import { createDataBridgeHandler, dataBridgeAuthPolicy, isTrustedProjectMutation } from "../src/index";

const PROJECT_ID = "11111111-1111-4111-8111-111111111111";
const HOST = "127.0.0.1:43321";

afterEach(() => {
  vi.unstubAllGlobals();
});

function request(method: string, path: string, headers: Record<string, string>, body?: unknown): IncomingMessage {
  const stream = Readable.from(body === undefined ? [] : [Buffer.from(JSON.stringify(body))]);
  return Object.assign(stream, {
    method,
    url: path,
    headers: { host: HOST, ...headers },
  }) as unknown as IncomingMessage;
}

function response() {
  const state = { status: 0, headers: {} as Record<string, string>, body: "" };
  const res = {
    writeHead(status: number, headers?: Record<string, string>) {
      state.status = status;
      state.headers = headers || {};
      return res;
    },
    end(chunk?: unknown) {
      if (chunk !== undefined) state.body += String(chunk);
      return res;
    },
  } as unknown as ServerResponse;
  return { res, state };
}

const manageBody = {
  name: "openmotion_manage_project",
  arguments: { action: "info", projectId: PROJECT_ID },
};
const createBody = {
  expectedRevision: "a".repeat(64),
  expectedProjectId: PROJECT_ID,
  title: "New project",
};

it("rejects a cross-origin or non-JSON project mutation before it reaches Studio", async () => {
  const fetcher = vi.fn(async () => Response.json({ projects: [] }));
  vi.stubGlobal("fetch", fetcher);
  const handler = createDataBridgeHandler("http://127.0.0.1:4173");

  const crossOrigin = response();
  await handler(request("POST", "/openmotion-dsh/data/motion-api/phase1/call", {
    "content-type": "application/json",
    origin: "https://evil.example",
    "sec-fetch-site": "cross-site",
  }, manageBody), crossOrigin.res);
  expect(crossOrigin.state.status).toBe(403);
  expect(JSON.parse(crossOrigin.state.body).error).toContain("same-origin JSON");
  expect(fetcher).not.toHaveBeenCalled();

  const textPlain = response();
  await handler(request("POST", "/openmotion-dsh/data/motion-api/projects", {
    "content-type": "text/plain",
    origin: "http://" + HOST,
    "sec-fetch-site": "same-origin",
  }, createBody), textPlain.res);
  expect(textPlain.state.status).toBe(403);
  expect(fetcher).not.toHaveBeenCalled();

  const sameSite = response();
  await handler(request("POST", "/openmotion-dsh/data/motion-api/phase1/call", {
    "content-type": "application/json",
    origin: "http://" + HOST,
    "sec-fetch-site": "same-site",
  }, manageBody), sameSite.res);
  expect(sameSite.state.status).toBe(403);
  expect(fetcher).not.toHaveBeenCalled();
});

it("accepts a same-origin JSON mutation and forwards the fixed project action", async () => {
  const fetcher = vi.fn(async () => Response.json({ title: "Alpha" }));
  vi.stubGlobal("fetch", fetcher);
  const handler = createDataBridgeHandler("http://127.0.0.1:4173");

  const { res, state } = response();
  await handler(request("POST", "/openmotion-dsh/data/motion-api/phase1/call", {
    "content-type": "application/json; charset=utf-8",
    origin: "http://" + HOST,
    "sec-fetch-site": "same-origin",
  }, manageBody), res);

  expect(state.status).toBe(200);
  expect(fetcher).toHaveBeenCalledTimes(1);
  const [url, init] = fetcher.mock.calls[0] as unknown as [string, RequestInit];
  expect(url).toBe("http://127.0.0.1:4173/motion-api/phase1/call");
  expect(init.method).toBe("POST");
  expect((init.headers as Record<string, string>).Origin).toBe("http://127.0.0.1:4173");
  expect(JSON.parse(String(init.body))).toEqual(manageBody);
});

it("validates the Origin and Fetch Metadata headers of mutation requests", () => {
  const base = { host: HOST, "content-type": "application/json" };
  const req = (headers: Record<string, string>) => ({ method: "POST", headers } as unknown as IncomingMessage);

  expect(isTrustedProjectMutation(req({ ...base, origin: "http://" + HOST }))).toBe(true);
  expect(isTrustedProjectMutation(req({ ...base, origin: "http://" + HOST, "sec-fetch-site": "same-origin" }))).toBe(true);
  expect(isTrustedProjectMutation(req({ ...base, origin: "https://evil.example", "sec-fetch-site": "cross-site" }))).toBe(false);
  expect(isTrustedProjectMutation(req({ ...base, origin: "http://" + HOST, "sec-fetch-site": "same-site" }))).toBe(false);
  expect(isTrustedProjectMutation(req({ ...base, origin: "null" }))).toBe(false);
  expect(isTrustedProjectMutation(req(base))).toBe(false);
  expect(isTrustedProjectMutation(req({ ...base, origin: "http://" + HOST, "content-type": "text/plain" }))).toBe(false);
});

it("requires host authentication for every data bridge POST", () => {
  expect(dataBridgeAuthPolicy({ method: "POST" })).toBe("required");
  expect(dataBridgeAuthPolicy({ method: "GET" })).toBe("anonymous");
  expect(dataBridgeAuthPolicy({ method: "HEAD" })).toBe("anonymous");
});
