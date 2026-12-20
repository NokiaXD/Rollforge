import type { IconType } from "react-icons";
import {
  LuBrickWall,
  LuCircle,
  LuCircleDot,
  LuCloud,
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

interface ToolItem {
  id: CanvasTool;
  icon: IconType;
  title: string;
  gmOnly?: boolean;
}

const TOOLS: ToolItem[] = [
  { id: "select", icon: LuMousePointer, title: "Seleccionar (Shift+arrastrar para selección múltiple)" },
  { id: "tiles", icon: LuImage, title: "Tiles e imágenes (seleccionar, mover, redimensionar)", gmOnly: true },
  { id: "ping", icon: LuLocateFixed, title: "Ping en el mapa (GM: Shift+clic centra cámara)" },
  { id: "draw-freehand", icon: LuPencil, title: "Dibujo libre" },
  { id: "draw-rect", icon: LuSquare, title: "Dibujar rectángulo" },
  { id: "draw-circle", icon: LuCircle, title: "Dibujar círculo" },
  { id: "template-circle", icon: LuCircleDot, title: "Plantilla círculo" },
  { id: "template-cone", icon: LuTriangle, title: "Plantilla cono" },
  { id: "template-line", icon: LuSlash, title: "Plantilla línea" },
  { id: "fog-reveal", icon: LuSun, title: "Revelar niebla", gmOnly: true },
  { id: "fog-hide", icon: LuCloud, title: "Ocultar niebla", gmOnly: true },
  { id: "wall", icon: LuBrickWall, title: "Dibujar pared", gmOnly: true },
  { id: "note", icon: LuMapPin, title: "Colocar pin / nota vinculada a diario (GM: Shift para oculto)" },
];

export function CanvasToolbar() {
  const isGM = currentUser.value?.role === "GM";
  const tool = activeCanvasTool.value;
  const scene = viewedScene.value;
  const fogEnabled = Boolean(scene?.system.fog?.enabled);

  return (
    <div class="pointer-events-auto flex items-center gap-1 rounded-lg border border-white/10 bg-[#181a1f]/90 px-1.5 py-1 shadow-xl backdrop-blur-md">
      {TOOLS.filter((t) => !t.gmOnly || isGM).map((t) => {
        const ToolIcon = t.icon;
        return (
          <button
            key={t.id}
            type="button"
            title={t.title}
            onClick={() => {
              activeCanvasTool.value = t.id;
            }}
            class={`flex h-7 w-7 items-center justify-center rounded text-xs transition-colors ${
              tool === t.id
                ? "bg-accent text-white"
                : "text-[#c8cdd6] hover:bg-white/10 hover:text-white"
            }`}
          >
            <ToolIcon className="h-3.5 w-3.5" aria-hidden="true" />
          </button>
        );
      })}

      {isGM && (
        <>
          <div class="mx-1 h-4 w-px bg-white/10" />
          <button
            type="button"
            title={fogEnabled ? "Desactivar Niebla de Guerra" : "Activar Niebla de Guerra"}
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
            }}
            class={`rounded px-2 py-1 text-[11px] font-medium transition-colors ${
              fogEnabled
                ? "bg-amber-500/20 text-amber-300 border border-amber-500/40"
                : "text-muted hover:bg-white/10 hover:text-white"
            }`}
          >
            Niebla
          </button>
          <button
            type="button"
            title="Resetear niebla (cubrir todo)"
            onClick={() => {
              sendIntent({
                type: "UpdateSceneLayer",
                sceneId: currentSceneId.value,
                patch: { fog: { enabled: true, revealed: [] } },
              });
            }}
            class="rounded px-1.5 py-1 text-[11px] text-muted hover:bg-white/10 hover:text-white"
          >
            Reset
          </button>
          <button
            type="button"
            title="Revelar todo"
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
            }}
            class="rounded px-1.5 py-1 text-[11px] text-muted hover:bg-white/10 hover:text-white"
          >
            Revelar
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
            class="rounded px-1.5 py-1 text-[11px] text-muted hover:bg-white/10 hover:text-red-400"
          >
            Limpiar
          </button>
        </>
      )}
    </div>
  );
}
