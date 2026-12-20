import { describe, expect, it } from "vitest";
import {
  clampOffset,
  clampZoom,
  computeContainScale,
  computeCoverScale,
  effectiveDimensions,
  rotateClockwise,
  zoomAtPoint,
} from "./imageCropMath";

describe("imageCropMath", () => {
  it("swaps dimensions on 90 and 270 degree rotations", () => {
    expect(effectiveDimensions(800, 400, 0)).toEqual({ width: 800, height: 400 });
    expect(effectiveDimensions(800, 400, 180)).toEqual({ width: 800, height: 400 });
    expect(effectiveDimensions(800, 400, 90)).toEqual({ width: 400, height: 800 });
    expect(effectiveDimensions(800, 400, 270)).toEqual({ width: 400, height: 800 });
  });

  it("computes cover and contain scales for rectangular images", () => {
    // 1000x500 image in a 200x200 frame
    expect(computeCoverScale(1000, 500, 200, 0)).toBeCloseTo(0.4);
    expect(computeContainScale(1000, 500, 200, 0)).toBeCloseTo(0.2);

    // Rotated 90° becomes 500x1000 — same cover/contain ratios for a square frame
    expect(computeCoverScale(1000, 500, 200, 90)).toBeCloseTo(0.4);
    expect(computeContainScale(1000, 500, 200, 90)).toBeCloseTo(0.2);
  });

  it("handles zero or invalid dimensions safely", () => {
    expect(computeCoverScale(0, 500, 200)).toBe(1);
    expect(computeContainScale(500, 0, 200)).toBe(1);
    expect(clampZoom(Number.NaN, 0.2, 4)).toBe(0.2);
  });

  it("clamps zoom within bounds", () => {
    expect(clampZoom(0.1, 0.25, 4)).toBe(0.25);
    expect(clampZoom(10, 0.25, 4)).toBe(4);
    expect(clampZoom(1.5, 0.25, 4)).toBe(1.5);
  });

  it("clamps pan offset within frame bounds when covering", () => {
    // 1000x500 scaled by 0.4 -> 400x200 in 200x200 frame
    // maxX = |400 - 200| / 2 = 100, maxY = |200 - 200| / 2 = 0
    expect(clampOffset(150, 50, 1000, 500, 200, 0.4, 0)).toEqual({ x: 100, y: 0 });
    expect(clampOffset(-150, -50, 1000, 500, 200, 0.4, 0)).toEqual({ x: -100, y: 0 });
  });

  it("allows aligning within frame when zoomed out to contain", () => {
    // 1000x500 scaled by 0.2 -> 200x100 in 200x200 frame
    // maxX = 0, maxY = |100 - 200| / 2 = 50
    expect(clampOffset(40, 80, 1000, 500, 200, 0.2, 0)).toEqual({ x: 0, y: 50 });
  });

  it("keeps the point under the pivot anchored when zooming", () => {
    // Zooming 2x around pivot (50, 0) from offset (0, 0) shifts offset to (-50, 0)
    const next = zoomAtPoint({ x: 0, y: 0 }, 1, 2, 50, 0);
    expect(next).toEqual({ x: -50, y: 0 });

    // Zooming around the center (0, 0) keeps offset scaled proportionally
    expect(zoomAtPoint({ x: 10, y: -20 }, 1, 2, 0, 0)).toEqual({ x: 20, y: -40 });
  });

  it("rotates clockwise in 90-degree increments", () => {
    expect(rotateClockwise(0)).toBe(90);
    expect(rotateClockwise(90)).toBe(180);
    expect(rotateClockwise(180)).toBe(270);
    expect(rotateClockwise(270)).toBe(0);
  });
});
