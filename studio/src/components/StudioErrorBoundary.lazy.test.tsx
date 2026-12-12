// @vitest-environment happy-dom
import { act } from "react";
import { createRoot } from "react-dom/client";
import { expect, it, vi } from "vitest";
import { StudioErrorBoundary } from "./StudioErrorBoundary";

vi.mock("./feedback/CrashFeedbackPrompt", () => { throw new Error("chunk unavailable"); });
vi.mock("../utils/studioTelemetry", () => ({ trackStudioEvent: vi.fn() }));

it("keeps crash recovery usable when optional feedback cannot load", async () => {
  const container = document.body.appendChild(document.createElement("div"));
  const root = createRoot(container);
  const consoleError = vi.spyOn(console, "error").mockImplementation(() => {});
  function Boom(): never { throw new Error("editor failed"); }
  try {
    await act(async () => { root.render(<StudioErrorBoundary><Boom /></StudioErrorBoundary>); });
    await act(async () => { await vi.dynamicImportSettled(); });
    expect(container.textContent).toContain("Something went wrong");
    expect(container.textContent).toContain("Try again");
    expect(container.querySelector(".om-recovery-feedback")).not.toBeNull();
  } finally {
    await act(async () => root.unmount());
    consoleError.mockRestore();
    container.remove();
  }
});
