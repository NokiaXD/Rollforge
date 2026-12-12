import { describe, it, expect } from "vitest";
import type { WallSegment } from "@rollforge/protocol";
import { computeVisibilityPolygon } from "./visionRaycast";

describe("computeVisibilityPolygon", () => {
  it("returns perimeter points at full range when no walls block sight", () => {
    const poly = computeVisibilityPolygon({ x: 0, y: 0 }, 100, [], 8);
    expect(poly.length).toBe(8);
    for (const p of poly) {
      expect(Math.hypot(p.x, p.y)).toBeCloseTo(100, 4);
    }
  });

  it("clips rays against sight-blocking walls and ignores open doors", () => {
    const walls: WallSegment[] = [
      { id: "w1", x1: 50, y1: -200, x2: 50, y2: 200, blocksMovement: true, blocksSight: true, door: "none" },
      { id: "d1", x1: -40, y1: -200, x2: -40, y2: 200, blocksMovement: true, blocksSight: true, door: "open" },
    ];
    const poly = computeVisibilityPolygon({ x: 0, y: 0 }, 100, walls, 16);
    expect(poly.length).toBeGreaterThanOrEqual(16);
    for (const p of poly) {
      expect(p.x).toBeLessThanOrEqual(50 + 1e-4);
    }
    const hasLeftFullRange = poly.some((p) => p.x < -90);
    expect(hasLeftFullRange).toBe(true);
  });
});
