export type GridType = "square" | "hex" | "hex-pointy" | "gridless";
export type DiagonalRule = "5-5-5" | "5-10-5" | "euclidean";

export interface GridDistanceInput {
  x1: number;
  y1: number;
  x2: number;
  y2: number;
  cellSize: number;
  cellLength: number;
  gridType?: GridType;
  diagonalRule?: DiagonalRule;
}

export interface GridDistanceResult {
  cells: number;
  distance: number;
}

/**
 * Computes distance in cells and real units between two world-space points
 * using the scene's grid type and diagonal rule.
 */
export function measureGridDistance(input: GridDistanceInput): GridDistanceResult {
  const cell = input.cellSize > 0 && Number.isFinite(input.cellSize) ? input.cellSize : 50;
  const len = input.cellLength > 0 && Number.isFinite(input.cellLength) ? input.cellLength : 5;
  const gridType: GridType = input.gridType ?? "square";
  const rule: DiagonalRule = input.diagonalRule ?? "5-5-5";

  const dx = Math.abs(input.x2 - input.x1);
  const dy = Math.abs(input.y2 - input.y1);

  if (dx === 0 && dy === 0) {
    return { cells: 0, distance: 0 };
  }

  let cells: number;

  if (gridType === "gridless" || rule === "euclidean") {
    cells = Math.hypot(dx, dy) / cell;
  } else if (gridType === "hex" || gridType === "hex-pointy") {
    // Convert pixel delta to approximate axial/cube distance on regular hexes.
    const radius = cell / Math.sqrt(3);
    const sx = gridType === "hex" ? input.x2 - input.x1 : input.y2 - input.y1;
    const sy = gridType === "hex" ? input.y2 - input.y1 : input.x2 - input.x1;
    const q = ((2 / 3) * sx) / radius;
    const r = ((-1 / 3) * sx + (Math.sqrt(3) / 3) * sy) / radius;
    const rq = Math.round(q);
    const rr = Math.round(r);
    const rs = Math.round(-q - r);
    const qDiff = Math.abs(rq - q);
    const rDiff = Math.abs(rr - r);
    const sDiff = Math.abs(rs - (-q - r));
    let aq = rq;
    let ar = rr;
    let as = rs;
    if (qDiff > rDiff && qDiff > sDiff) {
      aq = -ar - as;
    } else if (rDiff > sDiff) {
      ar = -aq - as;
    } else {
      as = -aq - ar;
    }
    cells = Math.max(Math.abs(aq), Math.abs(ar), Math.abs(as));
  } else {
    const cx = Math.round(dx / cell);
    const cy = Math.round(dy / cell);
    const diag = Math.min(cx, cy);
    const straight = Math.abs(cx - cy);
    if (rule === "5-10-5") {
      cells = straight + diag + Math.floor(diag / 2);
    } else {
      cells = straight + diag;
    }
  }

  const roundedCells = Math.round(cells * 100) / 100;
  const distance = Math.round(cells * len * 100) / 100;
  return { cells: roundedCells, distance };
}
