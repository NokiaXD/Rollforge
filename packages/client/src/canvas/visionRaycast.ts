import type { WallSegment } from "@rollforge/protocol";

export interface Point2D {
  x: number;
  y: number;
}

function raySegmentIntersect(
  ox: number,
  oy: number,
  dx: number,
  dy: number,
  x1: number,
  y1: number,
  x2: number,
  y2: number,
): number | null {
  const sx = x2 - x1;
  const sy = y2 - y1;
  const denom = dx * sy - dy * sx;
  if (Math.abs(denom) < 1e-9) return null;

  const qpx = x1 - ox;
  const qpy = y1 - oy;
  const t = (qpx * sy - qpy * sx) / denom;
  const u = (qpx * dy - qpy * dx) / denom;

  if (t >= 0 && u >= -1e-6 && u <= 1 + 1e-6) {
    return t;
  }
  return null;
}

export function computeVisibilityPolygon(
  origin: Point2D,
  range: number,
  walls: readonly WallSegment[],
  perimeterSteps = 36,
): Point2D[] {
  if (range <= 0) return [];

  const blocking = walls.filter((w) => w.blocksSight && w.door !== "open");
  const angles: number[] = [];

  for (let i = 0; i < perimeterSteps; i++) {
    angles.push((i / perimeterSteps) * Math.PI * 2 - Math.PI);
  }

  const maxDistSq = (range * 1.5) ** 2;
  for (const w of blocking) {
    const d1 = (w.x1 - origin.x) ** 2 + (w.y1 - origin.y) ** 2;
    const d2 = (w.x2 - origin.x) ** 2 + (w.y2 - origin.y) ** 2;
    if (d1 <= maxDistSq) {
      const a1 = Math.atan2(w.y1 - origin.y, w.x1 - origin.x);
      angles.push(a1 - 0.0001, a1, a1 + 0.0001);
    }
    if (d2 <= maxDistSq) {
      const a2 = Math.atan2(w.y2 - origin.y, w.x2 - origin.x);
      angles.push(a2 - 0.0001, a2, a2 + 0.0001);
    }
  }

  const hits: Array<{ angle: number; x: number; y: number }> = [];
  for (const angle of angles) {
    const dx = Math.cos(angle);
    const dy = Math.sin(angle);
    let minT = range;

    for (const w of blocking) {
      const t = raySegmentIntersect(origin.x, origin.y, dx, dy, w.x1, w.y1, w.x2, w.y2);
      if (t !== null && t < minT) {
        minT = t;
      }
    }

    hits.push({
      angle,
      x: origin.x + dx * minT,
      y: origin.y + dy * minT,
    });
  }

  hits.sort((a, b) => a.angle - b.angle);
  return hits.map((h) => ({ x: h.x, y: h.y }));
}
