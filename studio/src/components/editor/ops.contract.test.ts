/**
 * Editor operation contracts.
 *
 * The canvas/timeline command helpers are the boundary every studio gesture goes through, so
 * these cases pin the observable behavior of move, resize and retime instead of restating the
 * option object. Undo and origin handling are asserted through the source markers the commands
 * write, which is what the replay and resolver-shadow paths read back.
 */
import { describe, expect, it } from "vitest";
import { applyCanvasCommand, canvasCommandLabel } from "../../../../packages/edit-core/canvas-commands";
import type { CanvasCommand } from "../../../../packages/edit-core/canvas-schema";
import {
  DEFAULT_COMPOSITION_DURATION_SECONDS,
  timelineSpansOverlap,
  timelineTimesTouch,
} from "../../../../packages/edit-core/time-bounds";
import { applyTimelineCommand } from "../../../../packages/edit-core/timeline-commands";

const STAGE =
  '<div data-composition-id="stage" data-duration="6"><div id="a" style="translate: 3px 4px">A</div><div id="b">B</div></div>';

describe("canvas move", () => {
  it("writes the requested position onto the target element", () => {
    const moved = applyCanvasCommand(STAGE, {
      kind: "moveCanvasElement",
      target: { id: "a" },
      mode: "playhead",
      x: 20,
      y: 30,
      time: 2,
    } as CanvasCommand);
    expect(moved).toMatch(/translate:\s*20px 30px/);
  });

  it("preserves the authored baseline so the move can be undone without another snapshot", () => {
    const moved = applyCanvasCommand(STAGE, {
      kind: "moveCanvasElement",
      target: { id: "a" },
      mode: "playhead",
      x: 20,
      y: 30,
      time: 2,
    } as CanvasCommand);
    expect(moved).toContain('data-hf-studio-original-inline-translate="3px 4px"');
  });

  it("labels a move for the edit-history entry", () => {
    expect(canvasCommandLabel({ kind: "moveCanvasElement", target: { id: "a" }, x: 1, y: 1 } as CanvasCommand)).toBe(
      "Move layer",
    );
  });

  it("rejects a non-finite position instead of writing NaN into the source", () => {
    expect(() =>
      applyCanvasCommand(STAGE, {
        kind: "moveCanvasElement",
        target: { id: "a" },
        mode: "playhead",
        x: Number.NaN,
        y: 0,
      } as CanvasCommand),
    ).toThrow(/Invalid canvas position/);
  });
});

describe("canvas resize", () => {
  const boxSource = '<div data-composition-id="stage"><div id="a">A</div></div>';

  it("labels a corner resize differently from a move", () => {
    const resize: CanvasCommand = {
      kind: "setCanvasBox",
      target: { id: "a" },
      box: { left: 0, top: 0, width: 100, height: 50, corner: "se" },
    };
    expect(canvasCommandLabel(resize)).toBe("Resize layer");
  });

  it("writes the dragged size for a south-east corner", () => {
    const resized = applyCanvasCommand(boxSource, {
      kind: "setCanvasBox",
      target: { id: "a" },
      box: { left: 0, top: 0, width: 100, height: 50, corner: "se" },
    } as CanvasCommand);
    expect(resized).toMatch(/width:\s*100px/);
    expect(resized).toMatch(/height:\s*50px/);
  });

  it("writes the dragged position for a full box with no corner", () => {
    const resized = applyCanvasCommand(boxSource, {
      kind: "setCanvasBox",
      target: { id: "a" },
      box: { left: 10, top: 20, width: 100, height: 50 },
    } as CanvasCommand);
    expect(resized).toMatch(/left:\s*10px/);
    expect(resized).toMatch(/top:\s*20px/);
  });

  it("rejects a non-positive or non-finite box instead of writing it", () => {
    const badBox = (box: Record<string, unknown>) =>
      applyCanvasCommand(boxSource, {
        kind: "setCanvasBox",
        target: { id: "a" },
        box,
      } as unknown as CanvasCommand);
    expect(() => badBox({ left: 0, top: 0, width: 0, height: 50, corner: "se" })).toThrow();
    expect(() => badBox({ left: 0, top: Number.NaN, width: 10, height: 50, corner: "se" })).toThrow();
  });

  it("rejects an unknown resize corner", () => {
    expect(() =>
      applyCanvasCommand(boxSource, {
        kind: "setCanvasBox",
        target: { id: "a" },
        box: { left: 0, top: 0, width: 10, height: 10, corner: "middle" },
      } as unknown as CanvasCommand),
    ).toThrow(/corner/i);
  });
});

describe("canvas batch edits", () => {
  it("applies every patch in one command", () => {
    const result = applyCanvasCommand(STAGE, {
      kind: "editElements",
      patches: [
        { target: { id: "a" }, operations: [{ type: "inline-style", property: "left", value: "7px" }] },
        { target: { id: "b" }, operations: [{ type: "inline-style", property: "left", value: "9px" }] },
      ],
    });
    expect(result).toMatch(/left:\s*7px/);
    expect(result).toMatch(/left:\s*9px/);
  });

  it("fails the whole batch when any target cannot be resolved", () => {
    expect(() =>
      applyCanvasCommand(STAGE, {
        kind: "editElements",
        patches: [
          { target: { id: "a" }, operations: [{ type: "text-content", property: "", value: "changed" }] },
          { target: { id: "absent" }, operations: [{ type: "inline-style", property: "color", value: "red" }] },
        ],
      }),
    ).toThrow(/not found/);
  });
});

describe("timeline retime", () => {
  const timelineSource =
    '<div data-composition-id="scene" data-duration="10"><video id="v" data-hf-id="v" src="v.mp4" data-start="1" data-duration="4" data-track-index="1"></video></div>';

  it("keeps clip timing helpers consistent at the duration boundary", () => {
    expect(DEFAULT_COMPOSITION_DURATION_SECONDS).toBeGreaterThan(0);
    expect(timelineTimesTouch(1, 1)).toBe(true);
    expect(timelineSpansOverlap(0, 1, 1, 2)).toBe(false);
    expect(timelineSpansOverlap(0, 2, 1, 3)).toBe(true);
  });

  it("retimes a clip through the shared command entry point", () => {
    const retimed = applyTimelineCommand(timelineSource, {
      kind: "moveClips",
      changes: [{ hfId: "v", start: 4 }],
    });
    expect(retimed).toMatch(/data-start="4"/);
  });

  it("rejects a retime for a clip that is not in the composition", () => {
    expect(() =>
      applyTimelineCommand(timelineSource, {
        kind: "moveClips",
        changes: [{ hfId: "absent", start: 2 }],
      }),
    ).toThrow(/Missing clip/);
  });
});
