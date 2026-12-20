import type { TileRecord } from "@rollforge/protocol";

export type TileHandle = "nw" | "ne" | "sw" | "se";
export type TileOrderAction = "front" | "back" | "forward" | "backward";

export interface TilePlacement {
  x: number;
  y: number;
  w: number;
  h: number;
}

/**
 * Computes the initial world rectangle for a dropped tile image, centered on
 * `(worldX, worldY)` while keeping aspect ratio within a reasonable size range.
 */
export function computeTilePlacement(
  naturalWidth: number,
  naturalHeight: number,
  worldX: number,
  worldY: number,
  cellSize: number,
): TilePlacement {
  const safeCell = Math.max(16, cellSize || 50);
  const nw = Math.max(1, naturalWidth);
  const nh = Math.max(1, naturalHeight);
  const maxDim = safeCell * 8;
  const minDim = safeCell;

  let w = nw;
  let h = nh;
  const largest = Math.max(w, h);
  if (largest > maxDim) {
    const ratio = maxDim / largest;
    w *= ratio;
    h *= ratio;
  } else if (largest < minDim) {
    const ratio = minDim / largest;
    w *= ratio;
    h *= ratio;
  }

  w = Math.max(16, Math.round(w));
  h = Math.max(16, Math.round(h));

  return {
    x: Math.round(worldX - w / 2),
    y: Math.round(worldY - h / 2),
    w,
    h,
  };
}

/**
 * Resizes a tile rectangle from one of its four corner handles.
 * When `keepAspect` is true, the original aspect ratio is preserved.
 */
export function resizeTileRect(
  tile: Pick<TileRecord, "x" | "y" | "w" | "h">,
  handle: TileHandle,
  dx: number,
  dy: number,
  minSize = 24,
  keepAspect = false,
): { x: number; y: number; w: number; h: number } {
  const aspect = tile.h > 0 ? tile.w / tile.h : 1;

  // Anchor is the opposite corner
  const anchorX = handle === "nw" || handle === "sw" ? tile.x + tile.w : tile.x;
  const anchorY = handle === "nw" || handle === "ne" ? tile.y + tile.h : tile.y;

  let rawW = handle === "nw" || handle === "sw" ? tile.w - dx : tile.w + dx;
  let rawH = handle === "nw" || handle === "ne" ? tile.h - dy : tile.h + dy;

  let w = Math.max(minSize, rawW);
  let h = Math.max(minSize, rawH);

  if (keepAspect && aspect > 0) {
    if (Math.abs(dx) >= Math.abs(dy)) {
      h = Math.max(minSize, w / aspect);
      w = h * aspect;
    } else {
      w = Math.max(minSize, h * aspect);
      h = w / aspect;
    }
  }

  const x = handle === "nw" || handle === "sw" ? anchorX - w : anchorX;
  const y = handle === "nw" || handle === "ne" ? anchorY - h : anchorY;

  return {
    x: Math.round(x),
    y: Math.round(y),
    w: Math.round(w),
    h: Math.round(h),
  };
}

/**
 * Reorders `tileId` among `tiles` and returns a new array with normalized
 * sequential `zIndex` values (0..n-1).
 */
export function reorderTiles(
  tiles: readonly TileRecord[],
  tileId: string,
  action: TileOrderAction,
): TileRecord[] {
  const sorted = tiles
    .slice()
    .sort((a, b) => (a.zIndex ?? 0) - (b.zIndex ?? 0));
  const idx = sorted.findIndex((t) => t.id === tileId);
  if (idx === -1) return sorted;

  const [item] = sorted.splice(idx, 1);
  if (!item) return sorted;

  let targetIdx = idx;
  if (action === "front") targetIdx = sorted.length;
  else if (action === "back") targetIdx = 0;
  else if (action === "forward") targetIdx = Math.min(sorted.length, idx + 1);
  else if (action === "backward") targetIdx = Math.max(0, idx - 1);

  sorted.splice(targetIdx, 0, item);
  return sorted.map((t, i) => ({ ...t, zIndex: i }));
}

export function replaceTile(tiles: readonly TileRecord[], updated: TileRecord): TileRecord[] {
  return tiles.map((t) => (t.id === updated.id ? updated : t));
}

export function findTileAt(tiles: readonly TileRecord[], x: number, y: number): TileRecord | null {
  const sorted = tiles
    .slice()
    .sort((a, b) => (b.zIndex ?? 0) - (a.zIndex ?? 0));
  for (const t of sorted) {
    if (x >= t.x && x <= t.x + t.w && y >= t.y && y <= t.y + t.h) {
      return t;
    }
  }
  return null;
}

export function nextTileZIndex(tiles: readonly TileRecord[]): number {
  let max = -1;
  for (const t of tiles) {
    const z = t.zIndex ?? 0;
    if (z > max) max = z;
  }
  return max + 1;
}
