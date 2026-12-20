import { describe, it, expect } from "vitest";
import { measureGridDistance } from "./gridMath";

describe("measureGridDistance", () => {
  it("supports 5-5-5, 5-10-5, and euclidean rules on square grids", () => {
    const common = { x1: 0, y1: 0, x2: 100, y2: 100, cellSize: 50, cellLength: 5, gridType: "square" as const };

    expect(measureGridDistance({ ...common, diagonalRule: "5-5-5" })).toEqual({
      cells: 2,
      distance: 10,
    });
    expect(measureGridDistance({ ...common, diagonalRule: "5-10-5" })).toEqual({
      cells: 3,
      distance: 15,
    });
    const euc = measureGridDistance({ ...common, diagonalRule: "euclidean" });
    expect(euc.cells).toBeCloseTo(2.83, 2);
    expect(euc.distance).toBeCloseTo(14.14, 2);
  });

  it("measures gridless distances directly in pixels divided by cellSize", () => {
    const res = measureGridDistance({
      x1: 0,
      y1: 0,
      x2: 150,
      y2: 200,
      cellSize: 50,
      cellLength: 5,
      gridType: "gridless",
    });
    expect(res).toEqual({ cells: 5, distance: 25 });
  });

  it("returns positive integer cell steps for flat and pointy hex grids", () => {
    const flat = measureGridDistance({
      x1: 0,
      y1: 0,
      x2: 100,
      y2: 0,
      cellSize: 50,
      cellLength: 5,
      gridType: "hex",
    });
    expect(flat.cells).toBeGreaterThanOrEqual(2);
    expect(flat.distance).toBe(flat.cells * 5);

    const pointy = measureGridDistance({
      x1: 0,
      y1: 0,
      x2: 0,
      y2: 100,
      cellSize: 50,
      cellLength: 5,
      gridType: "hex-pointy",
    });
    expect(pointy.cells).toBeGreaterThanOrEqual(2);
    expect(pointy.distance).toBe(pointy.cells * 5);
  });
});
