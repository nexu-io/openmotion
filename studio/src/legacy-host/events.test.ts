// @vitest-environment happy-dom
import { connectShell } from "@opendesignai/shell-sdk";
import { expect, it, vi } from "vitest";
import { refreshAccountSummary } from "../motion/AccountSettings";
import { createLegacyHost } from "./bridge";

it("validates event namespaces and forwards legacy catalog invalidation until disposal", async ({
  onTestFinished,
}) => {
  const fetcher = vi
    .spyOn(globalThis, "fetch")
    .mockImplementation(async () => Response.json({ state: "signed-out" }));
  const removed = vi.spyOn(window, "removeEventListener");
  const host = createLegacyHost();
  onTestFinished(() => {
    host.dispose();
    fetcher.mockRestore();
    removed.mockRestore();
  });
  const sdk = await connectShell(host.context.bridge);
  expect(sdk.available("models@1")).toBe(true);
  const received = vi.fn();
  const changed = vi.fn();
  const unsubscribe = sdk.events.on("motion:agents-changed", received);
  sdk.models!.on("catalogChanged", changed);
  expect(await sdk.events.publish({ topic: "motion:agents-changed", payload: "refresh" })).toEqual({
    ok: true,
    data: { delivered: 1 },
  });
  expect(received).toHaveBeenCalledExactlyOnceWith("refresh");
  expect(await sdk.events.publish({ topic: "malformed" })).toMatchObject({
    ok: false,
    error: { code: "INVALID_PARAMS" },
  });
  expect(await sdk.events.publish({ topic: "shell:agents-changed" })).toMatchObject({
    ok: false,
    error: { code: "POLICY_DENIED" },
  });
  expect(changed).not.toHaveBeenCalled();
  await refreshAccountSummary(false, { notifyAccountChanged: true });
  expect(changed).toHaveBeenCalledExactlyOnceWith(null);
  unsubscribe();
  expect(await sdk.events.publish({ topic: "motion:agents-changed" })).toEqual({
    ok: true,
    data: { delivered: 0 },
  });
  host.dispose();
  expect(removed).toHaveBeenCalledWith("motion:account-changed", expect.any(Function));
  await refreshAccountSummary(false, { notifyAccountChanged: true });
  expect(changed).toHaveBeenCalledTimes(1);
});
