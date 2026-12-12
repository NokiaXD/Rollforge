import { describe, it, expect } from "vitest";
import type { WallSegment } from "@rollforge/protocol";
import { movementBlockedByWall, segmentsIntersect } from "./wallCollision";

describe("wallCollision", () => {
  it("detects crossing segments", () => {
    expect(segmentsIntersect(0, 0, 100, 100, 0, 100, 100, 0)).toBe(true);
    expect(segmentsIntersect(0, 0, 50, 0, 0, 10, 50, 10)).toBe(false);
  });

  it("blocks movement across solid walls and closed/locked doors, allows open doors", () => {
    const walls: WallSegment[] = [
      { id: "w1", x1: 50, y1: 0, x2: 50, y2: 100, blocksMovement: true, blocksSight: true, door: "none" },
      { id: "d1", x1: 150, y1: 0, x2: 150, y2: 100, blocksMovement: true, blocksSight: true, door: "open" },
      { id: "d2", x1: 250, y1: 0, x2: 250, y2: 100, blocksMovement: true, blocksSight: true, door: "closed" },
      { id: "w2", x1: 350, y1: 0, x2: 350, y2: 100, blocksMovement: false, blocksSight: true, door: "none" },
    ];

    expect(movementBlockedByWall(25, 50, 75, 50, walls)).toBe(true);
    expect(movementBlockedByWall(125, 50, 175, 50, walls)).toBe(false);
    expect(movementBlockedByWall(225, 50, 275, 50, walls)).toBe(true);
    expect(movementBlockedByWall(325, 50, 375, 50, walls)).toBe(false);
    expect(movementBlockedByWall(0, 50, 40, 50, walls)).toBe(false);
  });
});
