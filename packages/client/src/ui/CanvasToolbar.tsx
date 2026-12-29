import { useEffect, useRef, useState } from "preact/hooks";
import type { IconType } from "react-icons";
import {
  LuBrickWall,
  LuCircle,
  LuCircleDot,
  LuCloud,
  LuEraser,
  LuImage,
  LuLocateFixed,
  LuMapPin,
  LuMousePointer,
  LuPencil,
  LuSlash,
  LuSquare,
  LuSun,
  LuTriangle,
} from "react-icons/lu";
import { activeCanvasTool, currentSceneId, type CanvasTool } from "../state/scene";
import { currentUser } from "../state/auth";
import { viewedScene } from "../state/scenes";
import { sendIntent } from "../net/socket";
import { getViewport } from "../canvas/currentViewport";

interface ToolItem {
  id: CanvasTool;
  icon: IconType;
  label: string;
  title: string;
  gmOnly?: boolean;
}

const TOOLS: ToolItem[] = [
  { id: "select", icon: LuMousePointer, label: "Mover", title: "Seleccionar (Shift+arrastrar para múltiple)" },
  { id: "tiles", icon: LuImage, label: "Tiles", title: "Tiles e imágenes", gmOnly: true },
  { id: "ping", icon: LuLocateFixed, label: "Ping", title: "Ping en el mapa" },
  { id: "draw-freehand", icon: LuPencil, label: "Dibujar", title: "Dibujo libre" },
  { id: "draw-rect", icon: LuSquare, label: "Rect", title: "Dibujar rectángulo" },
  { id: "draw-circle", icon: LuCircle, label: "Círc", title: "Dibujar círculo" },
  { id: "template-circle", icon: LuCircleDot, label: "Área", title: "Plantilla círculo" },
  { id: "template-cone", icon: LuTriangle, label: "Cono", title: "Plantilla cono" },
  { id: "template-line", icon: LuSlash, label: "Línea", title: "Plantilla línea" },
  { id: "fog-reveal", icon: LuSun, label: "Ver", title: "Revelar niebla", gmOnly: true },
  { id: "fog-hide", icon: LuCloud, label: "Cubrir", title: "Ocultar niebla", gmOnly: true },
  { id: "wall", icon: LuBrickWall, label: "Pared", title: "Dibujar pared", gmOnly: true },
  { id: "note", icon: LuMapPin, label: "Nota", title: "Colocar pin / nota vinculada a diario" },
];

export function CanvasToolbar() {
  const isGM = currentUser.value?.role === "GM";
  const tool = activeCanvasTool.value;
  const scene = viewedScene.value;
  const fogEnabled = Boolean(scene?.system.fog?.enabled);
  const [fogOpen, setFogOpen] = useState(false);
  const fogRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!fogOpen) return;
    const onDown = (e: MouseEvent) => {
      if (fogRef.current && !fogRef.current.contains(e.target as Node)) setFogOpen(false);
    };
    window.addEventListener("mousedown", onDown, true);
    return () => window.removeEventListener("mousedown", onDown, true);
  }, [fogOpen]);

  return (
    <div
      data-rf-shell="toolbar"
      class="rf-island-strong pointer-events-auto flex max-w-[calc(100vw-110px)] items-center gap-0.5 rounded-[var(--rf-r-pill)] p-1.5"
    >
      <div class="flex items-center gap-0.5 overflow-x-auto">
        {TOOLS.filter((t) => !t.gmOnly || isGM).map((t) => {
          const ToolIcon = t.icon;
          const active = tool === t.id;
          return (
            <button
              key={t.id}
              type="button"
              title={t.title}
              onClick={() => {
                activeCanvasTool.value = t.id;
              }}
              class={`flex h-10 shrink-0 items-center justify-center gap-1.5 rounded-[var(--rf-r-pill)] transition-all cursor-pointer ${
                active
                  ? "bg-[var(--rf-secondary-container)] px-3 text-[var(--rf-on-secondary-container)] font-bold"
                  : "w-10 text-[var(--rf-on-surface-variant)] hover:bg-[color-mix(in_srgb,var(--rf-on-surface)_8%,transparent)] hover:text-[var(--rf-on-surface)]"
              }`}
            >
              <ToolIcon className="h-4 w-4 shrink-0" aria-hidden="true" />
              {active && <span class="text-[11px] leading-none">{t.label}</span>}
            </button>
          );
        })}
      </div>

      {isGM && (
        <>
          <div class="mx-1 h-5 w-px shrink-0 bg-[var(--rf-outline-variant)]" />
          <div class="relative shrink-0" ref={fogRef}>
            <button
              type="button"
              title="Opciones de niebla"
              onClick={() => setFogOpen((v) => !v)}
              class={`flex h-10 items-center gap-1.5 rounded-[var(--rf-r-pill)] px-3 text-[11px] font-bold transition-colors cursor-pointer ${
                fogEnabled
                  ? "bg-[color-mix(in_srgb,var(--rf-warning)_20%,transparent)] text-[var(--rf-warning)]"
                  : "text-[var(--rf-on-surface-variant)] hover:bg-[color-mix(in_srgb,var(--rf-on-surface)_8%,transparent)] hover:text-[var(--rf-on-surface)]"
              }`}
            >
              <LuCloud className="h-4 w-4" aria-hidden="true" />
              <span class="hidden xl:inline">Niebla</span>
            </button>
            {fogOpen && (
              <div class="rf-island-strong absolute bottom-12 right-0 z-40 flex w-48 flex-col gap-1 rounded-[var(--rf-r-lg)] p-2">
                <button
                  type="button"
                  onClick={() => {
                    sendIntent({
                      type: "UpdateSceneLayer",
                      sceneId: currentSceneId.value,
                      patch: {
                        fog: {
                          enabled: !fogEnabled,
                          revealed: scene?.system.fog?.revealed ?? [],
                        },
                      },
                    });
                    setFogOpen(false);
                  }}
                  class="rounded-[var(--rf-r-sm)] px-3 py-2 text-left text-xs font-semibold hover:bg-[var(--rf-surface-highest)] cursor-pointer"
                >
                  {fogEnabled ? "Desactivar niebla" : "Activar niebla"}
                </button>
                <button
                  type="button"
                  onClick={() => {
                    sendIntent({
                      type: "UpdateSceneLayer",
                      sceneId: currentSceneId.value,
                      patch: { fog: { enabled: true, revealed: [] } },
                    });
                    setFogOpen(false);
                  }}
                  class="rounded-[var(--rf-r-sm)] px-3 py-2 text-left text-xs hover:bg-[var(--rf-surface-highest)] cursor-pointer"
                >
                  Cubrir todo (Reset)
                </button>
                <button
                  type="button"
                  onClick={() => {
                    const w = scene?.system.width ?? 4000;
                    const h = scene?.system.height ?? 4000;
                    sendIntent({
                      type: "UpdateSceneLayer",
                      sceneId: currentSceneId.value,
                      patch: {
                        fog: {
                          enabled: true,
                          revealed: [{ id: "reveal-all", kind: "rect", mode: "reveal", x: 0, y: 0, w, h }],
                        },
                      },
                    });
                    setFogOpen(false);
                  }}
                  class="rounded-[var(--rf-r-sm)] px-3 py-2 text-left text-xs hover:bg-[var(--rf-surface-highest)] cursor-pointer"
                >
                  Revelar todo
                </button>
              </div>
            )}
          </div>
          <button
            type="button"
            title="Traer jugadores a mi vista actual"
            onClick={() => {
              const vp = getViewport();
              if (!vp) return;
              const center = vp.center;
              sendIntent({
                type: "PingCanvas",
                sceneId: currentSceneId.value,
                x: center.x,
                y: center.y,
                zoom: vp.scale.x,
                pull: true,
              });
            }}
            class="rf-icon-btn grid h-10 w-10 shrink-0 place-items-center cursor-pointer"
          >
            <LuLocateFixed className="h-4 w-4" aria-hidden="true" />
          </button>
          <button
            type="button"
            title="Limpiar dibujos y plantillas"
            onClick={() => {
              sendIntent({
                type: "UpdateSceneLayer",
                sceneId: currentSceneId.value,
                patch: { drawings: [], templates: [] },
              });
            }}
            class="rf-icon-btn grid h-10 w-10 shrink-0 place-items-center cursor-pointer hover:text-[var(--rf-error)]"
          >
            <LuEraser className="h-4 w-4" aria-hidden="true" />
          </button>
        </>
      )}
    </div>
  );
}
