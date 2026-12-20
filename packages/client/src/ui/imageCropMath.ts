import type { ClientImageShape } from "@rollforge/extension-api";

export type RotationDeg = 0 | 90 | 180 | 270;

export interface CropTransform {
  /** Pan offset in stage pixels from the center of the crop frame. */
  x: number;
  y: number;
  /** Scale multiplier applied on top of natural image dimensions. */
  zoom: number;
  rotation: RotationDeg;
  flipX: boolean;
}

export interface Size {
  width: number;
  height: number;
}

/**
 * Returns the axis-aligned bounding dimensions of an image after rotation.
 */
export function effectiveDimensions(
  naturalWidth: number,
  naturalHeight: number,
  rotation: RotationDeg,
): Size {
  if (rotation === 90 || rotation === 270) {
    return { width: naturalHeight, height: naturalWidth };
  }
  return { width: naturalWidth, height: naturalHeight };
}

/**
 * Scale factor where the rotated image completely covers a square `frameSize`.
 */
export function computeCoverScale(
  naturalWidth: number,
  naturalHeight: number,
  frameSize: number,
  rotation: RotationDeg = 0,
): number {
  const { width, height } = effectiveDimensions(naturalWidth, naturalHeight, rotation);
  if (width <= 0 || height <= 0 || frameSize <= 0) return 1;
  return Math.max(frameSize / width, frameSize / height);
}

/**
 * Scale factor where the entire rotated image fits inside a square `frameSize`.
 */
export function computeContainScale(
  naturalWidth: number,
  naturalHeight: number,
  frameSize: number,
  rotation: RotationDeg = 0,
): number {
  const { width, height } = effectiveDimensions(naturalWidth, naturalHeight, rotation);
  if (width <= 0 || height <= 0 || frameSize <= 0) return 1;
  return Math.min(frameSize / width, frameSize / height);
}

/**
 * Clamps zoom within [minZoom, maxZoom].
 */
export function clampZoom(zoom: number, minZoom: number, maxZoom: number): number {
  if (!Number.isFinite(zoom)) return minZoom;
  return Math.min(maxZoom, Math.max(minZoom, zoom));
}

/**
 * Clamps pan offsets so the image never drifts awkwardly off the crop frame:
 * - If the scaled axis is larger than `frameSize`, the image edges cannot pull
 *   inside the frame (no unintended blank gaps).
 * - If the scaled axis is smaller than `frameSize` (zoomed out to "fit"), the
 *   image can move up to the frame edges so the user can align it freely within
 *   the frame color.
 */
export function clampOffset(
  x: number,
  y: number,
  naturalWidth: number,
  naturalHeight: number,
  frameSize: number,
  scale: number,
  rotation: RotationDeg = 0,
): { x: number; y: number } {
  const { width, height } = effectiveDimensions(naturalWidth, naturalHeight, rotation);
  const drawW = width * scale;
  const drawH = height * scale;

  const maxX = Math.abs(drawW - frameSize) / 2;
  const maxY = Math.abs(drawH - frameSize) / 2;

  return {
    x: Number.isFinite(x) ? Math.min(maxX, Math.max(-maxX, x)) || 0 : 0,
    y: Number.isFinite(y) ? Math.min(maxY, Math.max(-maxY, y)) || 0 : 0,
  };
}

/**
 * Adjusts pan offset while zooming so the image point under `(pivotX, pivotY)`
 * (relative to the center of the crop frame) stays anchored under the cursor.
 */
export function zoomAtPoint(
  prevOffset: { x: number; y: number },
  prevScale: number,
  nextScale: number,
  pivotX: number,
  pivotY: number,
): { x: number; y: number } {
  if (prevScale <= 0 || nextScale <= 0 || prevScale === nextScale) {
    return prevOffset;
  }
  const ratio = nextScale / prevScale;
  return {
    x: pivotX - (pivotX - prevOffset.x) * ratio,
    y: pivotY - (pivotY - prevOffset.y) * ratio,
  };
}

/**
 * Rotates clockwise by 90 degrees.
 */
export function rotateClockwise(rotation: RotationDeg): RotationDeg {
  return (((rotation + 90) % 360) as RotationDeg);
}

/**
 * Draws the transformed image into a square canvas of `outputSize × outputSize`.
 * When `shape` is `"circle"`, the corners are masked out to transparency.
 */
export function renderCroppedCanvas(
  source: HTMLImageElement | HTMLCanvasElement,
  naturalWidth: number,
  naturalHeight: number,
  frameSize: number,
  outputSize: number,
  transform: CropTransform,
  shape: ClientImageShape,
  backgroundColor: string,
): HTMLCanvasElement | null {
  const canvas = document.createElement("canvas");
  canvas.width = outputSize;
  canvas.height = outputSize;
  const ctx = canvas.getContext("2d");
  if (!ctx) return null;

  ctx.imageSmoothingEnabled = true;
  ctx.imageSmoothingQuality = "high";

  // Fill background color (visible for transparent PNGs or zoomed-out framing).
  ctx.fillStyle = backgroundColor;
  ctx.fillRect(0, 0, outputSize, outputSize);

  const ratio = outputSize / frameSize;
  ctx.save();
  ctx.translate(outputSize / 2 + transform.x * ratio, outputSize / 2 + transform.y * ratio);
  if (transform.rotation !== 0) {
    ctx.rotate((transform.rotation * Math.PI) / 180);
  }
  if (transform.flipX) {
    ctx.scale(-1, 1);
  }
  const drawW = naturalWidth * transform.zoom * ratio;
  const drawH = naturalHeight * transform.zoom * ratio;
  ctx.drawImage(source, -drawW / 2, -drawH / 2, drawW, drawH);
  ctx.restore();

  if (shape === "circle") {
    ctx.globalCompositeOperation = "destination-in";
    ctx.beginPath();
    ctx.arc(outputSize / 2, outputSize / 2, outputSize / 2, 0, Math.PI * 2);
    ctx.fill();
  }

  return canvas;
}
