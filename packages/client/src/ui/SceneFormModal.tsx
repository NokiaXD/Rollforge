import { useCallback, useEffect, useMemo, useRef, useState } from "preact/hooks";
import { effect } from "@preact/signals";
import { FaMap } from "react-icons/fa6";
import {
  LuGrid3X3,
  LuImage,
  LuMaximize2,
  LuPalette,
  LuRuler,
  LuSettings2,
  LuUpload,
  LuX,
} from "react-icons/lu";
import {
  sceneAlignmentInteractive,
  sceneAlignmentOffsetOverride,
  sceneAlignmentPreview,
  sceneFormModal,
} from "../state/ui";
import { registerKeybinding } from "../extensions/clientKeybindings";
import { currentUser } from "../state/auth";
import { scenes } from "../state/scenes";
import { viewedScene } from "../state/scene";
import { folders as foldersSignal } from "../state/folders";
import { createSceneRequest, updateSceneRequest } from "../net/socket";
import { listAssets, uploadImage, type AssetInfo } from "../net/uploads";
import type { BackgroundFit, DiagonalRule, Folder, GridType, Scene, SceneSystem } from "@rollforge/protocol";
import {
  BG_COLOR_PRESETS,
  GRID_COLOR_PRESETS,
  SCALE_PRESETS,
  isHexColor,
  isImageUrl,
  isValidSceneId,
  slugifySceneId,
  tilesForImageSize,
} from "./sceneFormUtils";
import { computeHexGridSegments, computePointyHexGridSegments } from "../canvas/grid";

type SceneTab = "general" | "background" | "grid" | "scale";
type BgMode = "image" | "color";
type AssetTarget = "background" | "thumbnail" | null;

export function SceneFormModal() {
  const ctx = sceneFormModal.value;
  const close = useCallback(() => {
    sceneFormModal.value = null;
  }, []);

  if (!ctx) return null;
  if (ctx.mode === "edit") {
    const scene = scenes.value.get(ctx.sceneId);
    if (!scene) return null;
    return <SceneForm close={close} mode="edit" scene={scene} />;
  }
  return <SceneForm close={close} mode="create" initialFolderId={ctx.folderId ?? null} />;
}

function SceneForm({
  close,
  mode,
  scene,
  initialFolderId,
}: {
  close: () => void;
  mode: "create" | "edit";
  scene?: Scene;
  initialFolderId?: string | null;
}) {
  const isGM = currentUser.value?.role === "GM";
  const allFolders = useMemo(
    () =>
      [...foldersSignal.value.values()]
        .filter((f) => !f.system?.scope || f.system.scope === "Scene")
        .sort((a, b) => a.name.localeCompare(b.name)),
    [foldersSignal.value],
  );
  const existingIds = useMemo(
    () => new Set(scenes.value.keys()),
    [scenes.value],
  );

  const initialBg = scene?.system.background ?? "";
  const initialBgMode: BgMode =
    initialBg && isHexColor(initialBg) ? "color" : "image";

  const [tab, setTab] = useState<SceneTab>("general");
  const [name, setName] = useState(scene?.name ?? "");
  const [sceneId, setSceneId] = useState(scene?.id ?? "");
  const [customId, setCustomId] = useState(false);

  const [width, setWidth] = useState(
    String(Math.round((scene?.system.width ?? 2000) / (scene?.system.grid.size ?? 50))),
  );
  const [height, setHeight] = useState(
    String(Math.round((scene?.system.height ?? 2000) / (scene?.system.grid.size ?? 50))),
  );
  const [gridSize, setGridSize] = useState(String(scene?.system.grid.size ?? 50));
  const [gridColor, setGridColor] = useState(
    scene
      ? "#" + scene.system.grid.color.toString(16).padStart(6, "0")
      : "#2c313a",
  );
  const [gridType, setGridType] = useState<GridType>(
    scene?.system.grid.type ?? "square",
  );
  const [diagonalRule, setDiagonalRule] = useState<DiagonalRule>(
    scene?.system.diagonalRule ?? "5-5-5",
  );

  const [bgMode, setBgMode] = useState<BgMode>(initialBgMode);
  const [bgImage, setBgImage] = useState(
    initialBgMode === "image" && initialBg ? initialBg : "",
  );
  const [bgColor, setBgColor] = useState(
    initialBgMode === "color" && isHexColor(initialBg) ? initialBg : "#0f1115",
  );
  const [bgFillColor, setBgFillColor] = useState(
    scene?.system.backgroundColor && isHexColor(scene.system.backgroundColor)
      ? scene.system.backgroundColor
      : "#0f1115",
  );
  const [bgFit, setBgFit] = useState<BackgroundFit>(
    scene?.system.backgroundFit ?? "native",
  );
  const [bgScale, setBgScale] = useState(
    String(scene?.system.backgroundScale ?? 1),
  );
  const [bgOffsetX, setBgOffsetX] = useState(
    String(scene?.system.backgroundOffsetX ?? 0),
  );
  const [bgOffsetY, setBgOffsetY] = useState(
    String(scene?.system.backgroundOffsetY ?? 0),
  );
  const [bgNaturalSize, setBgNaturalSize] = useState<{ w: number; h: number } | null>(
    null,
  );

  const [gridOffsetX, setGridOffsetX] = useState(
    String(scene?.system.grid.offsetX ?? 0),
  );
  const [gridOffsetY, setGridOffsetY] = useState(
    String(scene?.system.grid.offsetY ?? 0),
  );
  const [gridAlpha, setGridAlpha] = useState(
    String(Math.round((scene?.system.grid.alpha ?? 0.6) * 100)),
  );
  const isEditingViewedScene =
    mode === "edit" && Boolean(scene && viewedScene.value?.id === scene.id);
  const [livePreview, setLivePreview] = useState(isEditingViewedScene);

  const [cellLength, setCellLength] = useState(String(scene?.system.cellLength ?? 5));
  const [units, setUnits] = useState<"ft" | "m">(scene?.system.units ?? "ft");
  const [folderId, setFolderId] = useState<string | null>(
    scene ? (scene.system.folder ?? null) : (initialFolderId ?? null),
  );
  const [img, setImg] = useState<string | null>(scene?.img ?? null);

  const [feedback, setFeedback] = useState<{ kind: "ok" | "err"; text: string } | null>(
    null,
  );
  const [uploadingTarget, setUploadingTarget] = useState<AssetTarget>(null);
  const [galleryTarget, setGalleryTarget] = useState<AssetTarget>(null);

  // Close gallery first on Escape, otherwise close modal.
  useEffect(() => {
    const handleKey = (e: KeyboardEvent) => {
      if (e.key !== "Escape") return;
      if (galleryTarget) {
        setGalleryTarget(null);
      } else {
        close();
      }
    };
    window.addEventListener("keydown", handleKey);
    return () => window.removeEventListener("keydown", handleKey);
  }, [close, galleryTarget]);

  // Publish live alignment preview to the Pixi canvas behind the modal when editing
  // the currently viewed scene. Always cleared on unmount.
  useEffect(() => {
    if (mode !== "edit" || !scene || !livePreview || viewedScene.value?.id !== scene.id) {
      sceneAlignmentPreview.value = null;
      return;
    }
    const w = Number(width);
    const h = Number(height);
    const gs = Number(gridSize);
    const safeGs = Number.isFinite(gs) && gs > 0 ? gs : (scene.system.grid.size ?? 50);
    const safeW = Number.isFinite(w) && w > 0 ? w * safeGs : scene.system.width;
    const safeH = Number.isFinite(h) && h > 0 ? h * safeGs : scene.system.height;
    const safeGridColor = isHexColor(gridColor)
      ? parseInt(gridColor.slice(1), 16)
      : scene.system.grid.color;
    const scaleNum = Number(bgScale);
    const alphaNum = Number(gridAlpha);

    sceneAlignmentPreview.value = {
      sceneId: scene.id,
      width: safeW,
      height: safeH,
      background:
        bgMode === "color"
          ? (isHexColor(bgColor) ? bgColor : "#0f1115")
          : (bgImage.trim() || null),
      backgroundOffsetX: Number(bgOffsetX) || 0,
      backgroundOffsetY: Number(bgOffsetY) || 0,
      backgroundScale: Number.isFinite(scaleNum) && scaleNum > 0 ? scaleNum : 1,
      backgroundFit: bgFit,
      backgroundColor: bgMode === "image" && isHexColor(bgFillColor) ? bgFillColor : null,
      gridType,
      gridSize: safeGs,
      gridColor: safeGridColor,
      gridOffsetX: Number(gridOffsetX) || 0,
      gridOffsetY: Number(gridOffsetY) || 0,
      gridAlpha: Number.isFinite(alphaNum) ? Math.min(1, Math.max(0, alphaNum / 100)) : 0.6,
    };
  }, [
    mode,
    scene,
    livePreview,
    width,
    height,
    gridType,
    gridSize,
    gridColor,
    gridOffsetX,
    gridOffsetY,
    gridAlpha,
    bgMode,
    bgImage,
    bgColor,
    bgFillColor,
    bgFit,
    bgScale,
    bgOffsetX,
    bgOffsetY,
  ]);

  const alignOnMap = sceneAlignmentInteractive.value;

  // Apply click-on-map grid alignment updates coming from App.tsx
  useEffect(() => {
    return effect(() => {
      const next = sceneAlignmentOffsetOverride.value;
      if (!next) return;
      setGridOffsetX(String(next.x));
      setGridOffsetY(String(next.y));
      sceneAlignmentOffsetOverride.value = null;
    });
  }, []);

  // Arrow-key nudge (1px, or 10px with Shift) while "Alinear en mapa" is active
  useEffect(() => {
    if (!alignOnMap) return;
    const nudge = (dx: number, dy: number) => {
      setGridOffsetX((v) => String((Number(v) || 0) + dx));
      setGridOffsetY((v) => String((Number(v) || 0) + dy));
    };
    const dirs: Array<{ key: string; dx: number; dy: number }> = [
      { key: "ArrowLeft", dx: -1, dy: 0 },
      { key: "ArrowRight", dx: 1, dy: 0 },
      { key: "ArrowUp", dx: 0, dy: -1 },
      { key: "ArrowDown", dx: 0, dy: 1 },
    ];
    const offs: Array<() => void> = [];
    for (const d of dirs) {
      offs.push(
        registerKeybinding({
          key: d.key,
          handler: (e) => {
            e.preventDefault();
            nudge(d.dx, d.dy);
          },
        }),
      );
      offs.push(
        registerKeybinding({
          key: d.key,
          shift: true,
          handler: (e) => {
            e.preventDefault();
            nudge(d.dx * 10, d.dy * 10);
          },
        }),
      );
    }
    return () => {
      for (const off of offs) off();
    };
  }, [alignOnMap]);

  useEffect(() => () => {
    sceneAlignmentInteractive.value = false;
    sceneAlignmentOffsetOverride.value = null;
    sceneAlignmentPreview.value = null;
  }, []);

  // Auto-generate valid scene ID from name when creating (unless customized).
  const effectiveSceneId = useMemo(() => {
    if (mode === "edit") return scene?.id ?? "";
    if (customId) return sceneId.trim();
    return name.trim() ? slugifySceneId(name, existingIds) : "";
  }, [mode, scene?.id, customId, sceneId, name, existingIds]);

  // Probe natural dimensions of the selected background image so the user can
  // fit the scene size to the map in one click.
  useEffect(() => {
    const url = bgImage.trim();
    if (bgMode !== "image" || !isImageUrl(url)) {
      setBgNaturalSize(null);
      return;
    }
    let alive = true;
    const probe = new Image();
    probe.onload = () => {
      if (!alive) return;
      const w = probe.naturalWidth || probe.width;
      const h = probe.naturalHeight || probe.height;
      setBgNaturalSize(w > 0 && h > 0 ? { w, h } : null);
    };
    probe.onerror = () => {
      if (!alive) return;
      setBgNaturalSize(null);
    };
    probe.src = url;
    return () => {
      alive = false;
    };
  }, [bgMode, bgImage]);

  const handleUploadFile = async (
    file: File | undefined,
    target: Exclude<AssetTarget, null>,
  ) => {
    if (!file) return;
    setUploadingTarget(target);
    setFeedback(null);
    try {
      const { url } = await uploadImage(file);
      if (target === "background") {
        setBgMode("image");
        setBgImage(url);
      } else {
        setImg(url);
      }
      setFeedback({
        kind: "ok",
        text: `Imagen subida: ${file.name}. Guarda para aplicar.`,
      });
    } catch (err) {
      setFeedback({
        kind: "err",
        text: `Error al subir la imagen: ${(err as Error).message}`,
      });
    } finally {
      setUploadingTarget(null);
    }
  };

  const handleFitToImage = () => {
    if (!bgNaturalSize) return;
    const gs = Number(gridSize);
    if (!Number.isFinite(gs) || gs <= 0) {
      setFeedback({
        kind: "err",
        text: "Define un tamaño de casilla válido antes de ajustar.",
      });
      return;
    }
    const fitted = tilesForImageSize(bgNaturalSize.w, bgNaturalSize.h, gs);
    setWidth(String(fitted.width));
    setHeight(String(fitted.height));
    setFeedback({
      kind: "ok",
      text: `Escena ajustada a ${fitted.width} × ${fitted.height} casillas (${fitted.width * gs} × ${fitted.height * gs} px).`,
    });
  };

  const submit = (e: Event) => {
    e.preventDefault();
    const w = Number(width);
    const h = Number(height);
    const gs = Number(gridSize);
    const cl = Number(cellLength);
    const normalizedGridColor = isHexColor(gridColor) ? gridColor : "#2c313a";
    const gc = parseInt(normalizedGridColor.slice(1), 16);

    if (
      !Number.isFinite(w) ||
      w <= 0 ||
      !Number.isFinite(h) ||
      h <= 0 ||
      !Number.isFinite(gs) ||
      gs <= 0 ||
      !Number.isFinite(gc) ||
      !Number.isFinite(cl) ||
      cl <= 0
    ) {
      setFeedback({
        kind: "err",
        text: "Revisa los valores numéricos: deben ser mayores que cero.",
      });
      setTab(!Number.isFinite(cl) || cl <= 0 ? "scale" : "grid");
      return;
    }

    const finalBackground =
      bgMode === "color"
        ? (isHexColor(bgColor) ? bgColor : "#0f1115")
        : (bgImage.trim() || null);
    const parsedBgScale = Number(bgScale);
    const finalBgScale = Number.isFinite(parsedBgScale) && parsedBgScale > 0 ? parsedBgScale : 1;
    const finalBgOffsetX = Number(bgOffsetX) || 0;
    const finalBgOffsetY = Number(bgOffsetY) || 0;
    const finalBgFillColor = bgMode === "image" && isHexColor(bgFillColor) ? bgFillColor : null;
    const finalGridOffsetX = Number(gridOffsetX) || 0;
    const finalGridOffsetY = Number(gridOffsetY) || 0;
    const parsedGridAlpha = Number(gridAlpha);
    const finalGridAlpha = Number.isFinite(parsedGridAlpha)
      ? Math.min(1, Math.max(0, parsedGridAlpha / 100))
      : 0.6;

    if (mode === "create") {
      const id = effectiveSceneId;
      if (!id) {
        setFeedback({
          kind: "err",
          text: "Escribe un nombre para la escena.",
        });
        setTab("general");
        return;
      }
      if (!isValidSceneId(id)) {
        setFeedback({
          kind: "err",
          text: "El ID solo puede contener letras, números, guiones y guiones bajos.",
        });
        setTab("general");
        return;
      }
      if (scenes.value.has(id)) {
        setFeedback({
          kind: "err",
          text: `Ya existe una escena con el ID "${id}".`,
        });
        setTab("general");
        return;
      }
      const system: SceneSystem = {
        width: w * gs,
        height: h * gs,
        background: finalBackground,
        backgroundOffsetX: finalBgOffsetX,
        backgroundOffsetY: finalBgOffsetY,
        backgroundScale: finalBgScale,
        backgroundFit: bgFit,
        backgroundColor: finalBgFillColor,
        folder: folderId,
        grid: {
          size: gs,
          color: gc,
          type: gridType,
          offsetX: finalGridOffsetX,
          offsetY: finalGridOffsetY,
          alpha: finalGridAlpha,
        },
        diagonalRule,
        cellLength: cl,
        units,
      };
      const finalName = name.trim() || id;
      createSceneRequest(id, finalName, system, img, folderId);
      sceneAlignmentPreview.value = null;
      close();
      return;
    }

    if (!scene) return;
    const system: SceneSystem = {
      width: w * gs,
      height: h * gs,
      background: finalBackground,
      backgroundOffsetX: finalBgOffsetX,
      backgroundOffsetY: finalBgOffsetY,
      backgroundScale: finalBgScale,
      backgroundFit: bgFit,
      backgroundColor: finalBgFillColor,
      folder: folderId,
      grid: {
        size: gs,
        color: gc,
        type: gridType,
        offsetX: finalGridOffsetX,
        offsetY: finalGridOffsetY,
        alpha: finalGridAlpha,
      },
      diagonalRule,
      cellLength: cl,
      units,
      ...(scene.system.order !== undefined ? { order: scene.system.order } : {}),
      ...(scene.system.tiles !== undefined ? { tiles: scene.system.tiles } : {}),
      ...(scene.system.drawings !== undefined ? { drawings: scene.system.drawings } : {}),
      ...(scene.system.templates !== undefined ? { templates: scene.system.templates } : {}),
      ...(scene.system.fog !== undefined ? { fog: scene.system.fog } : {}),
      ...(scene.system.walls !== undefined ? { walls: scene.system.walls } : {}),
      ...(scene.system.lights !== undefined ? { lights: scene.system.lights } : {}),
      ...(scene.system.notes !== undefined ? { notes: scene.system.notes } : {}),
    };
    updateSceneRequest(scene.id, name.trim() || scene.name, system, img, folderId);
    sceneAlignmentPreview.value = null;
    close();
  };

  if (!isGM) return null;

  const numW = Number(width) || 0;
  const numH = Number(height) || 0;
  const numGs = Number(gridSize) || 50;
  const numCl = Number(cellLength) || 0;
  const totalPxW = Math.round(numW * numGs);
  const totalPxH = Math.round(numH * numGs);
  const unitLabel = units === "m" ? "m" : "ft";

  const tabs: ReadonlyArray<{ id: SceneTab; label: string; icon: preact.ComponentChildren }> = [
    { id: "general", label: "General", icon: <LuSettings2 className="h-3.5 w-3.5" aria-hidden="true" /> },
    { id: "background", label: "Fondo", icon: <LuImage className="h-3.5 w-3.5" aria-hidden="true" /> },
    { id: "grid", label: "Cuadrícula", icon: <LuGrid3X3 className="h-3.5 w-3.5" aria-hidden="true" /> },
    { id: "scale", label: "Escala", icon: <LuRuler className="h-3.5 w-3.5" aria-hidden="true" /> },
  ];

  return (
    <div
      class={
        alignOnMap
          ? "pointer-events-none fixed inset-0 z-50 flex items-end justify-end p-4"
          : "fixed inset-0 z-50 flex items-center justify-center bg-black/75 p-4 backdrop-blur-xs"
      }
    >
      <div
        class={
          alignOnMap
            ? "pointer-events-auto flex w-80 flex-col rounded-xl border border-accent/50 bg-[#16191f]/95 text-xs text-[#e7e9ee] shadow-2xl p-4 gap-3"
            : "flex max-h-[88vh] w-full max-w-xl flex-col rounded-xl border border-white/10 bg-[#16191f] text-xs text-[#e7e9ee] shadow-2xl"
        }
      >
        {alignOnMap ? (
          <>
            <div class="flex items-center justify-between">
              <span class="font-semibold text-white">Alinear rejilla en mapa</span>
              <span class="font-mono text-[10px] text-muted">
                X: {gridOffsetX} · Y: {gridOffsetY}
              </span>
            </div>
            <p class="text-[11px] text-muted">
              Haz clic en el mapa para fijar el origen de la rejilla o usa flechas (Shift = 10 px).
            </p>
            <div class="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => {
                  setGridOffsetX("0");
                  setGridOffsetY("0");
                }}
                class="rounded-md border border-white/10 px-2.5 py-1 text-[11px] text-muted hover:bg-white/5 hover:text-white cursor-pointer"
              >
                Reset
              </button>
              <button
                type="button"
                onClick={() => {
                  sceneAlignmentInteractive.value = false;
                }}
                class="rounded-md bg-accent px-3 py-1 text-[11px] font-semibold text-black hover:opacity-90 cursor-pointer"
              >
                Listo
              </button>
            </div>
          </>
        ) : (
        <>
        {/* Header */}
        <header class="flex items-center justify-between rounded-t-xl border-b border-white/10 bg-[#12151a] px-5 py-3.5">
          <div class="flex items-center gap-2.5">
            <div class="flex h-8 w-8 items-center justify-center rounded-lg border border-accent/30 bg-accent/10 text-accent">
              <FaMap className="h-3.5 w-3.5" aria-hidden="true" />
            </div>
            <div>
              <h2 class="text-sm font-semibold tracking-wide text-white">
                {mode === "create" ? "Nueva escena" : "Editar escena"}
              </h2>
              <p class="font-mono text-[10px] text-muted">
                {numW} × {numH} casillas · {totalPxW} × {totalPxH} px
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={close}
            class="rounded-md p-1.5 text-muted hover:bg-white/10 hover:text-white transition cursor-pointer"
            title="Cerrar (Esc)"
          >
            <LuX className="h-4 w-4" aria-hidden="true" />
          </button>
        </header>

        {/* Tab bar */}
        <nav class="flex gap-1 border-b border-white/10 bg-[#14171d] px-4 py-2">
          {tabs.map((t) => {
            const active = tab === t.id;
            return (
              <button
                key={t.id}
                type="button"
                onClick={() => setTab(t.id)}
                class={`inline-flex items-center gap-1.5 rounded-md px-3 py-1.5 text-[11px] font-medium transition cursor-pointer ${
                  active
                    ? "bg-accent/15 text-accent ring-1 ring-accent/40"
                    : "text-muted hover:bg-white/5 hover:text-white"
                }`}
              >
                {t.icon}
                {t.label}
              </button>
            );
          })}
        </nav>

        {/* Form body */}
        <form onSubmit={submit} class="flex-1 overflow-y-auto p-5 space-y-4 custom-scroll">
          {tab === "general" && (
            <div class="space-y-4">
              <FormField
                label="Nombre de la escena"
                value={name}
                onChange={setName}
                placeholder="Ej: Callejón de Watson"
                autoFocus
              />

              <FolderSelect value={folderId} onChange={setFolderId} folders={allFolders} />

              {mode === "create" ? (
                <div class="rounded-lg border border-white/8 bg-white/[0.02] p-3 space-y-2">
                  <div class="flex items-center justify-between gap-2">
                    <span class="text-[11px] text-muted">ID técnico</span>
                    <button
                      type="button"
                      onClick={() => {
                        if (!customId) setSceneId(effectiveSceneId);
                        setCustomId((v) => !v);
                      }}
                      class="text-[10px] text-accent hover:underline cursor-pointer"
                    >
                      {customId ? "Generar automáticamente" : "Personalizar ID"}
                    </button>
                  </div>
                  {customId ? (
                    <input
                      type="text"
                      value={sceneId}
                      onInput={(e) => setSceneId((e.target as HTMLInputElement).value)}
                      placeholder="mi-escena"
                      class="w-full rounded-md border border-white/10 bg-black/40 px-2.5 py-1.5 font-mono text-[11px] text-white outline-none focus:border-accent"
                    />
                  ) : (
                    <p class="font-mono text-[11px] text-white/80">
                      {effectiveSceneId || "se-generara-desde-el-nombre"}
                    </p>
                  )}
                </div>
              ) : (
                <div class="flex items-center justify-between rounded-lg border border-white/8 bg-white/[0.02] px-3 py-2">
                  <span class="text-[11px] text-muted">ID técnico</span>
                  <span class="font-mono text-[11px] text-white/70">{scene?.id}</span>
                </div>
              )}

              <ImageDropZone
                label="Miniatura (opcional)"
                hint="Si la dejas vacía, se usará la imagen de fondo automáticamente."
                value={img}
                uploading={uploadingTarget === "thumbnail"}
                previewClass="h-16 w-16"
                onFile={(file) => void handleUploadFile(file, "thumbnail")}
                onOpenGallery={() => setGalleryTarget("thumbnail")}
                onClear={() => setImg(null)}
              />
            </div>
          )}

          {tab === "background" && (
            <div class="space-y-4">
              {/* Background type toggle */}
              <div class="inline-flex rounded-lg border border-white/10 bg-black/30 p-0.5">
                <button
                  type="button"
                  onClick={() => setBgMode("image")}
                  class={`inline-flex items-center gap-1.5 rounded-md px-3 py-1.5 text-[11px] font-medium transition cursor-pointer ${
                    bgMode === "image"
                      ? "bg-accent text-[#0a0c0e]"
                      : "text-muted hover:text-white"
                  }`}
                >
                  <LuImage className="h-3.5 w-3.5" aria-hidden="true" />
                  Imagen de mapa
                </button>
                <button
                  type="button"
                  onClick={() => setBgMode("color")}
                  class={`inline-flex items-center gap-1.5 rounded-md px-3 py-1.5 text-[11px] font-medium transition cursor-pointer ${
                    bgMode === "color"
                      ? "bg-accent text-[#0a0c0e]"
                      : "text-muted hover:text-white"
                  }`}
                >
                  <LuPalette className="h-3.5 w-3.5" aria-hidden="true" />
                  Color sólido
                </button>
              </div>

              {bgMode === "image" ? (
                <div class="space-y-3">
                  <ImageDropZone
                    label="Imagen de fondo (≤ 10 MB)"
                    hint="Arrastra un mapa PNG, JPG, GIF o WebP, súbelo o elígelo de la galería."
                    value={isImageUrl(bgImage) ? bgImage : null}
                    uploading={uploadingTarget === "background"}
                    previewClass="h-28 w-44"
                    onFile={(file) => void handleUploadFile(file, "background")}
                    onOpenGallery={() => setGalleryTarget("background")}
                    onClear={() => setBgImage("")}
                  />

                  {bgNaturalSize && (
                    <div class="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-accent/25 bg-accent/10 px-3 py-2">
                      <span class="font-mono text-[11px] text-white/90">
                        Resolución detectada: {bgNaturalSize.w} × {bgNaturalSize.h} px
                      </span>
                      <button
                        type="button"
                        onClick={handleFitToImage}
                        class="inline-flex items-center gap-1.5 rounded-md bg-accent px-2.5 py-1 text-[11px] font-semibold text-[#0a0c0e] hover:brightness-110 transition cursor-pointer"
                      >
                        <LuMaximize2 className="h-3 w-3" aria-hidden="true" />
                        Ajustar tamaño de escena a la imagen
                      </button>
                    </div>
                  )}

                  <FormField
                    label="URL o ruta de la imagen"
                    value={bgImage}
                    onChange={setBgImage}
                    placeholder="/uploads/... o https://..."
                  />

                  <div class="rounded-lg border border-white/10 bg-white/[0.025] p-3 space-y-3">
                    <div class="flex items-center justify-between">
                      <span class="text-[11px] font-medium text-white/90">Alineación y ajuste del mapa</span>
                      <button
                        type="button"
                        onClick={() => {
                          setBgFit("native");
                          setBgScale("1");
                          setBgOffsetX("0");
                          setBgOffsetY("0");
                        }}
                        class="text-[10px] text-accent hover:underline cursor-pointer"
                      >
                        Restablecer
                      </button>
                    </div>

                    <div class="grid grid-cols-2 gap-3">
                      <label class="flex flex-col gap-1.5 text-[11px]">
                        <span class="text-muted">Modo de ajuste</span>
                        <select
                          value={bgFit}
                          onChange={(e) => setBgFit((e.target as HTMLSelectElement).value as BackgroundFit)}
                          class="custom-select rounded-md border border-white/10 bg-black/40 px-2.5 py-1.5 text-xs text-white outline-none focus:border-accent"
                        >
                          <option value="native">Nativo (tamaño real)</option>
                          <option value="cover">Cubrir (cover)</option>
                          <option value="contain">Encajar (contain)</option>
                          <option value="stretch">Estirar</option>
                        </select>
                      </label>

                      <div class="flex flex-col gap-1.5 text-[11px]">
                        <div class="flex items-center justify-between">
                          <span class="text-muted">Escala</span>
                          <span class="font-mono text-[10px] text-white/80">
                            {Math.round((Number(bgScale) || 1) * 100)}%
                          </span>
                        </div>
                        <input
                          type="range"
                          min="0.25"
                          max="3"
                          step="0.01"
                          value={Number(bgScale) || 1}
                          onInput={(e) => setBgScale(e.currentTarget.value)}
                          class="mt-1.5 h-1.5 w-full cursor-pointer appearance-none rounded-full bg-white/15 accent-[var(--color-accent)]"
                        />
                      </div>
                    </div>

                    <div class="grid grid-cols-2 gap-3">
                      <FormField
                        label="Desplazamiento X (px)"
                        value={bgOffsetX}
                        onChange={setBgOffsetX}
                        type="number"
                        step="1"
                      />
                      <FormField
                        label="Desplazamiento Y (px)"
                        value={bgOffsetY}
                        onChange={setBgOffsetY}
                        type="number"
                        step="1"
                      />
                    </div>

                    <ColorPickerField
                      label="Color de relleno (fuera del mapa)"
                      value={bgFillColor}
                      onChange={setBgFillColor}
                      presets={BG_COLOR_PRESETS}
                    />
                  </div>
                </div>
              ) : (
                <ColorPickerField
                  label="Color de fondo"
                  value={bgColor}
                  onChange={setBgColor}
                  presets={BG_COLOR_PRESETS}
                />
              )}
            </div>
          )}

          {tab === "grid" && (
            <div class="space-y-4">
              <div class="grid grid-cols-3 gap-3">
                <FormField
                  label="Ancho (casillas)"
                  value={width}
                  onChange={setWidth}
                  type="number"
                  min="1"
                />
                <FormField
                  label="Alto (casillas)"
                  value={height}
                  onChange={setHeight}
                  type="number"
                  min="1"
                />
                <FormField
                  label="Tamaño casilla (px)"
                  value={gridSize}
                  onChange={setGridSize}
                  type="number"
                  min="10"
                />
              </div>

              <label class="flex flex-col gap-1.5 text-[11px]">
                <span class="text-muted">Tipo de cuadrícula</span>
                <select
                  value={gridType}
                  onChange={(e) =>
                    setGridType((e.target as HTMLSelectElement).value as GridType)
                  }
                  class="custom-select rounded-md border border-white/10 bg-black/40 px-2.5 py-1.5 text-xs text-white outline-none focus:border-accent"
                >
                  <option value="square">Cuadrada</option>
                  <option value="hex">Hexagonal (flat-top)</option>
                  <option value="hex-pointy">Hexagonal (pointy-top)</option>
                  <option value="gridless">Sin rejilla (gridless)</option>
                </select>
              </label>

              <label class="flex flex-col gap-1.5 text-[11px]">
                <span class="text-muted">Regla de distancia diagonal</span>
                <select
                  value={diagonalRule}
                  onChange={(e) =>
                    setDiagonalRule((e.target as HTMLSelectElement).value as DiagonalRule)
                  }
                  class="custom-select rounded-md border border-white/10 bg-black/40 px-2.5 py-1.5 text-xs text-white outline-none focus:border-accent"
                >
                  <option value="5-5-5">Equidistante (5-5-5 / Chebyshev)</option>
                  <option value="5-10-5">Alternada (5-10-5)</option>
                  <option value="euclidean">Euclídea exacta</option>
                </select>
              </label>

              <ColorPickerField
                label="Color de cuadrícula"
                value={gridColor}
                onChange={setGridColor}
                presets={GRID_COLOR_PRESETS}
              />

              <div class="grid grid-cols-1 gap-3 sm:grid-cols-3">
                <div class="flex flex-col gap-1.5 text-[11px]">
                  <div class="flex items-center justify-between">
                    <span class="text-muted">Opacidad</span>
                    <span class="font-mono text-[10px] text-white/80">
                      {Math.round(Number(gridAlpha) || 0)}%
                    </span>
                  </div>
                  <input
                    type="range"
                    min="0"
                    max="100"
                    step="1"
                    value={Number(gridAlpha) || 0}
                    onInput={(e) => setGridAlpha(e.currentTarget.value)}
                    class="mt-1.5 h-1.5 w-full cursor-pointer appearance-none rounded-full bg-white/15 accent-[var(--color-accent)]"
                  />
                </div>

                <OffsetNudgeField
                  label="Desfase X (px)"
                  value={gridOffsetX}
                  onChange={setGridOffsetX}
                />
                <OffsetNudgeField
                  label="Desfase Y (px)"
                  value={gridOffsetY}
                  onChange={setGridOffsetY}
                />
              </div>

              {mode === "edit" && livePreview && scene && viewedScene.value?.id === scene.id && (
                <button
                  type="button"
                  onClick={() => {
                    sceneAlignmentInteractive.value = true;
                  }}
                  class="flex w-full items-center justify-center gap-1.5 rounded-md border border-accent/40 bg-accent/10 px-3 py-1.5 text-[11px] font-medium text-accent hover:bg-accent/20 transition cursor-pointer"
                >
                  <LuGrid3X3 className="h-3.5 w-3.5" aria-hidden="true" />
                  Alinear en mapa (clic / flechas)
                </button>
              )}

              {/* Interactive drag-to-align preview */}
              <GridAlignmentPreview
                gridType={gridType}
                gridSize={numGs}
                gridColor={isHexColor(gridColor) ? gridColor : "#2c313a"}
                gridAlpha={Math.min(1, Math.max(0, (Number(gridAlpha) || 0) / 100))}
                offsetX={Number(gridOffsetX) || 0}
                offsetY={Number(gridOffsetY) || 0}
                backgroundColor={
                  bgMode === "color" && isHexColor(bgColor)
                    ? bgColor
                    : (isHexColor(bgFillColor) ? bgFillColor : "#0f1115")
                }
                backgroundImage={bgMode === "image" && isImageUrl(bgImage) ? bgImage.trim() : null}
                onChangeOffset={(ox, oy) => {
                  setGridOffsetX(String(Math.round(ox)));
                  setGridOffsetY(String(Math.round(oy)));
                }}
                onReset={() => {
                  setGridOffsetX("0");
                  setGridOffsetY("0");
                }}
              />
            </div>
          )}

          {tab === "scale" && (
            <div class="space-y-4">
              <div class="grid grid-cols-2 gap-3">
                <FormField
                  label="Distancia por casilla"
                  value={cellLength}
                  onChange={setCellLength}
                  type="number"
                  step="any"
                  min="0.1"
                />
                <label class="flex flex-col gap-1.5 text-[11px]">
                  <span class="text-muted">Unidad</span>
                  <select
                    value={units}
                    onChange={(e) =>
                      setUnits((e.target as HTMLSelectElement).value as "ft" | "m")
                    }
                    class="custom-select rounded-md border border-white/10 bg-black/40 px-2.5 py-1.5 text-xs text-white outline-none focus:border-accent"
                  >
                    <option value="ft">Pies (ft)</option>
                    <option value="m">Metros (m)</option>
                  </select>
                </label>
              </div>

              <div class="space-y-1.5">
                <span class="text-[11px] text-muted">Ajustes rápidos</span>
                <div class="flex flex-wrap gap-1.5">
                  {SCALE_PRESETS.map((p) => {
                    const active = Number(cellLength) === p.length && units === p.units;
                    return (
                      <button
                        key={p.label}
                        type="button"
                        onClick={() => {
                          setCellLength(String(p.length));
                          setUnits(p.units);
                        }}
                        class={`rounded-md border px-2.5 py-1 text-[11px] font-medium transition cursor-pointer ${
                          active
                            ? "border-accent bg-accent/15 text-accent"
                            : "border-white/10 bg-white/[0.03] text-muted hover:border-white/25 hover:text-white"
                        }`}
                      >
                        {p.label}
                      </button>
                    );
                  })}
                </div>
              </div>

              <div class="rounded-lg border border-white/10 bg-white/[0.025] p-3 space-y-1.5 text-[11px]">
                <div class="flex justify-between">
                  <span class="text-muted">Regla</span>
                  <span class="font-mono text-white">
                    1 casilla = {numCl} {unitLabel}
                  </span>
                </div>
                <div class="flex justify-between">
                  <span class="text-muted">Tamaño total del mapa</span>
                  <span class="font-mono text-white">
                    {Math.round(numW * numCl * 10) / 10} × {Math.round(numH * numCl * 10) / 10} {unitLabel}
                  </span>
                </div>
              </div>
            </div>
          )}

          {feedback && (
            <p
              class={`rounded-md border px-3 py-2 text-[11px] ${
                feedback.kind === "ok"
                  ? "border-emerald-500/25 bg-emerald-500/10 text-emerald-200"
                  : "border-red-500/25 bg-red-500/10 text-red-200"
              }`}
            >
              {feedback.text}
            </p>
          )}
        </form>

        {/* Footer */}
        <footer class="flex items-center justify-between gap-2 rounded-b-xl border-t border-white/10 bg-[#12151a] px-5 py-3">
          {isEditingViewedScene ? (
            <label class="inline-flex cursor-pointer items-center gap-2 text-[11px] text-muted hover:text-white">
              <input
                type="checkbox"
                checked={livePreview}
                onChange={(e) => setLivePreview(e.currentTarget.checked)}
                class="accent-[var(--color-accent)]"
              />
              Vista previa en vivo
            </label>
          ) : (
            <span />
          )}
          <div class="flex items-center gap-2">
            <button
              type="button"
              onClick={close}
              class="rounded-md border border-white/10 bg-white/[0.04] px-3.5 py-1.5 text-xs text-muted hover:bg-white/[0.09] hover:text-white transition cursor-pointer"
            >
              Cancelar
            </button>
            <button
              type="button"
              onClick={submit}
              class="rounded-md bg-accent px-4 py-1.5 text-xs font-semibold text-[#0a0c0e] hover:brightness-110 active:scale-[0.98] transition cursor-pointer"
            >
              {mode === "create" ? "Crear escena" : "Guardar cambios"}
            </button>
          </div>
        </footer>
        </>
        )}
      </div>

      {galleryTarget && (
        <AssetGalleryOverlay
          title={
            galleryTarget === "background"
              ? "Elegir mapa de la galería"
              : "Elegir miniatura de la galería"
          }
          onClose={() => setGalleryTarget(null)}
          onSelect={(url) => {
            if (galleryTarget === "background") {
              setBgMode("image");
              setBgImage(url);
            } else {
              setImg(url);
            }
            setGalleryTarget(null);
          }}
        />
      )}
    </div>
  );
}

function ImageDropZone({
  label,
  hint,
  value,
  uploading,
  previewClass,
  onFile,
  onOpenGallery,
  onClear,
}: {
  label: string;
  hint: string;
  value: string | null;
  uploading: boolean;
  previewClass: string;
  onFile: (file: File | undefined) => void;
  onOpenGallery: () => void;
  onClear: () => void;
}) {
  const inputRef = useRef<HTMLInputElement>(null);
  const [dragging, setDragging] = useState(false);

  return (
    <div
      class={`rounded-lg border border-dashed p-3 transition ${
        dragging
          ? "border-accent bg-accent/10"
          : "border-white/15 bg-black/25 hover:border-white/25"
      }`}
      onDragOver={(e) => {
        e.preventDefault();
        setDragging(true);
      }}
      onDragLeave={(e) => {
        e.preventDefault();
        setDragging(false);
      }}
      onDrop={(e) => {
        e.preventDefault();
        setDragging(false);
        onFile(e.dataTransfer?.files?.[0]);
      }}
    >
      <input
        ref={inputRef}
        type="file"
        accept="image/png,image/jpeg,image/gif,image/webp"
        class="hidden"
        disabled={uploading}
        onChange={(e) => {
          onFile(e.currentTarget.files?.[0]);
          e.currentTarget.value = "";
        }}
      />

      <div class="flex flex-wrap items-start gap-3">
        {value ? (
          <img
            src={value}
            alt=""
            class={`${previewClass} shrink-0 rounded-md border border-white/15 bg-black/40 object-cover`}
          />
        ) : (
          <button
            type="button"
            disabled={uploading}
            onClick={() => inputRef.current?.click()}
            class={`${previewClass} flex shrink-0 flex-col items-center justify-center gap-1 rounded-md border border-dashed border-white/15 bg-black/30 text-[10px] text-muted hover:border-accent hover:text-white transition cursor-pointer`}
          >
            <LuUpload className="h-4 w-4" aria-hidden="true" />
            <span>{uploading ? "Subiendo…" : "Soltar aquí"}</span>
          </button>
        )}

        <div class="min-w-0 flex-1 space-y-2">
          <div>
            <p class="text-[11px] font-medium text-white/90">{label}</p>
            <p class="text-[10px] text-muted/80">{hint}</p>
          </div>
          <div class="flex flex-wrap items-center gap-1.5">
            <button
              type="button"
              disabled={uploading}
              onClick={() => inputRef.current?.click()}
              class="rounded-md bg-white/10 px-2.5 py-1 text-[11px] font-medium text-white hover:bg-white/20 transition cursor-pointer disabled:opacity-40"
            >
              {uploading ? "Subiendo…" : value ? "Reemplazar" : "Subir archivo"}
            </button>
            <button
              type="button"
              onClick={onOpenGallery}
              class="rounded-md border border-white/10 bg-white/[0.04] px-2.5 py-1 text-[11px] text-muted hover:bg-white/[0.09] hover:text-white transition cursor-pointer"
            >
              Galería
            </button>
            {value && (
              <button
                type="button"
                onClick={onClear}
                class="rounded-md border border-red-500/20 bg-red-500/10 px-2.5 py-1 text-[11px] text-red-300 hover:bg-red-500/20 transition cursor-pointer"
              >
                Quitar
              </button>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}

function ColorPickerField({
  label,
  value,
  onChange,
  presets,
}: {
  label: string;
  value: string;
  onChange: (v: string) => void;
  presets: readonly string[];
}) {
  const safeHex = isHexColor(value) ? value : "#2c313a";
  return (
    <div class="space-y-2">
      <span class="text-[11px] text-muted">{label}</span>
      <div class="flex flex-wrap items-center gap-2">
        <label
          title="Elegir color"
          class="relative h-8 w-10 shrink-0 cursor-pointer overflow-hidden rounded-md border border-white/20"
          style={{ background: safeHex }}
        >
          <input
            type="color"
            value={safeHex}
            onInput={(e) => onChange(e.currentTarget.value)}
            class="h-12 w-12 cursor-pointer opacity-0"
          />
        </label>
        <input
          type="text"
          value={value}
          onInput={(e) => onChange((e.target as HTMLInputElement).value)}
          placeholder="#rrggbb"
          class="w-24 rounded-md border border-white/10 bg-black/40 px-2 py-1.5 font-mono text-[11px] text-white outline-none focus:border-accent"
        />
        <div class="flex flex-wrap items-center gap-1.5">
          {presets.map((preset) => {
            const active = safeHex.toLowerCase() === preset.toLowerCase();
            return (
              <button
                key={preset}
                type="button"
                title={preset}
                onClick={() => onChange(preset)}
                class={`h-5 w-5 rounded-full border transition cursor-pointer ${
                  active
                    ? "scale-110 border-white ring-1 ring-accent"
                    : "border-white/25 hover:scale-110"
                }`}
                style={{ background: preset }}
              />
            );
          })}
        </div>
      </div>
    </div>
  );
}

function AssetGalleryOverlay({
  title,
  onSelect,
  onClose,
}: {
  title: string;
  onSelect: (url: string) => void;
  onClose: () => void;
}) {
  const [assets, setAssets] = useState<AssetInfo[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");

  useEffect(() => {
    let alive = true;
    setLoading(true);
    setError("");
    void listAssets()
      .then((list) => {
        if (!alive) return;
        setAssets(list.filter((a) => a.kind === "image"));
      })
      .catch((err) => {
        if (!alive) return;
        setError((err as Error).message || "No se pudo cargar la galería.");
      })
      .finally(() => {
        if (alive) setLoading(false);
      });
    return () => {
      alive = false;
    };
  }, []);

  return (
    <div class="fixed inset-0 z-[60] flex items-center justify-center bg-black/70 p-4 backdrop-blur-xs">
      <div class="flex max-h-[75vh] w-full max-w-lg flex-col rounded-xl border border-white/10 bg-[#16191f] shadow-2xl">
        <header class="flex items-center justify-between border-b border-white/10 px-4 py-3">
          <h3 class="text-xs font-semibold text-white">{title}</h3>
          <button
            type="button"
            onClick={onClose}
            class="rounded p-1 text-muted hover:bg-white/10 hover:text-white cursor-pointer"
          >
            <LuX className="h-3.5 w-3.5" aria-hidden="true" />
          </button>
        </header>

        <div class="flex-1 overflow-y-auto p-4 custom-scroll">
          {loading && (
            <p class="py-8 text-center text-xs text-muted">Cargando imágenes…</p>
          )}
          {!loading && error && (
            <p class="py-8 text-center text-xs text-red-300">{error}</p>
          )}
          {!loading && !error && assets.length === 0 && (
            <p class="py-8 text-center text-xs text-muted">
              Aún no hay imágenes subidas.
            </p>
          )}
          {!loading && !error && assets.length > 0 && (
            <div class="grid grid-cols-3 gap-2.5 sm:grid-cols-4">
              {assets.map((asset) => (
                <button
                  key={asset.filename}
                  type="button"
                  onClick={() => onSelect(asset.url)}
                  title={asset.filename}
                  class="group flex flex-col overflow-hidden rounded-lg border border-white/10 bg-black/30 text-left hover:border-accent transition cursor-pointer"
                >
                  <img
                    src={asset.url}
                    alt={asset.filename}
                    class="h-20 w-full object-cover group-hover:scale-105 transition-transform"
                  />
                  <span class="truncate px-1.5 py-1 text-[9px] text-muted group-hover:text-white">
                    {asset.filename}
                  </span>
                </button>
              ))}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}

function FolderSelect({
  value,
  onChange,
  folders,
}: {
  value: string | null;
  onChange: (v: string | null) => void;
  folders: Folder[];
}) {
  return (
    <label class="flex flex-col gap-1.5 text-[11px]">
      <span class="text-muted">Carpeta</span>
      <select
        value={value ?? ""}
        onChange={(e) => onChange((e.target as HTMLSelectElement).value || null)}
        class="custom-select rounded-md border border-white/10 bg-black/40 px-2.5 py-1.5 text-xs text-white outline-none focus:border-accent"
      >
        <option value="">— Sin carpeta —</option>
        {folders.map((f) => (
          <option key={f.id} value={f.id}>
            {f.name}
          </option>
        ))}
      </select>
    </label>
  );
}

function OffsetNudgeField({
  label,
  value,
  onChange,
}: {
  label: string;
  value: string;
  onChange: (v: string) => void;
}) {
  const num = Number(value) || 0;
  return (
    <div class="flex flex-col gap-1.5 text-[11px]">
      <span class="text-muted">{label}</span>
      <div class="flex items-center gap-1">
        <button
          type="button"
          onClick={() => onChange(String(num - 1))}
          class="h-7 w-7 shrink-0 rounded-md border border-white/10 bg-white/[0.04] text-xs text-white hover:bg-white/10 cursor-pointer"
          title="-1 px"
        >
          −
        </button>
        <input
          type="number"
          step="1"
          value={value}
          onInput={(e) => onChange((e.target as HTMLInputElement).value)}
          class="min-w-0 flex-1 rounded-md border border-white/10 bg-black/40 px-2 py-1 text-center font-mono text-[11px] text-white outline-none focus:border-accent"
        />
        <button
          type="button"
          onClick={() => onChange(String(num + 1))}
          class="h-7 w-7 shrink-0 rounded-md border border-white/10 bg-white/[0.04] text-xs text-white hover:bg-white/10 cursor-pointer"
          title="+1 px"
        >
          +
        </button>
      </div>
    </div>
  );
}

function GridAlignmentPreview({
  gridType,
  gridSize,
  gridColor,
  gridAlpha,
  offsetX,
  offsetY,
  backgroundColor,
  backgroundImage,
  onChangeOffset,
  onReset,
}: {
  gridType: GridType;
  gridSize: number;
  gridColor: string;
  gridAlpha: number;
  offsetX: number;
  offsetY: number;
  backgroundColor: string;
  backgroundImage: string | null;
  onChangeOffset: (ox: number, oy: number) => void;
  onReset: () => void;
}) {
  const dragRef = useRef<{ x: number; y: number; ox: number; oy: number } | null>(null);
  const [dragging, setDragging] = useState(false);

  const cell = Math.max(16, Math.min(64, gridSize));
  const hexSegments = useMemo(
    () =>
      gridType === "hex"
        ? computeHexGridSegments(520, 128, cell, offsetX, offsetY)
        : gridType === "hex-pointy"
          ? computePointyHexGridSegments(520, 128, cell, offsetX, offsetY)
          : [],
    [gridType, cell, offsetX, offsetY],
  );

  return (
    <div class="space-y-1.5">
      <div class="flex items-center justify-between">
        <span class="text-[11px] text-muted">
          Vista previa interactiva (arrastra para alinear la cuadrícula)
        </span>
        <button
          type="button"
          onClick={onReset}
          class="text-[10px] text-accent hover:underline cursor-pointer"
        >
          Centrar desfase
        </button>
      </div>
      <div
        class={`relative h-32 w-full overflow-hidden rounded-lg border border-white/10 select-none touch-none ${
          dragging ? "cursor-grabbing ring-1 ring-accent/60" : "cursor-grab"
        }`}
        style={{
          backgroundColor,
          backgroundImage: backgroundImage ? `url("${backgroundImage}")` : undefined,
          backgroundSize: "cover",
          backgroundPosition: "center",
        }}
        onPointerDown={(e) => {
          (e.currentTarget as HTMLDivElement).setPointerCapture(e.pointerId);
          dragRef.current = { x: e.clientX, y: e.clientY, ox: offsetX, oy: offsetY };
          setDragging(true);
        }}
        onPointerMove={(e) => {
          if (!dragRef.current) return;
          const dx = e.clientX - dragRef.current.x;
          const dy = e.clientY - dragRef.current.y;
          onChangeOffset(dragRef.current.ox + dx, dragRef.current.oy + dy);
        }}
        onPointerUp={() => {
          dragRef.current = null;
          setDragging(false);
        }}
        onPointerCancel={() => {
          dragRef.current = null;
          setDragging(false);
        }}
      >
        {gridType === "hex" || gridType === "hex-pointy" ? (
          <svg
            viewBox="0 0 520 128"
            preserveAspectRatio="xMidYMid slice"
            class="pointer-events-none h-full w-full"
            style={{ opacity: gridAlpha }}
          >
            {hexSegments.map((s, i) => (
              <line
                key={i}
                x1={s.x1}
                y1={s.y1}
                x2={s.x2}
                y2={s.y2}
                stroke={gridColor}
                stroke-width="1"
              />
            ))}
          </svg>
        ) : (
          <div
            class="pointer-events-none h-full w-full"
            style={{
              backgroundImage: `linear-gradient(to right, ${gridColor} 1px, transparent 1px), linear-gradient(to bottom, ${gridColor} 1px, transparent 1px)`,
              backgroundSize: `${cell}px ${cell}px`,
              backgroundPosition: `${offsetX}px ${offsetY}px`,
              opacity: gridAlpha,
            }}
          />
        )}
        <span class="pointer-events-none absolute bottom-1.5 right-2 rounded bg-black/65 px-1.5 py-0.5 font-mono text-[9px] text-white/80">
          {Math.round(offsetX)}px, {Math.round(offsetY)}px
        </span>
      </div>
    </div>
  );
}

function FormField({
  label,
  value,
  onChange,
  placeholder,
  type = "text",
  min,
  step,
  autoFocus,
}: {
  label: string;
  value: string;
  onChange: (v: string) => void;
  placeholder?: string;
  type?: string;
  min?: string;
  step?: string;
  autoFocus?: boolean;
}) {
  return (
    <label class="flex flex-col gap-1.5 text-[11px]">
      <span class="text-muted">{label}</span>
      <input
        type={type}
        value={value}
        min={min}
        step={step}
        autoFocus={autoFocus}
        placeholder={placeholder}
        onInput={(e) => onChange((e.target as HTMLInputElement).value)}
        class="rounded-md border border-white/10 bg-black/40 px-2.5 py-1.5 text-xs text-white outline-none focus:border-accent"
      />
    </label>
  );
}
