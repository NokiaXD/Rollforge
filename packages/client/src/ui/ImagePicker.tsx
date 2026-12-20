//  Image upload, shared by every client extension (`api.ui.imagePicker`).
//
//  A picked File is edited locally in a custom pointer-events + canvas studio
//  cropper (drag to pan, wheel/pinch to zoom anchored to the cursor, rotate,
//  flip, fit/fill, square/circle mask with frame color and live preview) and
//  then handed back as an uploaded URL (or data URL fallback).
//
//  The modal is the host's own window shell, not a `fixed inset-0` overlay: the
//  picker is also rendered inside a sidebar panel, where an overlay is clipped.

import { useCallback, useEffect, useRef, useState } from "preact/hooks";
import {
  LuCamera,
  LuCircle,
  LuFlipHorizontal2,
  LuMaximize2,
  LuMinimize2,
  LuMinus,
  LuPlus,
  LuRotateCcw,
  LuRotateCw,
  LuSquare,
  LuX,
} from "react-icons/lu";
import type {
  ClientExtensionAPI,
  ClientImagePickerProps,
  ClientImageShape,
} from "@rollforge/extension-api";

import { openModal } from "../extensions/clientModals";
import { uploadDataUrl } from "../net/uploads";
import {
  clampOffset,
  clampZoom,
  computeContainScale,
  computeCoverScale,
  renderCroppedCanvas,
  rotateClockwise,
  zoomAtPoint,
  type CropTransform,
  type RotationDeg,
} from "./imageCropMath";

// Cut size in px, and the size of the crop aperture the user frames in.
export const IMAGE_SIZE = 256;
export const CROP_FRAME = 260;

const STAGE_HEIGHT = 312;
const MAX_ZOOM_MULT = 4;
const MIN_ZOOM_FLOOR = 0.25;
const ZOOM_STEP = 1.15;

const COLOR_PRESETS = [
  "#101319",
  "#000000",
  "#232833",
  "#e7e9ee",
  "#4f8cff",
  "#ef4444",
  "#10b981",
  "#f59e0b",
] as const;

/**
 * Cuts an already square image into the shape a token uses: a square, or a
 * circle clipped over a frame colour. PNG, not JPEG — a circle needs the
 * corners transparent.
 */
export function shapeImage(
  source: HTMLImageElement | HTMLCanvasElement,
  shape: ClientImageShape,
  color: string,
): string | null {
  const canvas = document.createElement("canvas");
  canvas.width = IMAGE_SIZE;
  canvas.height = IMAGE_SIZE;
  const ctx = canvas.getContext("2d");
  if (!ctx) return null;
  ctx.fillStyle = color;
  ctx.fillRect(0, 0, IMAGE_SIZE, IMAGE_SIZE);
  ctx.drawImage(source, 0, 0, IMAGE_SIZE, IMAGE_SIZE);
  if (shape === "circle") {
    ctx.globalCompositeOperation = "destination-in";
    ctx.beginPath();
    ctx.arc(IMAGE_SIZE / 2, IMAGE_SIZE / 2, IMAGE_SIZE / 2, 0, Math.PI * 2);
    ctx.fill();
  }
  return canvas.toDataURL("image/png");
}

function loadImage(url: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.crossOrigin = "anonymous";
    img.onload = () => resolve(img);
    img.onerror = () => reject(new Error("image"));
    img.src = url;
  });
}

interface CropDialogProps {
  // Injected by the host's ExtensionModal window.
  close: () => void;
  src: string;
  label: string;
  // Starting shape and colour. They are LOCAL state, not props from the picker:
  // `openModal` stores its props once, so a prop would never change again and
  // the frame would only react on accept.
  shape: ClientImageShape;
  color: string;
  onConfirm: (result: {
    cut: string | null;
    rawSquare: string | null;
    shape: ClientImageShape;
    color: string;
  }) => void;
}

interface LoadedImageInfo {
  element: HTMLImageElement;
  naturalWidth: number;
  naturalHeight: number;
}

const DEFAULT_TRANSFORM: CropTransform = {
  x: 0,
  y: 0,
  zoom: 1,
  rotation: 0,
  flipX: false,
};

function CropDialog({
  close,
  src,
  label,
  shape: initialShape,
  color: initialColor,
  onConfirm,
}: CropDialogProps) {
  const stageRef = useRef<HTMLDivElement>(null);
  const previewLgRef = useRef<HTMLCanvasElement>(null);
  const previewSmRef = useRef<HTMLCanvasElement>(null);
  const pointersRef = useRef<Map<number, { x: number; y: number }>>(new Map());
  const lastPinchDistRef = useRef<number | null>(null);
  const interactionTimerRef = useRef<number | null>(null);

  const [imgInfo, setImgInfo] = useState<LoadedImageInfo | null>(null);
  const [loadError, setLoadError] = useState("");
  const [shape, setShape] = useState<ClientImageShape>(initialShape);
  const [color, setColor] = useState(initialColor);
  const [transform, setTransform] = useState<CropTransform>(DEFAULT_TRANSFORM);
  const [isInteracting, setIsInteracting] = useState(false);

  // Load image once and initialize zoom to "cover" (fill the aperture cleanly).
  useEffect(() => {
    let alive = true;
    setImgInfo(null);
    setLoadError("");
    void loadImage(src).then(
      (img) => {
        if (!alive) return;
        const naturalWidth = img.naturalWidth || img.width || 1;
        const naturalHeight = img.naturalHeight || img.height || 1;
        const cover = computeCoverScale(naturalWidth, naturalHeight, CROP_FRAME, 0);
        setImgInfo({ element: img, naturalWidth, naturalHeight });
        setTransform({
          x: 0,
          y: 0,
          zoom: cover,
          rotation: 0,
          flipX: false,
        });
      },
      () => {
        if (!alive) return;
        setLoadError("No se pudo cargar la imagen.");
      },
    );
    return () => {
      alive = false;
    };
  }, [src]);

  // Revoke object URL on unmount (Esc, close button, Cancel or Confirm).
  useEffect(
    () => () => {
      if (interactionTimerRef.current !== null) {
        window.clearTimeout(interactionTimerRef.current);
      }
      if (src.startsWith("blob:")) URL.revokeObjectURL(src);
    },
    [src],
  );

  const coverScale = imgInfo
    ? computeCoverScale(
        imgInfo.naturalWidth,
        imgInfo.naturalHeight,
        CROP_FRAME,
        transform.rotation,
      )
    : 1;
  const containScale = imgInfo
    ? computeContainScale(
        imgInfo.naturalWidth,
        imgInfo.naturalHeight,
        CROP_FRAME,
        transform.rotation,
      )
    : 1;
  const minZoom = Math.min(containScale * 0.9, coverScale * MIN_ZOOM_FLOOR);
  const maxZoom = Math.max(coverScale * MAX_ZOOM_MULT, containScale * MAX_ZOOM_MULT);
  const zoomPercent = coverScale > 0 ? Math.round((transform.zoom / coverScale) * 100) : 100;

  const pulseGrid = useCallback(() => {
    setIsInteracting(true);
    if (interactionTimerRef.current !== null) {
      window.clearTimeout(interactionTimerRef.current);
    }
    interactionTimerRef.current = window.setTimeout(() => {
      if (pointersRef.current.size === 0) setIsInteracting(false);
    }, 350);
  }, []);

  const applyZoom = useCallback(
    (nextZoomRaw: number, pivotX = 0, pivotY = 0) => {
      if (!imgInfo) return;
      setTransform((prev) => {
        const nextZoom = clampZoom(nextZoomRaw, minZoom, maxZoom);
        const anchored = zoomAtPoint(
          { x: prev.x, y: prev.y },
          prev.zoom,
          nextZoom,
          pivotX,
          pivotY,
        );
        const clamped = clampOffset(
          anchored.x,
          anchored.y,
          imgInfo.naturalWidth,
          imgInfo.naturalHeight,
          CROP_FRAME,
          nextZoom,
          prev.rotation,
        );
        return { ...prev, x: clamped.x, y: clamped.y, zoom: nextZoom };
      });
    },
    [imgInfo, minZoom, maxZoom],
  );

  const fitContain = useCallback(() => {
    if (!imgInfo) return;
    setTransform((prev) => ({
      ...prev,
      x: 0,
      y: 0,
      zoom: computeContainScale(
        imgInfo.naturalWidth,
        imgInfo.naturalHeight,
        CROP_FRAME,
        prev.rotation,
      ),
    }));
  }, [imgInfo]);

  const fitCover = useCallback(() => {
    if (!imgInfo) return;
    setTransform((prev) => ({
      ...prev,
      x: 0,
      y: 0,
      zoom: computeCoverScale(
        imgInfo.naturalWidth,
        imgInfo.naturalHeight,
        CROP_FRAME,
        prev.rotation,
      ),
    }));
  }, [imgInfo]);

  const handleRotate = useCallback(() => {
    if (!imgInfo) return;
    setTransform((prev) => {
      const nextRot: RotationDeg = rotateClockwise(prev.rotation);
      const nextCover = computeCoverScale(
        imgInfo.naturalWidth,
        imgInfo.naturalHeight,
        CROP_FRAME,
        nextRot,
      );
      const nextContain = computeContainScale(
        imgInfo.naturalWidth,
        imgInfo.naturalHeight,
        CROP_FRAME,
        nextRot,
      );
      const nextMin = Math.min(nextContain * 0.9, nextCover * MIN_ZOOM_FLOOR);
      const nextMax = Math.max(nextCover * MAX_ZOOM_MULT, nextContain * MAX_ZOOM_MULT);
      const nextZoom = clampZoom(prev.zoom, nextMin, nextMax);
      const clamped = clampOffset(
        prev.x,
        prev.y,
        imgInfo.naturalWidth,
        imgInfo.naturalHeight,
        CROP_FRAME,
        nextZoom,
        nextRot,
      );
      return { ...prev, rotation: nextRot, zoom: nextZoom, x: clamped.x, y: clamped.y };
    });
  }, [imgInfo]);

  const handleFlipX = useCallback(() => {
    setTransform((prev) => ({ ...prev, flipX: !prev.flipX }));
  }, []);

  const handleReset = useCallback(() => {
    if (!imgInfo) return;
    const cover = computeCoverScale(imgInfo.naturalWidth, imgInfo.naturalHeight, CROP_FRAME, 0);
    setTransform({ x: 0, y: 0, zoom: cover, rotation: 0, flipX: false });
  }, [imgInfo]);

  const handleConfirm = useCallback(() => {
    if (!imgInfo) return;
    const rawCanvas = renderCroppedCanvas(
      imgInfo.element,
      imgInfo.naturalWidth,
      imgInfo.naturalHeight,
      CROP_FRAME,
      IMAGE_SIZE,
      transform,
      "square",
      color,
    );
    const shapedCanvas = renderCroppedCanvas(
      imgInfo.element,
      imgInfo.naturalWidth,
      imgInfo.naturalHeight,
      CROP_FRAME,
      IMAGE_SIZE,
      transform,
      shape,
      color,
    );
    if (!rawCanvas || !shapedCanvas) return;
    onConfirm({
      cut: shapedCanvas.toDataURL("image/png"),
      rawSquare: rawCanvas.toDataURL("image/png"),
      shape,
      color,
    });
    close();
  }, [imgInfo, transform, shape, color, onConfirm, close]);

  // Keep live miniature previews synced to the exact canvas output.
  useEffect(() => {
    if (!imgInfo) return;
    const targets: Array<{ canvas: HTMLCanvasElement | null; size: number }> = [
      { canvas: previewLgRef.current, size: 44 },
      { canvas: previewSmRef.current, size: 24 },
    ];
    for (const { canvas, size } of targets) {
      if (!canvas) continue;
      const rendered = renderCroppedCanvas(
        imgInfo.element,
        imgInfo.naturalWidth,
        imgInfo.naturalHeight,
        CROP_FRAME,
        size * 2,
        transform,
        shape,
        color,
      );
      const ctx = canvas.getContext("2d");
      if (!ctx || !rendered) continue;
      ctx.clearRect(0, 0, canvas.width, canvas.height);
      ctx.drawImage(rendered, 0, 0, canvas.width, canvas.height);
    }
  }, [imgInfo, transform, shape, color]);

  // Pointer drag + pinch-to-zoom.
  const handlePointerDown = (e: PointerEvent) => {
    if (!imgInfo || e.button !== 0) return;
    stageRef.current?.setPointerCapture(e.pointerId);
    pointersRef.current.set(e.pointerId, { x: e.clientX, y: e.clientY });
    if (pointersRef.current.size === 2) {
      const pts = Array.from(pointersRef.current.values());
      const [a, b] = pts;
      if (a && b) {
        lastPinchDistRef.current = Math.hypot(b.x - a.x, b.y - a.y);
      }
    }
    setIsInteracting(true);
  };

  const handlePointerMove = (e: PointerEvent) => {
    if (!imgInfo) return;
    const prevPt = pointersRef.current.get(e.pointerId);
    if (!prevPt) return;

    const dx = e.clientX - prevPt.x;
    const dy = e.clientY - prevPt.y;
    pointersRef.current.set(e.pointerId, { x: e.clientX, y: e.clientY });

    if (pointersRef.current.size >= 2) {
      const pts = Array.from(pointersRef.current.values());
      const [a, b] = pts;
      if (!a || !b) return;
      const dist = Math.hypot(b.x - a.x, b.y - a.y);
      const lastDist = lastPinchDistRef.current;
      lastPinchDistRef.current = dist;
      if (lastDist && lastDist > 0 && stageRef.current) {
        const rect = stageRef.current.getBoundingClientRect();
        const midX = (a.x + b.x) / 2 - (rect.left + rect.width / 2);
        const midY = (a.y + b.y) / 2 - (rect.top + rect.height / 2);
        const factor = dist / lastDist;
        applyZoom(transform.zoom * factor, midX, midY);
      }
      return;
    }

    setTransform((prev) => {
      const clamped = clampOffset(
        prev.x + dx,
        prev.y + dy,
        imgInfo.naturalWidth,
        imgInfo.naturalHeight,
        CROP_FRAME,
        prev.zoom,
        prev.rotation,
      );
      return { ...prev, x: clamped.x, y: clamped.y };
    });
  };

  const handlePointerEnd = (e: PointerEvent) => {
    pointersRef.current.delete(e.pointerId);
    if (pointersRef.current.size < 2) {
      lastPinchDistRef.current = null;
    }
    if (pointersRef.current.size === 0) {
      setIsInteracting(false);
    }
  };

  const handleWheel = (e: WheelEvent) => {
    if (!imgInfo || !stageRef.current) return;
    e.preventDefault();
    const rect = stageRef.current.getBoundingClientRect();
    const pivotX = e.clientX - (rect.left + rect.width / 2);
    const pivotY = e.clientY - (rect.top + rect.height / 2);
    // Exponential zoom feels consistent on both trackpads and notched wheels.
    const factor = Math.exp(-e.deltaY * 0.0018);
    applyZoom(transform.zoom * factor, pivotX, pivotY);
    pulseGrid();
  };

  const handleDoubleClick = () => {
    if (!imgInfo) return;
    const isNearCover = Math.abs(transform.zoom - coverScale) < 0.01;
    if (isNearCover && Math.abs(containScale - coverScale) > 0.01) {
      fitContain();
    } else {
      fitCover();
    }
    pulseGrid();
  };

  const handleKeyDown = (e: KeyboardEvent) => {
    if (!imgInfo) return;
    const target = e.target as HTMLElement | null;
    const tag = target?.tagName;
    if (tag === "INPUT" && (target as HTMLInputElement).type === "range") {
      // Allow native arrow handling on the zoom slider.
      if (e.key === "Enter") {
        e.preventDefault();
        handleConfirm();
      }
      return;
    }
    if (tag === "INPUT" || tag === "TEXTAREA" || tag === "SELECT") return;

    const step = e.shiftKey ? 10 : 2;
    if (e.key === "ArrowLeft" || e.key === "ArrowRight" || e.key === "ArrowUp" || e.key === "ArrowDown") {
      e.preventDefault();
      const dx = e.key === "ArrowLeft" ? -step : e.key === "ArrowRight" ? step : 0;
      const dy = e.key === "ArrowUp" ? -step : e.key === "ArrowDown" ? step : 0;
      setTransform((prev) => {
        const clamped = clampOffset(
          prev.x + dx,
          prev.y + dy,
          imgInfo.naturalWidth,
          imgInfo.naturalHeight,
          CROP_FRAME,
          prev.zoom,
          prev.rotation,
        );
        return { ...prev, x: clamped.x, y: clamped.y };
      });
      pulseGrid();
    } else if (e.key === "+" || e.key === "=") {
      e.preventDefault();
      applyZoom(transform.zoom * ZOOM_STEP);
      pulseGrid();
    } else if (e.key === "-" || e.key === "_") {
      e.preventDefault();
      applyZoom(transform.zoom / ZOOM_STEP);
      pulseGrid();
    } else if (e.key === "r" || e.key === "R") {
      e.preventDefault();
      handleRotate();
    } else if (e.key === "Enter" && tag !== "BUTTON") {
      e.preventDefault();
      handleConfirm();
    }
  };

  const iconBtn =
    "inline-flex items-center justify-center gap-1 rounded-md border border-white/10 bg-white/[0.04] px-2 py-1 text-[11px] text-white/80 hover:border-white/25 hover:bg-white/[0.09] hover:text-white active:scale-[0.98] transition disabled:opacity-40 disabled:pointer-events-none cursor-pointer";

  return (
    <div
      class="flex flex-col gap-3 outline-none select-none"
      tabIndex={0}
      onKeyDown={handleKeyDown}
    >
      {/* Interactive crop stage */}
      <div
        ref={stageRef}
        class="image-checkerboard relative w-full overflow-hidden rounded-lg border border-white/10 bg-[#0b0d12] touch-none"
        style={{
          height: STAGE_HEIGHT,
          cursor: !imgInfo ? "default" : isInteracting && pointersRef.current.size > 0 ? "grabbing" : "grab",
        }}
        onPointerDown={handlePointerDown}
        onPointerMove={handlePointerMove}
        onPointerUp={handlePointerEnd}
        onPointerCancel={handlePointerEnd}
        onWheel={handleWheel}
        onDblClick={handleDoubleClick}
      >
        {/* Solid frame color preview layer inside the aperture */}
        <div
          class="pointer-events-none absolute left-1/2 top-1/2 -translate-x-1/2 -translate-y-1/2"
          style={{
            width: CROP_FRAME,
            height: CROP_FRAME,
            background: color,
            borderRadius: shape === "circle" ? "50%" : "6px",
          }}
        />

        {/* Transformed source image */}
        {imgInfo && (
          <img
            src={src}
            alt={label}
            draggable={false}
            class="pointer-events-none absolute left-1/2 top-1/2 max-w-none origin-center"
            style={{
              width: imgInfo.naturalWidth,
              height: imgInfo.naturalHeight,
              transform: `translate(-50%, -50%) translate(${transform.x}px, ${transform.y}px) rotate(${transform.rotation}deg) scale(${transform.flipX ? -transform.zoom : transform.zoom}, ${transform.zoom})`,
              willChange: "transform",
            }}
          />
        )}

        {/* Loading / error feedback */}
        {!imgInfo && !loadError && (
          <div class="absolute inset-0 flex items-center justify-center bg-[#0b0d12]/80 text-xs text-muted">
            Cargando imagen...
          </div>
        )}
        {loadError && (
          <div class="absolute inset-0 flex items-center justify-center bg-[#0b0d12]/90 text-xs text-red-300">
            {loadError}
          </div>
        )}

        {/* Dimmed vignette mask outside the crop aperture */}
        <div
          class="pointer-events-none absolute left-1/2 top-1/2 -translate-x-1/2 -translate-y-1/2 border border-white/75"
          style={{
            width: CROP_FRAME,
            height: CROP_FRAME,
            borderRadius: shape === "circle" ? "50%" : "6px",
            boxShadow: "0 0 0 9999px rgba(8, 10, 14, 0.72), inset 0 0 0 1px rgba(0, 0, 0, 0.35)",
          }}
        >
          {/* Rule-of-thirds grid shown while framing */}
          <div
            class={`absolute inset-0 overflow-hidden transition-opacity duration-150 ${
              isInteracting ? "opacity-100" : "opacity-0"
            }`}
            style={{ borderRadius: shape === "circle" ? "50%" : "5px" }}
          >
            <div class="absolute inset-y-0 left-1/3 w-px bg-white/25" />
            <div class="absolute inset-y-0 left-2/3 w-px bg-white/25" />
            <div class="absolute inset-x-0 top-1/3 h-px bg-white/25" />
            <div class="absolute inset-x-0 top-2/3 h-px bg-white/25" />
          </div>
        </div>

        {/* Tiny floating scale badge */}
        {imgInfo && (
          <div class="pointer-events-none absolute bottom-2 right-2 rounded bg-black/65 px-1.5 py-0.5 font-mono text-[10px] text-white/80 backdrop-blur-sm">
            {zoomPercent}%
          </div>
        )}
      </div>

      {/* Zoom slider + transform quick actions */}
      <div class="flex flex-col gap-2 rounded-lg border border-white/10 bg-white/[0.025] p-2.5">
        <div class="flex items-center gap-2">
          <button
            type="button"
            class={`${iconBtn} h-6 w-6 !px-0`}
            title="Alejar (−)"
            disabled={!imgInfo || transform.zoom <= minZoom + 0.001}
            onClick={() => {
              applyZoom(transform.zoom / ZOOM_STEP);
              pulseGrid();
            }}
          >
            <LuMinus className="h-3 w-3" aria-hidden="true" />
          </button>

          <input
            type="range"
            min={minZoom}
            max={maxZoom}
            step={Math.max((maxZoom - minZoom) / 250, 0.001)}
            value={transform.zoom}
            disabled={!imgInfo}
            aria-label="Zoom"
            class="h-1.5 flex-1 cursor-pointer appearance-none rounded-full bg-white/15 accent-[var(--color-accent)] disabled:opacity-40"
            onInput={(e) => {
              applyZoom(Number(e.currentTarget.value));
              pulseGrid();
            }}
          />

          <button
            type="button"
            class={`${iconBtn} h-6 w-6 !px-0`}
            title="Acercar (+)"
            disabled={!imgInfo || transform.zoom >= maxZoom - 0.001}
            onClick={() => {
              applyZoom(transform.zoom * ZOOM_STEP);
              pulseGrid();
            }}
          >
            <LuPlus className="h-3 w-3" aria-hidden="true" />
          </button>

          <span class="w-10 text-right font-mono text-[10px] text-muted">{zoomPercent}%</span>
        </div>

        <div class="flex flex-wrap items-center gap-1.5">
          <button
            type="button"
            class={iconBtn}
            disabled={!imgInfo}
            title="Encajar imagen completa"
            onClick={fitContain}
          >
            <LuMinimize2 className="h-3 w-3" aria-hidden="true" />
            Encajar
          </button>
          <button
            type="button"
            class={iconBtn}
            disabled={!imgInfo}
            title="Llenar el marco"
            onClick={fitCover}
          >
            <LuMaximize2 className="h-3 w-3" aria-hidden="true" />
            Llenar
          </button>
          <button
            type="button"
            class={iconBtn}
            disabled={!imgInfo}
            title="Rotar 90° (R)"
            onClick={handleRotate}
          >
            <LuRotateCw className="h-3 w-3" aria-hidden="true" />
            Rotar
          </button>
          <button
            type="button"
            class={`${iconBtn} ${transform.flipX ? "!border-accent/60 !bg-accent/15 !text-white" : ""}`}
            disabled={!imgInfo}
            title="Voltear horizontalmente"
            onClick={handleFlipX}
          >
            <LuFlipHorizontal2 className="h-3 w-3" aria-hidden="true" />
            Espejo
          </button>
          <button
            type="button"
            class={`${iconBtn} ml-auto`}
            disabled={!imgInfo}
            title="Restablecer encuadre"
            onClick={handleReset}
          >
            <LuRotateCcw className="h-3 w-3" aria-hidden="true" />
            Restablecer
          </button>
        </div>
      </div>

      {/* Shape, frame color & live preview */}
      <div class="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-white/10 bg-white/[0.025] p-2.5">
        <div class="flex flex-col gap-2">
          {/* Segmented shape control */}
          <div class="inline-flex w-fit rounded-md border border-white/10 bg-black/30 p-0.5">
            <button
              type="button"
              class={`inline-flex items-center gap-1.5 rounded px-2.5 py-1 text-[11px] font-medium transition cursor-pointer ${
                shape === "square"
                  ? "bg-accent text-[#0a0c0e] shadow-sm"
                  : "text-muted hover:text-white"
              }`}
              onClick={() => setShape("square")}
            >
              <LuSquare className="h-3 w-3" aria-hidden="true" />
              Cuadrada
            </button>
            <button
              type="button"
              class={`inline-flex items-center gap-1.5 rounded px-2.5 py-1 text-[11px] font-medium transition cursor-pointer ${
                shape === "circle"
                  ? "bg-accent text-[#0a0c0e] shadow-sm"
                  : "text-muted hover:text-white"
              }`}
              onClick={() => setShape("circle")}
            >
              <LuCircle className="h-3 w-3" aria-hidden="true" />
              Circular
            </button>
          </div>

          {/* Frame color presets + custom picker */}
          <div class="flex items-center gap-1.5">
            <span class="mr-0.5 text-[10px] text-muted">Fondo</span>
            {COLOR_PRESETS.map((preset) => {
              const active = color.toLowerCase() === preset.toLowerCase();
              return (
                <button
                  key={preset}
                  type="button"
                  title={preset}
                  aria-label={`Color de fondo ${preset}`}
                  class={`h-4 w-4 rounded-full border transition cursor-pointer ${
                    active
                      ? "scale-110 border-white ring-1 ring-accent"
                      : "border-white/25 hover:scale-110"
                  }`}
                  style={{ background: preset }}
                  onClick={() => setColor(preset)}
                />
              );
            })}
            <label
              title="Color personalizado"
              class="relative ml-0.5 flex h-5 w-5 cursor-pointer items-center justify-center overflow-hidden rounded-full border border-white/25 hover:border-white/60 transition"
              style={{ background: color }}
            >
              <input
                type="color"
                value={color}
                aria-label="Color de fondo personalizado"
                class="h-8 w-8 cursor-pointer opacity-0"
                onInput={(e) => setColor(e.currentTarget.value)}
              />
            </label>
          </div>
        </div>

        {/* Live miniature token preview */}
        <div class="flex items-center gap-2.5 border-l border-white/10 pl-3">
          <div class="flex flex-col items-center gap-1">
            <canvas
              ref={previewLgRef}
              width={88}
              height={88}
              class="image-checkerboard h-11 w-11 border border-white/20"
              style={{ borderRadius: shape === "circle" ? "50%" : "6px" }}
            />
            <span class="text-[9px] text-muted/80">Ficha</span>
          </div>
          <div class="flex flex-col items-center gap-1">
            <canvas
              ref={previewSmRef}
              width={48}
              height={48}
              class="image-checkerboard h-6 w-6 border border-white/20"
              style={{ borderRadius: shape === "circle" ? "50%" : "4px" }}
            />
            <span class="text-[9px] text-muted/80">Token</span>
          </div>
        </div>
      </div>

      {/* Footer actions */}
      <div class="flex items-center justify-between gap-2 pt-0.5">
        <span class="text-[10px] text-muted/75">
          Arrastra · rueda/pellizco para zoom · doble clic alterna encajar/llenar
        </span>
        <div class="flex shrink-0 items-center gap-2">
          <button
            type="button"
            class="rounded-md border border-white/10 bg-white/[0.04] px-3 py-1.5 text-xs text-muted hover:bg-white/[0.09] hover:text-white transition cursor-pointer"
            onClick={close}
          >
            Cancelar
          </button>
          <button
            type="button"
            disabled={!imgInfo}
            class="rounded-md bg-accent px-3.5 py-1.5 text-xs font-semibold text-[#0a0c0e] hover:brightness-110 active:scale-[0.98] transition disabled:opacity-40 cursor-pointer"
            onClick={handleConfirm}
          >
            Usar imagen
          </button>
        </div>
      </div>
    </div>
  );
}

// One cropper at a time per picker; a counter keeps two open windows (two
// portraits in the same document) from replacing each other.
let cropModalId = 0;

export function ImagePicker({
  api,
  value,
  onChange,
  shape = "square",
  color: initialColor = "#101319",
  label = "Imagen",
  compact = false,
}: ClientImagePickerProps & { api: ClientExtensionAPI }) {
  const [curShape, setCurShape] = useState<ClientImageShape>(shape);
  const [color, setColor] = useState(initialColor);
  // Keep the unmasked cropped square so re-opening doesn't double-clip corners.
  const [square, setSquare] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [isDragging, setIsDragging] = useState(false);
  const fileInputRef = useRef<HTMLInputElement>(null);

  /**
   * Opens the cropper over `src`, which is either a fresh file's object URL or
   * the already cropped square (re-adjusting).
   */
  const open = (src: string) => {
    const id = `image-crop-${++cropModalId}`;
    openModal({
      id,
      api,
      modal: {
        id,
        title: "Ajustar imagen",
        initialWidth: 520,
        component: CropDialog,
        props: {
          src,
          label,
          shape: curShape,
          color,
          onConfirm: ({
            cut,
            rawSquare,
            shape: nextShape,
            color: nextColor,
          }: {
            cut: string | null;
            rawSquare: string | null;
            shape: ClientImageShape;
            color: string;
          }) => {
            if (!cut) return;
            setCurShape(nextShape);
            setColor(nextColor);
            setSquare(rawSquare ?? cut);
            setError("");
            void uploadDataUrl(cut, "portrait.png")
              .then((res) => onChange(res.url))
              .catch(() => onChange(cut));
          },
        },
      },
    });
  };

  const pick = async (file: File | undefined) => {
    if (!file) return;
    setBusy(true);
    setError("");
    const src = URL.createObjectURL(file);
    try {
      await loadImage(src);
    } catch {
      URL.revokeObjectURL(src);
      setError("No se pudo leer la imagen.");
      setBusy(false);
      return;
    }
    setBusy(false);
    open(src);
  };

  const clear = (e?: Event) => {
    if (e) e.stopPropagation();
    setSquare(null);
    setError("");
    onChange(null);
  };

  const triggerPick = () => {
    fileInputRef.current?.click();
  };

  const handleDragOver = (e: DragEvent) => {
    e.preventDefault();
    setIsDragging(true);
  };

  const handleDragLeave = (e: DragEvent) => {
    e.preventDefault();
    setIsDragging(false);
  };

  const handleDrop = (e: DragEvent) => {
    e.preventDefault();
    setIsDragging(false);
    const file = e.dataTransfer?.files?.[0];
    if (file) void pick(file);
  };

  const hiddenInput = (
    <input
      ref={fileInputRef}
      type="file"
      accept="image/*"
      class="hidden"
      disabled={busy}
      onChange={(e) => {
        void pick(e.currentTarget.files?.[0]);
        // picking the same file twice must still fire change
        e.currentTarget.value = "";
      }}
    />
  );

  if (compact) {
    return (
      <div
        class="relative group h-full w-full flex items-center justify-center overflow-hidden select-none"
        onDragOver={handleDragOver}
        onDragLeave={handleDragLeave}
        onDrop={handleDrop}
      >
        {hiddenInput}
        {value ? (
          <>
            <img src={value} alt={label} class="h-full w-full object-cover block" />
            <div class="absolute inset-0 bg-black/75 opacity-0 group-hover:opacity-100 transition-opacity flex flex-col items-center justify-center gap-1 p-1">
              <button
                type="button"
                class="w-full rounded bg-white/20 hover:bg-white/30 text-[10px] text-white py-0.5 font-mono font-medium transition-colors cursor-pointer"
                onClick={() => open(square ?? value)}
                title="Reajustar encuadre"
              >
                Ajustar
              </button>
              <button
                type="button"
                class="w-full rounded bg-white/20 hover:bg-white/30 text-[10px] text-white py-0.5 font-mono font-medium transition-colors cursor-pointer"
                onClick={triggerPick}
                title="Cambiar imagen"
              >
                Cambiar
              </button>
              <button
                type="button"
                class="w-full inline-flex items-center justify-center gap-1 rounded bg-red-500/30 hover:bg-red-500/50 text-[10px] text-red-200 py-0.5 font-mono font-medium transition-colors cursor-pointer"
                onClick={clear}
                title="Quitar imagen"
              >
                <LuX className="h-2.5 w-2.5" aria-hidden="true" /> Quitar
              </button>
            </div>
          </>
        ) : (
          <button
            type="button"
            disabled={busy}
            onClick={triggerPick}
            title={`Subir ${label.toLowerCase()}`}
            class={`h-full w-full flex flex-col items-center justify-center gap-1 border border-dashed transition-colors cursor-pointer ${
              isDragging
                ? "border-accent bg-accent/15 text-white"
                : "border-white/20 bg-black/30 text-white/60 hover:border-accent hover:text-white hover:bg-black/40"
            }`}
          >
            <LuCamera className="h-3.5 w-3.5" aria-hidden="true" />
            <span class="text-[9px] font-mono tracking-wider uppercase font-semibold">
              {busy ? "..." : "Subir"}
            </span>
          </button>
        )}
      </div>
    );
  }

  return (
    <div class="flex items-start gap-3">
      {hiddenInput}
      <div
        class="relative group h-24 w-24 shrink-0 rounded border border-white/10 bg-black/30 overflow-hidden flex items-center justify-center select-none"
        onDragOver={handleDragOver}
        onDragLeave={handleDragLeave}
        onDrop={handleDrop}
      >
        {value ? (
          <>
            <img src={value} alt={label} class="h-full w-full object-cover block" />
            <button
              type="button"
              title="Volver a ajustar"
              onClick={() => open(square ?? value)}
              class="absolute inset-0 bg-black/60 opacity-0 group-hover:opacity-100 transition-opacity flex items-center justify-center text-[10px] text-white font-mono cursor-pointer"
            >
              Ajustar
            </button>
          </>
        ) : (
          <button
            type="button"
            disabled={busy}
            onClick={triggerPick}
            class={`h-full w-full flex flex-col items-center justify-center gap-1 text-[10px] transition-colors border border-dashed cursor-pointer ${
              isDragging
                ? "border-accent bg-accent/15 text-white"
                : "border-white/15 text-muted hover:border-accent hover:text-white"
            }`}
          >
            <LuCamera className="h-5 w-5" aria-hidden="true" />
            <span>{busy ? "Cargando..." : "Subir foto"}</span>
          </button>
        )}
      </div>

      <div class="min-w-0 flex-1 space-y-2 py-0.5">
        <div class="flex flex-wrap items-center gap-2">
          <button
            type="button"
            class="rounded border border-white/15 bg-white/10 px-2.5 py-1 text-[11px] font-medium text-white hover:bg-white/20 transition-colors cursor-pointer"
            onClick={triggerPick}
            disabled={busy}
          >
            {value ? "Cambiar imagen" : "Elegir archivo"}
          </button>
          {value && (
            <>
              <button
                type="button"
                class="rounded border border-white/10 bg-black/30 px-2.5 py-1 text-[11px] text-muted hover:text-white transition-colors cursor-pointer"
                onClick={() => open(square ?? value)}
              >
                Ajustar encuadre
              </button>
              <button
                type="button"
                class="rounded border border-red-500/20 bg-red-500/10 px-2 py-1 text-[11px] text-red-300 hover:bg-red-500/20 transition-colors cursor-pointer"
                onClick={clear}
              >
                Quitar
              </button>
            </>
          )}
        </div>
        <p class="text-[10px] text-muted/70">
          {value
            ? "Haz clic en la imagen o en Ajustar para encuadrar y cambiar forma."
            : "Haz clic o arrastra un archivo PNG, JPG o WebP."}
        </p>
        {error && <p class="text-[10px] text-red-300">{error}</p>}
      </div>
    </div>
  );
}
