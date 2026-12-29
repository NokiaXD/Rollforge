import { describe, it, expect } from "vitest";
import type { SceneDrawing, SceneLight, SceneNote, SceneTemplate } from "@rollforge/protocol";
import {
  buildDiceFormula,
  colorNumToHex,
  computeAffectedTemplateCells,
  hexToColorNum,
  hitTestDrawing,
  hitTestLight,
  hitTestNote,
  hitTestTemplate,
  hitTestWall,
  isWindowWall,
  pointToSegmentDistance,
  snapBoxToGrid,
  snapWallEndpoint,
  snapWorldPoint,
  wallPresetProps,
} from "./canvasToolMath";

const drawing = (d: object) => d as unknown as SceneDrawing;
const template = (t: object) => t as unknown as SceneTemplate;
type Wall = Parameters<typeof hitTestWall>[0];
const wall = (w: object) => w as unknown as Wall;

describe("colors", () => {
  it("round-trips hex and falls back on garbage", () => {
    expect(hexToColorNum("#ff0000")).toBe(0xff0000);
    expect(colorNumToHex(0xff0000)).toBe("#ff0000");
    expect(colorNumToHex(0x0000ff)).toBe("#0000ff");
    expect(hexToColorNum("nope", 0x123456)).toBe(0x123456);
  });
});

describe("snapping", () => {
  it("snaps to cell centers, corners and halves; off is identity", () => {
    expect(snapWorldPoint({ x: 60, y: 70 }, 50, "center")).toEqual({ x: 75, y: 75 });
    expect(snapWorldPoint({ x: 60, y: 70 }, 50, "corner")).toEqual({ x: 50, y: 50 });
    expect(snapWorldPoint({ x: 60, y: 70 }, 50, "half")).toEqual({ x: 50, y: 75 });
    expect(snapWorldPoint({ x: 61, y: 71 }, 50, "off")).toEqual({ x: 61, y: 71 });
  });

  it("snaps a box outward to whole cells with a one-cell minimum", () => {
    expect(snapBoxToGrid({ x: 10, y: 10 }, { x: 90, y: 60 }, 50, true)).toEqual({
      x: 0,
      y: 0,
      w: 100,
      h: 100,
    });
    expect(snapBoxToGrid({ x: 60, y: 60 }, { x: 60, y: 60 }, 50, true).w).toBe(50);
    expect(snapBoxToGrid({ x: 10, y: 5 }, { x: 4, y: 20 }, 50, false)).toEqual({
      x: 4,
      y: 5,
      w: 6,
      h: 15,
    });
  });

  it("prefers an existing wall vertex over the grid", () => {
    const walls = [wall({ x1: 103, y1: 97, x2: 300, y2: 300 })];
    const p = snapWallEndpoint({ x: 100, y: 100 }, walls, 50, {
      snapGrid: true,
      snapVertices: true,
    });
    expect(p).toEqual({ x: 103, y: 97 });
    const g = snapWallEndpoint({ x: 100, y: 100 }, [], 50, { snapGrid: true, snapVertices: true });
    expect(g).toEqual({ x: 100, y: 100 });
  });
});

describe("wall presets", () => {
  it("windows block movement but not sight", () => {
    const w = wallPresetProps("window");
    expect(w).toEqual({ blocksMovement: true, blocksSight: false, door: "none" });
    expect(isWindowWall(wall(w))).toBe(true);
    expect(isWindowWall(wall(wallPresetProps("wall")))).toBe(false);
    expect(wallPresetProps("door-locked").door).toBe("locked");
    expect(wallPresetProps("door-closed").door).toBe("closed");
  });
});

describe("pointToSegmentDistance", () => {
  it("measures to the segment, clamping at the ends", () => {
    expect(pointToSegmentDistance(5, 3, 0, 0, 10, 0)).toBe(3);
    expect(pointToSegmentDistance(-4, 3, 0, 0, 10, 0)).toBe(5);
    expect(pointToSegmentDistance(3, 4, 0, 0, 0, 0)).toBe(5);
  });
});

describe("computeAffectedTemplateCells", () => {
  it("circle of one cell radius around a cell center hits the plus shape", () => {
    const cells = computeAffectedTemplateCells(
      { kind: "circle", x: 125, y: 125, angle: 0, distance: 50 },
      50,
      500,
      500,
    );
    expect(cells).toHaveLength(5);
  });

  it("rect covers cells whose centers fall inside", () => {
    const cells = computeAffectedTemplateCells(
      { kind: "rect", x: 100, y: 100, angle: 0, distance: 100, width: 100 },
      50,
      500,
      500,
    );
    expect(cells).toHaveLength(4);
  });

  it("line honours its width", () => {
    const cells = computeAffectedTemplateCells(
      { kind: "line", x: 0, y: 25, angle: 0, distance: 150, width: 50 },
      50,
      500,
      500,
    );
    expect(cells).toHaveLength(3);
  });

  it("cone only includes cells in front", () => {
    const cells = computeAffectedTemplateCells(
      { kind: "cone", x: 25, y: 25, angle: 0, distance: 150, coneAngle: Math.PI / 2 },
      50,
      500,
      500,
    );
    expect(cells.length).toBeGreaterThan(0);
    for (const c of cells) expect(c.x).toBeGreaterThanOrEqual(0);
  });

  it("returns nothing for a zero distance", () => {
    expect(
      computeAffectedTemplateCells({ kind: "circle", x: 0, y: 0, angle: 0, distance: 0 }, 50, 500, 500),
    ).toEqual([]);
  });
});

describe("hit testing", () => {
  it("freehand and line", () => {
    const free = drawing({
      id: "a",
      kind: "freehand",
      points: [
        { x: 0, y: 0 },
        { x: 100, y: 0 },
      ],
      color: 1,
      strokeWidth: 4,
    });
    expect(hitTestDrawing(free, { x: 50, y: 5 })).toBe(true);
    expect(hitTestDrawing(free, { x: 50, y: 60 })).toBe(false);
    const line = drawing({ id: "b", kind: "line", x1: 0, y1: 0, x2: 0, y2: 100, color: 1, strokeWidth: 4 });
    expect(hitTestDrawing(line, { x: 3, y: 50 })).toBe(true);
    expect(hitTestDrawing(line, { x: 80, y: 50 })).toBe(false);
  });

  it("rect: edge always, interior only when filled", () => {
    const base = { id: "r", kind: "rect", x: 0, y: 0, w: 200, h: 200, color: 1, strokeWidth: 2 };
    expect(hitTestDrawing(drawing(base), { x: 100, y: 100 })).toBe(false);
    expect(hitTestDrawing(drawing(base), { x: 100, y: 2 })).toBe(true);
    expect(hitTestDrawing(drawing({ ...base, fill: true }), { x: 100, y: 100 })).toBe(true);
  });

  it("circle: ring unless filled", () => {
    const base = { id: "c", kind: "circle", x: 0, y: 0, radius: 100, color: 1, strokeWidth: 2 };
    expect(hitTestDrawing(drawing(base), { x: 0, y: 0 })).toBe(false);
    expect(hitTestDrawing(drawing(base), { x: 100, y: 0 })).toBe(true);
    expect(hitTestDrawing(drawing({ ...base, fill: true }), { x: 0, y: 0 })).toBe(true);
  });

  it("text uses an approximate box", () => {
    const t = drawing({ id: "t", kind: "text", x: 10, y: 10, text: "hola", fontSize: 20, color: 1 });
    expect(hitTestDrawing(t, { x: 30, y: 20 })).toBe(true);
    expect(hitTestDrawing(t, { x: 500, y: 500 })).toBe(false);
  });

  it("templates, walls, lights, notes", () => {
    const tpl = template({ id: "x", kind: "circle", x: 0, y: 0, angle: 0, distance: 100 });
    expect(hitTestTemplate(tpl, { x: 50, y: 0 })).toBe(true);
    expect(hitTestTemplate(tpl, { x: 500, y: 0 })).toBe(false);
    const w = wall({ x1: 0, y1: 0, x2: 100, y2: 0 });
    expect(hitTestWall(w, { x: 50, y: 4 })).toBe(true);
    expect(hitTestWall(w, { x: 50, y: 40 })).toBe(false);
    expect(hitTestLight({ x: 0, y: 0 } as SceneLight, { x: 5, y: 5 })).toBe(true);
    expect(hitTestLight({ x: 0, y: 0 } as SceneLight, { x: 50, y: 5 })).toBe(false);
    expect(hitTestNote({ x: 0, y: 0 } as SceneNote, { x: 10, y: 10 })).toBe(true);
    expect(hitTestNote({ x: 0, y: 0 } as SceneNote, { x: 100, y: 10 })).toBe(false);
  });
});

describe("buildDiceFormula", () => {
  it("joins terms in die order and appends the modifier", () => {
    expect(buildDiceFormula({ 20: 1 })).toBe("1d20");
    expect(buildDiceFormula({ 20: 1, 6: 2 }, 3)).toBe("2d6 + 1d20 + 3");
    expect(buildDiceFormula({ 8: 1 }, -2)).toBe("1d8 - 2");
  });

  it("is empty with no dice", () => {
    expect(buildDiceFormula({}, 5)).toBe("");
  });
});
