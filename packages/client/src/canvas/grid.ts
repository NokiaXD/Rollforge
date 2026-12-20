import { Container, Graphics } from "pixi.js";
import type { GridType } from "@rollforge/protocol";

export type { GridType };

export interface GridDrawOptions {
  type?: GridType;
  offsetX?: number;
  offsetY?: number;
  alpha?: number;
}

export interface GridSegment {
  x1: number;
  y1: number;
  x2: number;
  y2: number;
}

/**
 * Normalizes a grid offset into `[0, period)` so grid lines tile evenly
 * across the whole scene for both positive and negative offsets.
 */
export function normalizeGridOffset(offset: number, period: number): number {
  if (!Number.isFinite(offset) || !Number.isFinite(period) || period <= 0) {
    return 0;
  }
  const mod = offset % period;
  return mod < 0 ? mod + period : mod;
}

/**
 * Generates deduplicated line segments for a flat-top hexagonal grid where
 * `cellSize` is the flat-to-flat height of each hexagon.
 */
export function computeHexGridSegments(
  worldWidth: number,
  worldHeight: number,
  cellSize: number,
  offsetX = 0,
  offsetY = 0,
): GridSegment[] {
  const safeCell = cellSize > 0 && Number.isFinite(cellSize) ? cellSize : 50;
  const radius = safeCell / Math.sqrt(3);
  const colStep = 1.5 * radius;
  const rowStep = safeCell;
  const halfRow = rowStep / 2;
  const halfRadius = radius / 2;

  // Repeat period keeps positive and negative offsets seamlessly tiled.
  const periodX = 3 * radius;
  const startOffsetX = normalizeGridOffset(offsetX, periodX) - periodX;
  const startOffsetY = normalizeGridOffset(offsetY, rowStep) - rowStep;

  const segments: GridSegment[] = [];
  const seen = new Set<string>();

  const pushEdge = (x1: number, y1: number, x2: number, y2: number) => {
    const a = `${Math.round(x1 * 10)},${Math.round(y1 * 10)}`;
    const b = `${Math.round(x2 * 10)},${Math.round(y2 * 10)}`;
    const key = a < b ? `${a}|${b}` : `${b}|${a}`;
    if (seen.has(key)) return;
    seen.add(key);
    segments.push({ x1, y1, x2, y2 });
  };

  let col = 0;
  for (let cx = startOffsetX; cx <= worldWidth + radius * 2; cx += colStep, col++) {
    const colShiftY = col % 2 === 1 ? halfRow : 0;
    for (let cy = startOffsetY + colShiftY; cy <= worldHeight + rowStep; cy += rowStep) {
      if (cx + radius < 0 || cx - radius > worldWidth) continue;
      if (cy + halfRow < 0 || cy - halfRow > worldHeight) continue;

      const v0x = cx + radius;
      const v0y = cy;
      const v1x = cx + halfRadius;
      const v1y = cy + halfRow;
      const v2x = cx - halfRadius;
      const v2y = cy + halfRow;
      const v3x = cx - radius;
      const v3y = cy;
      const v4x = cx - halfRadius;
      const v4y = cy - halfRow;
      const v5x = cx + halfRadius;
      const v5y = cy - halfRow;

      pushEdge(v0x, v0y, v1x, v1y);
      pushEdge(v1x, v1y, v2x, v2y);
      pushEdge(v2x, v2y, v3x, v3y);
      pushEdge(v3x, v3y, v4x, v4y);
      pushEdge(v4x, v4y, v5x, v5y);
      pushEdge(v5x, v5y, v0x, v0y);
    }
  }

  return segments;
}

/**
 * Generates deduplicated line segments for a pointy-top hexagonal grid where
 * `cellSize` is the flat-to-flat width of each hexagon.
 */
export function computePointyHexGridSegments(
  worldWidth: number,
  worldHeight: number,
  cellSize: number,
  offsetX = 0,
  offsetY = 0,
): GridSegment[] {
  const safeCell = cellSize > 0 && Number.isFinite(cellSize) ? cellSize : 50;
  const radius = safeCell / Math.sqrt(3);
  const colStep = safeCell;
  const rowStep = 1.5 * radius;
  const halfCol = colStep / 2;
  const halfRadius = radius / 2;

  const periodY = 3 * radius;
  const startOffsetX = normalizeGridOffset(offsetX, colStep) - colStep;
  const startOffsetY = normalizeGridOffset(offsetY, periodY) - periodY;

  const segments: GridSegment[] = [];
  const seen = new Set<string>();

  const pushEdge = (x1: number, y1: number, x2: number, y2: number) => {
    const a = `${Math.round(x1 * 10)},${Math.round(y1 * 10)}`;
    const b = `${Math.round(x2 * 10)},${Math.round(y2 * 10)}`;
    const key = a < b ? `${a}|${b}` : `${b}|${a}`;
    if (seen.has(key)) return;
    seen.add(key);
    segments.push({ x1, y1, x2, y2 });
  };

  let row = 0;
  for (let cy = startOffsetY; cy <= worldHeight + radius * 2; cy += rowStep, row++) {
    const rowShiftX = row % 2 === 1 ? halfCol : 0;
    for (let cx = startOffsetX + rowShiftX; cx <= worldWidth + colStep; cx += colStep) {
      if (cx + halfCol < 0 || cx - halfCol > worldWidth) continue;
      if (cy + radius < 0 || cy - radius > worldHeight) continue;

      const v0x = cx;
      const v0y = cy - radius;
      const v1x = cx + halfCol;
      const v1y = cy - halfRadius;
      const v2x = cx + halfCol;
      const v2y = cy + halfRadius;
      const v3x = cx;
      const v3y = cy + radius;
      const v4x = cx - halfCol;
      const v4y = cy + halfRadius;
      const v5x = cx - halfCol;
      const v5y = cy - halfRadius;

      pushEdge(v0x, v0y, v1x, v1y);
      pushEdge(v1x, v1y, v2x, v2y);
      pushEdge(v2x, v2y, v3x, v3y);
      pushEdge(v3x, v3y, v4x, v4y);
      pushEdge(v4x, v4y, v5x, v5y);
      pushEdge(v5x, v5y, v0x, v0y);
    }
  }

  return segments;
}

export function drawGrid(
  parent: Container,
  worldWidth: number,
  worldHeight: number,
  cellSize: number,
  color = 0x2c313a,
  options: GridDrawOptions = {},
): Graphics {
  const grid = new Graphics();
  grid.x = 0;
  grid.y = 0;
  const safeCell = cellSize > 0 && Number.isFinite(cellSize) ? cellSize : 50;
  const rawAlpha = options.alpha ?? 0.6;
  const alpha = Number.isFinite(rawAlpha) ? Math.min(1, Math.max(0, rawAlpha)) : 0.6;

  if (alpha > 0 && options.type !== "gridless") {
    if (options.type === "hex" || options.type === "hex-pointy") {
      const segments =
        options.type === "hex-pointy"
          ? computePointyHexGridSegments(
              worldWidth,
              worldHeight,
              safeCell,
              options.offsetX ?? 0,
              options.offsetY ?? 0,
            )
          : computeHexGridSegments(
              worldWidth,
              worldHeight,
              safeCell,
              options.offsetX ?? 0,
              options.offsetY ?? 0,
            );
      for (const s of segments) {
        grid.moveTo(s.x1, s.y1).lineTo(s.x2, s.y2);
      }
      grid.stroke({ color, width: 1, alpha });
    } else {
      const startX = normalizeGridOffset(options.offsetX ?? 0, safeCell);
      const startY = normalizeGridOffset(options.offsetY ?? 0, safeCell);
      for (let x = startX; x <= worldWidth; x += safeCell) {
        grid.moveTo(x, 0).lineTo(x, worldHeight);
      }
      for (let y = startY; y <= worldHeight; y += safeCell) {
        grid.moveTo(0, y).lineTo(worldWidth, y);
      }
      grid.stroke({ color, width: 1, alpha });
    }
  }

  parent.addChild(grid);
  return grid;
}
