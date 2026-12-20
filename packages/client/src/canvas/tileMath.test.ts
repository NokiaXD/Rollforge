import { describe, expect, it } from "vitest";
import type { TileRecord } from "@rollforge/protocol";
import {
  computeTilePlacement,
  findTileAt,
  nextTileZIndex,
  reorderTiles,
  replaceTile,
  resizeTileRect,
} from "./tileMath";

const sampleTiles: TileRecord[] = [
  { id: "a", x: 0, y: 0, w: 100, h: 100, img: "/a.png", zIndex: 0 },
  { id: "b", x: 50, y: 50, w: 100, h: 100, img: "/b.png", zIndex: 1 },
  { id: "c", x: 200, y: 200, w: 50, h: 50, img: "/c.png", zIndex: 2 },
];

describe("computeTilePlacement", () => {
  it("centers a normal-sized image on the drop point", () => {
    const p = computeTilePlacement(200, 100, 500, 300, 50);
    expect(p).toEqual({ x: 400, y: 250, w: 200, h: 100 });
  });

  it("scales down oversized images to max 8 cells while keeping aspect ratio", () => {
    const p = computeTilePlacement(1600, 800, 500, 500, 50);
    expect(p.w).toBe(400);
    expect(p.h).toBe(200);
    expect(p.x).toBe(300);
    expect(p.y).toBe(400);
  });

  it("scales up tiny images to at least 1 cell", () => {
    const p = computeTilePlacement(20, 10, 100, 100, 50);
    expect(p.w).toBe(50);
    expect(p.h).toBe(25);
  });
});

describe("resizeTileRect", () => {
  const base = { x: 100, y: 100, w: 200, h: 100 };

  it("resizes from se handle keeping nw anchored", () => {
    expect(resizeTileRect(base, "se", 40, 20, 24, false)).toEqual({
      x: 100,
      y: 100,
      w: 240,
      h: 120,
    });
  });

  it("resizes from nw handle keeping se anchored", () => {
    expect(resizeTileRect(base, "nw", -50, -20, 24, false)).toEqual({
      x: 50,
      y: 80,
      w: 250,
      h: 120,
    });
  });

  it("enforces minimum size", () => {
    const r = resizeTileRect(base, "se", -500, -500, 30, false);
    expect(r.w).toBe(30);
    expect(r.h).toBe(30);
  });

  it("preserves aspect ratio when keepAspect is true", () => {
    const r = resizeTileRect(base, "se", 100, 10, 24, true);
    expect(r.w).toBe(300);
    expect(r.h).toBe(150);
  });
});

describe("reorderTiles", () => {
  it("moves a tile to the front and normalizes zIndex", () => {
    const out = reorderTiles(sampleTiles, "a", "front");
    expect(out.map((t) => t.id)).toEqual(["b", "c", "a"]);
    expect(out.map((t) => t.zIndex)).toEqual([0, 1, 2]);
  });

  it("moves a tile to the back", () => {
    const out = reorderTiles(sampleTiles, "c", "back");
    expect(out.map((t) => t.id)).toEqual(["c", "a", "b"]);
  });

  it("moves a tile forward one step", () => {
    const out = reorderTiles(sampleTiles, "a", "forward");
    expect(out.map((t) => t.id)).toEqual(["b", "a", "c"]);
  });

  it("moves a tile backward one step", () => {
    const out = reorderTiles(sampleTiles, "c", "backward");
    expect(out.map((t) => t.id)).toEqual(["a", "c", "b"]);
  });
});

describe("replaceTile / findTileAt / nextTileZIndex", () => {
  it("replaces a tile by id without mutating others", () => {
    const updated = { ...sampleTiles[0]!, hidden: true };
    const out = replaceTile(sampleTiles, updated);
    expect(out[0]?.hidden).toBe(true);
    expect(out[1]).toBe(sampleTiles[1]);
  });

  it("returns topmost tile on hit-test", () => {
    expect(findTileAt(sampleTiles, 60, 60)?.id).toBe("b");
    expect(findTileAt(sampleTiles, 10, 10)?.id).toBe("a");
    expect(findTileAt(sampleTiles, 999, 999)).toBeNull();
  });

  it("computes next zIndex", () => {
    expect(nextTileZIndex([])).toBe(0);
    expect(nextTileZIndex(sampleTiles)).toBe(3);
  });
});
