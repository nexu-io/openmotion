// @vitest-environment happy-dom
import { act, useRef, useState } from "react";
import { afterEach, expect, it, vi } from "vitest";
import {
  hostDocumentState,
  mountHostedMotion,
  settleOverlays,
} from "../../utils/motionDom.testHelpers";
import { cleanupMounted, mountHost } from "../ui/mountHost.testHelpers";
import { ExportDialog } from "./ExportDialog";

vi.mock("../studioPanelImports", () => ({ RenderQueuePanel: () => <p>Queue</p> }));

(globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

afterEach(cleanupMounted);

function HeaderExport() {
  const [open, setOpen] = useState(false);
  const trigger = useRef<HTMLButtonElement>(null);
  return (
    <>
      <button ref={trigger} data-testid="header-export" onClick={() => setOpen(true)}>
        Export
      </button>
      <ExportDialog open={open} onOpenChange={setOpen} triggerRef={trigger} />
    </>
  );
}

const panel = () => document.querySelector<HTMLElement>('[data-testid="export-dialog"]');

async function openFrom(root: ParentNode) {
  const trigger = root.querySelector<HTMLButtonElement>('[data-testid="header-export"]')!;
  act(() => trigger.focus());
  act(() => trigger.click());
  await settleOverlays();
  return trigger;
}

it("traps focus without locking host scrolling when mounted, and keeps the standalone lock", async () => {
  const hosted = mountHostedMotion(<HeaderExport />);
  const trigger = await openFrom(hosted.el);
  expect(hosted.el.contains(panel())).toBe(true);
  expect(hosted.el.contains(document.querySelector(".z-140"))).toBe(true);
  expect(panel()!.contains(document.activeElement)).toBe(true);
  expect(hostDocumentState()).toEqual(hosted.before);

  act(() => {
    document.activeElement!.dispatchEvent(
      new KeyboardEvent("keydown", { key: "Escape", bubbles: true, cancelable: true }),
    );
  });
  await settleOverlays();
  expect(panel()).toBeNull();
  expect(document.activeElement).toBe(trigger);
  expect(await hosted.unmount()).toEqual({ ...hosted.before, leftovers: 0 });

  const standalone = mountHost(<HeaderExport />);
  const unlocked = hostDocumentState();
  await openFrom(standalone);
  expect(panel()).not.toBeNull();
  expect(hostDocumentState().body).not.toBe(unlocked.body);
});
