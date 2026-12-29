import type {
  SceneDrawing,
  SceneLight,
  SceneNote,
  SceneTemplate,
  WallDoorState,
  WallSegment,
} from "@rollforge/protocol";
import type { WallKindOption } from "../state/canvasToolbar";

export interface Point2D {
  x: number;
  y: number;
}

export function hexToColorNum(hex: string, fallback = 0xf59e0b): number {
  const clean = hex.trim().replace(/^#/, "");
  if (!/^[0-9a-fA-F]{6}$/.test(clean)) return fallback;
  const parsed = Number.parseInt(clean, 16);
  return Number.isFinite(parsed) ? parsed : fallback;
}

export function colorNumToHex(num: number): string {
  const clamped = Math.max(0, Math.min(0xffffff, Math.round(num)));
  return `#${clamped.toString(16).padStart(6, "0")}`;
}

export function snapWorldPoint(
  pt: Point2D,
  cellSize: number,
  mode: "off" | "center" | "corner" | "half",
): Point2D {
  if (mode === "off" || !(cellSize > 0) || !Number.isFinite(cellSize)) {
    return { x: pt.x, y: pt.y };
  }
  if (mode === "half") {
    const step = cellSize / 2;
    return {
      x: Math.round(pt.x / step) * step,
      y: Math.round(pt.y / step) * step,
    };
  }
  const off = mode === "center" ? 0.5 : 0;
  return {
    x: (Math.round(pt.x / cellSize - off) + off) * cellSize,
    y: (Math.round(pt.y / cellSize - off) + off) * cellSize,
  };
}

export function snapBoxToGrid(
  a: Point2D,
  b: Point2D,
  cellSize: number,
  snap: boolean,
): { x: number; y: number; w: number; h: number } {
  if (!snap || !(cellSize > 0)) {
    return {
      x: Math.min(a.x, b.x),
      y: Math.min(a.y, b.y),
      w: Math.abs(b.x - a.x),
      h: Math.abs(b.y - a.y),
    };
  }
  const minX = Math.floor(Math.min(a.x, b.x) / cellSize) * cellSize;
  const minY = Math.floor(Math.min(a.y, b.y) / cellSize) * cellSize;
  const maxX = Math.ceil(Math.max(a.x, b.x) / cellSize) * cellSize;
  const maxY = Math.ceil(Math.max(a.y, b.y) / cellSize) * cellSize;
  return {
    x: minX,
    y: minY,
    w: Math.max(cellSize, maxX - minX),
    h: Math.max(cellSize, maxY - minY),
  };
}

export function snapWallEndpoint(
  pt: Point2D,
  walls: readonly WallSegment[],
  cellSize: number,
  opts: { snapGrid: boolean; snapVertices: boolean; vertexRadiusPx?: number },
): Point2D {
  const radius = opts.vertexRadiusPx ?? Math.max(10, Math.min(20, cellSize * 0.35));
  if (opts.snapVertices && walls.length > 0) {
    let best: Point2D | null = null;
    let bestDist = radius;
    for (const w of walls) {
      const d1 = Math.hypot(pt.x - w.x1, pt.y - w.y1);
      if (d1 <= bestDist) {
        bestDist = d1;
        best = { x: w.x1, y: w.y1 };
      }
      const d2 = Math.hypot(pt.x - w.x2, pt.y - w.y2);
      if (d2 <= bestDist) {
        bestDist = d2;
        best = { x: w.x2, y: w.y2 };
      }
    }
    if (best) return best;
  }
  if (opts.snapGrid && cellSize > 0) {
    return snapWorldPoint(pt, cellSize, "corner");
  }
  return { x: Math.round(pt.x), y: Math.round(pt.y) };
}

export function wallPresetProps(kind: WallKindOption): {
  blocksMovement: boolean;
  blocksSight: boolean;
  door: WallDoorState;
} {
  switch (kind) {
    case "door-closed":
      return { blocksMovement: true, blocksSight: true, door: "closed" };
    case "door-locked":
      return { blocksMovement: true, blocksSight: true, door: "locked" };
    case "window":
      return { blocksMovement: true, blocksSight: false, door: "none" };
    case "wall":
    default:
      return { blocksMovement: true, blocksSight: true, door: "none" };
  }
}

export function isWindowWall(w: WallSegment): boolean {
  return Boolean(w.blocksMovement && !w.blocksSight && (!w.door || w.door === "none"));
}

export function pointToSegmentDistance(
  px: number,
  py: number,
  x1: number,
  y1: number,
  x2: number,
  y2: number,
): number {
  const dx = x2 - x1;
  const dy = y2 - y1;
  const lenSq = dx * dx + dy * dy;
  if (lenSq <= 1e-9) return Math.hypot(px - x1, py - y1);
  const t = Math.max(0, Math.min(1, ((px - x1) * dx + (py - y1) * dy) / lenSq));
  const projX = x1 + t * dx;
  const projY = y1 + t * dy;
  return Math.hypot(px - projX, py - projY);
}

function normalizeAngleDiff(a: number, b: number): number {
  let diff = a - b;
  while (diff > Math.PI) diff -= Math.PI * 2;
  while (diff < -Math.PI) diff += Math.PI * 2;
  return Math.abs(diff);
}

export function pointInTemplate(
  pt: Point2D,
  tpl: Pick<SceneTemplate, "kind" | "x" | "y" | "angle" | "distance" | "width" | "coneAngle">,
): boolean {
  if (tpl.distance <= 0) return false;
  if (tpl.kind === "circle") {
    return Math.hypot(pt.x - tpl.x, pt.y - tpl.y) <= tpl.distance + 1e-6;
  }
  if (tpl.kind === "cone") {
    const dist = Math.hypot(pt.x - tpl.x, pt.y - tpl.y);
    if (dist > tpl.distance + 1e-6) return false;
    if (dist <= 1e-6) return true;
    const ang = Math.atan2(pt.y - tpl.y, pt.x - tpl.x);
    const half = (tpl.coneAngle ?? Math.PI / 3) / 2;
    return normalizeAngleDiff(ang, tpl.angle) <= half + 1e-6;
  }
  if (tpl.kind === "line") {
    const cos = Math.cos(tpl.angle);
    const sin = Math.sin(tpl.angle);
    const relX = pt.x - tpl.x;
    const relY = pt.y - tpl.y;
    const along = relX * cos + relY * sin;
    const perp = Math.abs(-relX * sin + relY * cos);
    const halfW = (tpl.width ?? 30) / 2;
    return along >= -1e-6 && along <= tpl.distance + 1e-6 && perp <= halfW + 1e-6;
  }
  if (tpl.kind === "rect") {
    const cos = Math.cos(tpl.angle);
    const sin = Math.sin(tpl.angle);
    const relX = pt.x - tpl.x;
    const relY = pt.y - tpl.y;
    const along = Math.abs(relX * cos + relY * sin);
    const perp = Math.abs(-relX * sin + relY * cos);
    const halfL = tpl.distance / 2;
    const halfW = (tpl.width ?? tpl.distance) / 2;
    return along <= halfL + 1e-6 && perp <= halfW + 1e-6;
  }
  return false;
}

export interface AffectedCellRect {
  x: number;
  y: number;
  w: number;
  h: number;
}

/**
 * Computes square-grid cells whose centers fall inside the AoE template.
 * Bounded to a safe max cell count so huge scenes never stall rendering.
 */
export function computeAffectedTemplateCells(
  tpl: Pick<SceneTemplate, "kind" | "x" | "y" | "angle" | "distance" | "width" | "coneAngle">,
  cellSize: number,
  worldWidth: number,
  worldHeight: number,
  offsetX = 0,
  offsetY = 0,
): AffectedCellRect[] {
  if (!(cellSize > 0) || !(tpl.distance > 0)) return [];
  const reach = tpl.distance + (tpl.width ?? 0);
  const normOffX = ((offsetX % cellSize) + cellSize) % cellSize;
  const normOffY = ((offsetY % cellSize) + cellSize) % cellSize;

  const minCol = Math.max(-1, Math.floor((tpl.x - reach - normOffX) / cellSize));
  const maxCol = Math.min(
    Math.ceil(worldWidth / cellSize) + 1,
    Math.ceil((tpl.x + reach - normOffX) / cellSize),
  );
  const minRow = Math.max(-1, Math.floor((tpl.y - reach - normOffY) / cellSize));
  const maxRow = Math.min(
    Math.ceil(worldHeight / cellSize) + 1,
    Math.ceil((tpl.y + reach - normOffY) / cellSize),
  );

  if ((maxCol - minCol) * (maxRow - minRow) > 2500) return [];

  const cells: AffectedCellRect[] = [];
  for (let col = minCol; col <= maxCol; col++) {
    const x = normOffX + col * cellSize;
    if (x + cellSize <= 0 || x >= worldWidth) continue;
    for (let row = minRow; row <= maxRow; row++) {
      const y = normOffY + row * cellSize;
      if (y + cellSize <= 0 || y >= worldHeight) continue;
      const cx = x + cellSize / 2;
      const cy = y + cellSize / 2;
      if (pointInTemplate({ x: cx, y: cy }, tpl)) {
        cells.push({ x, y, w: cellSize, h: cellSize });
      }
    }
  }
  return cells;
}

export function hitTestDrawing(d: SceneDrawing, pt: Point2D, tolerancePx = 10): boolean {
  const tol = Math.max(tolerancePx, ("strokeWidth" in d ? d.strokeWidth : 4) / 2 + 6);
  if (d.kind === "freehand") {
    if (d.points.length === 1) {
      return Math.hypot(pt.x - d.points[0]!.x, pt.y - d.points[0]!.y) <= tol;
    }
    for (let i = 1; i < d.points.length; i++) {
      const a = d.points[i - 1]!;
      const b = d.points[i]!;
      if (pointToSegmentDistance(pt.x, pt.y, a.x, a.y, b.x, b.y) <= tol) return true;
    }
    return false;
  }
  if (d.kind === "line") {
    return pointToSegmentDistance(pt.x, pt.y, d.x1, d.y1, d.x2, d.y2) <= tol;
  }
  if (d.kind === "rect") {
    const inside = pt.x >= d.x && pt.x <= d.x + d.w && pt.y >= d.y && pt.y <= d.y + d.h;
    if (d.fill && inside) return true;
    const nearLeft = pointToSegmentDistance(pt.x, pt.y, d.x, d.y, d.x, d.y + d.h) <= tol;
    const nearRight =
      pointToSegmentDistance(pt.x, pt.y, d.x + d.w, d.y, d.x + d.w, d.y + d.h) <= tol;
    const nearTop = pointToSegmentDistance(pt.x, pt.y, d.x, d.y, d.x + d.w, d.y) <= tol;
    const nearBottom =
      pointToSegmentDistance(pt.x, pt.y, d.x, d.y + d.h, d.x + d.w, d.y + d.h) <= tol;
    return nearLeft || nearRight || nearTop || nearBottom;
  }
  if (d.kind === "circle") {
    const dist = Math.hypot(pt.x - d.x, pt.y - d.y);
    if (d.fill && dist <= d.radius + tol) return true;
    return Math.abs(dist - d.radius) <= tol;
  }
  if (d.kind === "text") {
    const approxW = Math.max(24, d.text.length * d.fontSize * 0.6);
    const approxH = Math.max(18, d.fontSize * 1.35);
    return (
      pt.x >= d.x - tol &&
      pt.x <= d.x + approxW + tol &&
      pt.y >= d.y - tol &&
      pt.y <= d.y + approxH + tol
    );
  }
  return false;
}

export function hitTestTemplate(t: SceneTemplate, pt: Point2D, tolerancePx = 8): boolean {
  if (Math.hypot(pt.x - t.x, pt.y - t.y) <= Math.max(12, tolerancePx)) return true;
  return pointInTemplate(pt, t);
}

export function hitTestWall(w: WallSegment, pt: Point2D, tolerancePx = 10): boolean {
  return pointToSegmentDistance(pt.x, pt.y, w.x1, w.y1, w.x2, w.y2) <= tolerancePx;
}

export function hitTestLight(l: SceneLight, pt: Point2D, radiusPx = 16): boolean {
  return Math.hypot(pt.x - l.x, pt.y - l.y) <= radiusPx;
}

export function hitTestNote(n: SceneNote, pt: Point2D, radiusPx = 18): boolean {
  return Math.hypot(pt.x - n.x, pt.y - n.y) <= radiusPx;
}

export const DICE_FACES = [4, 6, 8, 10, 12, 20, 100] as const;
export type DieFace = (typeof DICE_FACES)[number];

export function buildDiceFormula(
  counts: Partial<Record<number, number>>,
  modifier = 0,
): string {
  const terms: string[] = [];
  for (const face of DICE_FACES) {
    const n = counts[face] ?? 0;
    if (n > 0) {
      terms.push(`${n}d${face}`);
    }
  }
  if (terms.length === 0) return "";
  const base = terms.join(" + ");
  if (modifier > 0) return `${base} + ${modifier}`;
  if (modifier < 0) return `${base} - ${Math.abs(modifier)}`;
  return base;
}
