// @vitest-environment happy-dom
import { LEAVE_GUARD_TIMEOUT_MS, type ChromeV1, type MountContext } from "@opendesignai/contracts";
import { createFakeHost, requestFakeLeave } from "@opendesignai/contracts/testing";
import { connectShell } from "@opendesignai/shell-sdk";
import { ShellProvider, type ShellProviderProps } from "@opendesignai/shell-sdk/react";
import { act } from "react";
import { createRoot } from "react-dom/client";
import { expect, it, vi, type TestContext } from "vitest";
import { useShellActiveProject, useShellLeaveGuard } from "../motion/shell/workspaceEdits";
import { createLegacyHost } from "./bridge";

type Request = ChromeV1["events"]["leaveRequested"];

const cases = [
  {
    name: "contract fake host",
    start() {
      const host = createFakeHost({ product: "motion" });
      return { context: host.context(), leave: () => requestFakeLeave(host), dispose() {} };
    },
  },
  {
    name: "standalone host bridge",
    start() {
      const host = createLegacyHost();
      return {
        context: host.context,
        async leave() {
          const result = await host.context.bridge.invoke("chrome@1", "navigate", {
            to: "/explore",
          });
          return result.ok;
        },
        dispose: host.dispose,
      };
    },
  },
];

async function guarded({ onTestFinished }: TestContext, start: (typeof cases)[number]["start"]) {
  globalThis.IS_REACT_ACT_ENVIRONMENT = true;
  vi.useFakeTimers();
  const ask = vi.spyOn(window, "confirm").mockReturnValue(false);
  const host = start();
  const sdk = await connectShell(host.context.bridge);
  const invoke = vi.spyOn(host.context.bridge, "invoke");
  const requested = vi.fn<(request: Request) => void>();
  const unsubscribe = sdk.chrome.on("leaveRequested", requested);
  const save = Promise.withResolvers<void>();
  const flush = vi.fn(() => save.promise);
  const root = createRoot(document.createElement("div"));
  const historyBefore = location.pathname;
  onTestFinished(async () => {
    await act(async () => root.unmount());
    unsubscribe();
    host.dispose();
    invoke.mockRestore();
    ask.mockRestore();
    vi.useRealTimers();
    history.replaceState(null, "", historyBefore);
  });
  function Editor({ message }: { message: string | null }) {
    useShellLeaveGuard(message, flush);
    return null;
  }
  const props: ShellProviderProps = { context: host.context, sdk };
  const render = (message: string | null) =>
    act(async () =>
      root.render(
        <ShellProvider {...props}>
          <Editor message={message} />
        </ShellProvider>,
      ),
    );
  await render("Unsaved Motion edits");
  return { ...host, sdk, requested, invoke, save, flush, ask, render };
}

it.for(cases)(
  "$name waits for Motion's save and releases only Motion's slot",
  async ({ start }, test) => {
    const { sdk, leave, requested, invoke, save, flush, ask } = await guarded(test, start);
    await sdk.chrome.setLeaveGuard({ id: "another-slot", guard: { message: "Other work" } });
    const left = leave();
    expect(requested).toHaveBeenCalledExactlyOnceWith({
      reason: "navigate",
      requestId: expect.any(String),
    });
    expect(flush).toHaveBeenCalledOnce();
    const [{ requestId }] = requested.mock.lastCall!;
    expect(
      invoke.mock.calls.some(
        ([capability, method]) => capability === "chrome@1" && method === "confirmLeave",
      ),
    ).toBe(false);
    save.resolve();
    await expect(left).resolves.toBe(true);
    await vi.advanceTimersByTimeAsync(0);
    const chromeWrites = invoke.mock.calls.filter(([capability]) => capability === "chrome@1");
    expect(chromeWrites.map(([, method, params]) => [method, params])).toContainEqual([
      "confirmLeave",
      { requestId },
    ]);
    const clears = chromeWrites.filter(
      ([, method, params]) => method === "setLeaveGuard" && params?.guard === null,
    );
    expect(clears).toHaveLength(1);
    expect(clears[0]?.[2]?.id).toEqual(expect.any(String));
    expect(clears[0]?.[2]?.id).not.toBe("another-slot");
    expect(ask).not.toHaveBeenCalled();
  },
);

it.for(cases)(
  "$name gives up waiting at ten seconds with the guard still set",
  async ({ start, name }, test) => {
    const { leave, flush, ask, requested } = await guarded(test, start);
    const outcome = vi.fn();
    const left = leave().then(outcome);
    await vi.advanceTimersByTimeAsync(LEAVE_GUARD_TIMEOUT_MS - 1);
    expect(flush).toHaveBeenCalledOnce();
    expect(requested).toHaveBeenCalledOnce();
    expect(outcome).not.toHaveBeenCalled();
    expect(ask).not.toHaveBeenCalled();
    await vi.advanceTimersByTimeAsync(1);
    await left;
    expect(outcome).toHaveBeenCalledExactlyOnceWith(false);
    if (name === "standalone host bridge")
      expect(ask).toHaveBeenCalledExactlyOnceWith("Unsaved Motion edits");
  },
);

it("keeps dirty edits guarded after a stale leave and reflects changes during a failed save", async (test) => {
  const { leave, save, flush, invoke, render } = await guarded(test, cases[1].start);
  const cleared = () =>
    invoke.mock.calls.filter(
      ([, method, params]) => method === "setLeaveGuard" && params?.guard === null,
    );
  const first = leave();
  await vi.advanceTimersByTimeAsync(LEAVE_GUARD_TIMEOUT_MS);
  await expect(first).resolves.toBe(false);
  save.resolve();
  await vi.advanceTimersByTimeAsync(0);
  expect.soft(cleared()).toHaveLength(0);

  const secondSave = Promise.withResolvers<void>();
  flush.mockReturnValueOnce(secondSave.promise);
  const second = leave();
  expect.soft(flush).toHaveBeenCalledTimes(2);
  void secondSave.promise.catch(() => undefined);
  await render(null);
  expect.soft(cleared()).toHaveLength(0);
  secondSave.reject(new Error("Save failed"));
  await vi.advanceTimersByTimeAsync(0);
  await expect(second).resolves.toBe(true);
  expect(cleared()).toHaveLength(1);
});

it("binds standalone settings and publishes changes to the active project", async ({
  onTestFinished,
}) => {
  globalThis.IS_REACT_ACT_ENVIRONMENT = true;
  const host = createLegacyHost();
  const sdk = await connectShell(host.context.bridge);
  const settings = vi.fn();
  const unbind = host.bindSettings(settings);
  const changed = vi.fn();
  const unsubscribe = sdk.projects.on("activeChanged", changed);
  const root = createRoot(document.createElement("div"));
  onTestFinished(() => {
    unsubscribe();
    unbind();
    host.dispose();
  });
  const project = { id: "project", title: "Movie", href: "/editor/project#project/project" };
  function Editor({ open }: { open: boolean }) {
    useShellActiveProject(open ? project.id : undefined, project.title, project.href);
    return null;
  }
  const mount = (context: MountContext, open: boolean) =>
    act(async () =>
      root.render(
        <ShellProvider context={context}>
          <Editor open={open} />
        </ShellProvider>,
      ),
    );
  try {
    await expect(
      sdk.chrome.openSettings({ section: "providers", provider: "fal" }),
    ).resolves.toEqual({ ok: true, data: null });
    expect(settings).toHaveBeenCalledExactlyOnceWith({ section: "providers", provider: "fal" });
    await mount(host.context, true);
    await expect(sdk.projects.getActive()).resolves.toEqual({ ok: true, data: { project } });
    await mount(host.context, false);
    await expect(sdk.projects.getActive()).resolves.toEqual({ ok: true, data: { project: null } });
    expect(changed.mock.calls).toEqual([[{ project }], [{ project: null }]]);
  } finally {
    await act(async () => root.unmount());
  }
});
