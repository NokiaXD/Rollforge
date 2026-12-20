import { describe, expect, it } from "vitest";
import { computeBackgroundPlacement } from "./background";
import { computeHexGridSegments, normalizeGridOffset } from "./grid";

describe("scene alignment helpers", () => {
  it("normalizes grid offsets into [0, cellSize)", () => {
    expect(normalizeGridOffset(0, 50)).toBe(0);
    expect(normalizeGridOffset(12, 50)).toBe(12);
    expect(normalizeGridOffset(62, 50)).toBe(12);
    expect(normalizeGridOffset(-10, 50)).toBe(40);
    expect(normalizeGridOffset(-60, 50)).toBe(40);
    expect(normalizeGridOffset(Number.NaN, 50)).toBe(0);
  });

  it("places native background from top-left with scale and offset", () => {
    expect(
      computeBackgroundPlacement(1000, 500, 2000, 1000, {
        fit: "native",
        scale: 1.5,
        offsetX: 20,
        offsetY: -10,
      }),
    ).toEqual({
      x: 20,
      y: -10,
      width: 1500,
      height: 750,
    });
  });

  it("centers cover and contain backgrounds around the scene center", () => {
    // 1000x500 in 1000x1000 -> cover scales x2 (2000x1000), centered at x=-500, y=0
    expect(
      computeBackgroundPlacement(1000, 500, 1000, 1000, { fit: "cover" }),
    ).toEqual({
      x: -500,
      y: 0,
      width: 2000,
      height: 1000,
    });

    // contain keeps 1000x500 centered at x=0, y=250
    expect(
      computeBackgroundPlacement(1000, 500, 1000, 1000, { fit: "contain" }),
    ).toEqual({
      x: 0,
      y: 250,
      width: 1000,
      height: 500,
    });
  });

  it("stretches background to fill scene dimensions with optional offset", () => {
    expect(
      computeBackgroundPlacement(800, 400, 1200, 900, {
        fit: "stretch",
        offsetX: 10,
        offsetY: 5,
      }),
    ).toEqual({
      x: 10,
      y: 5,
      width: 1200,
      height: 900,
    });
  });

  it("generates deduplicated flat-top hex segments with uniform edge length", () => {
    const cellSize = 50;
    const expectedEdge = cellSize / Math.sqrt(3);
    const segments = computeHexGridSegments(200, 200, cellSize, 0, 0);
    expect(segments.length).toBeGreaterThan(6);
    for (const s of segments) {
      const len = Math.hypot(s.x2 - s.x1, s.y2 - s.y1);
      expect(len).toBeCloseTo(expectedEdge, 5);
    }
    // Periodic offset by 3 * radius horizontally yields the same segment count
    const periodX = 3 * expectedEdge;
    const shifted = computeHexGridSegments(200, 200, cellSize, periodX, cellSize);
    expect(shifted.length).toBe(segments.length);
  });
});
