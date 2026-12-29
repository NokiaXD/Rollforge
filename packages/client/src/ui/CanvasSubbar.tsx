import { useEffect, useState } from "preact/hooks";
import type { IconType } from "react-icons";
import { isGmRole } from "@rollforge/protocol";
import {
  LuCircle,
  LuCircleDot,
  LuCrosshair,
  LuLocateFixed,
  LuMinus,
  LuMoveUpRight,
  LuPencil,
  LuSlash,
  LuSquare,
  LuTrash2,
  LuTriangle,
  LuType,
} from "react-icons/lu";
import { getViewport } from "../canvas/currentViewport";
import { findActiveExtensionTool } from "../extensions/clientCanvasTools";
import { sendIntent } from "../net/socket";
import { currentUser } from "../state/auth";
import {
  DRAWING_PALETTE,
  LIGHT_PRESETS,
  NOTE_ICONS,
  drawColor,
  drawFill,
  drawGmOnly,
  drawSnap,
  drawStrokeWidth,
  drawSubTool,
  effectiveIsGM,
  fogMode,
  fogPolygonPoints,
  fogShape,
  fogSnap,
  lightAction,
  lightBrightCells,
  lightColor,
  lightDimCells,
  noteDefaultColor,
  noteDefaultGmOnly,
  noteDefaultIcon,
  selectedLightId,
  templateColor,
  templateConeAngleDeg,
  templateGmOnly,
  templateKind,
  templateLineWidthUnits,
  templateShowCells,
  templateSnap,
  wallAction,
  wallChain,
  wallChainAnchor,
  wallKind,
  wallSnapGrid,
  wallSnapVertices,
  type DrawSubTool,
  type TemplateSubKind,
  type WallKindOption,
} from "../state/canvasToolbar";
import { saveWorldPermissions, worldPermissions } from "../state/permissions";
import { activeCanvasTool, currentSceneId, myUserId } from "../state/scene";
import { viewedScene } from "../state/scenes";

const DRAW_SUBTOOLS: ReadonlyArray<{ id: DrawSubTool; label: string; icon: IconType }> = [
  { id: "freehand", label: "Libre", icon: LuPencil },
  { id: "line", label: "Línea", icon: LuMinus },
  { id: "arrow", label: "Flecha", icon: LuMoveUpRight },
  { id: "rect", label: "Rect", icon: LuSquare },
  { id: "circle", label: "Círc", icon: LuCircle },
  { id: "text", label: "Texto", icon: LuType },
  { id: "laser", label: "Láser", icon: LuCrosshair },
];

const TEMPLATE_KINDS: ReadonlyArray<{ id: TemplateSubKind; label: string; icon: IconType }> = [
  { id: "circle", label: "Círculo", icon: LuCircleDot },
  { id: "cone", label: "Cono", icon: LuTriangle },
  { id: "line", label: "Línea", icon: LuSlash },
  { id: "rect", label: "Cubo", icon: LuSquare },
];

const WALL_KINDS: ReadonlyArray<{ id: WallKindOption; label: string; badgeClass: string }> = [
  { id: "wall", label: "Muro", badgeClass: "text-sky-400" },
  { id: "door-closed", label: "Puerta", badgeClass: "text-amber-400" },
  { id: "door-locked", label: "Con llave", badgeClass: "text-red-400" },
  { id: "window", label: "Ventana", badgeClass: "text-cyan-300" },
];

function ConfirmActionButton({
  label,
  confirmLabel = "¿Confirmar?",
  disabled = false,
  danger = true,
  onConfirm,
}: {
  label: string;
  confirmLabel?: string;
  disabled?: boolean;
  danger?: boolean;
  onConfirm: () => void;
}) {
  const [armed, setArmed] = useState(false);

  useEffect(() => {
    if (!armed) return;
    const t = window.setTimeout(() => setArmed(false), 3000);
    return () => window.clearTimeout(t);
  }, [armed]);

  return (
    <button
      type="button"
      disabled={disabled}
      onClick={() => {
        if (!armed) {
          setArmed(true);
          return;
        }
        setArmed(false);
        onConfirm();
      }}
      class={`rounded-[var(--rf-r-pill)] px-2.5 py-1 text-[11px] font-bold transition-all cursor-pointer disabled:opacity-35 ${
        armed
          ? "bg-[var(--rf-error)] text-[var(--rf-on-error)] ring-2 ring-[var(--rf-error)] animate-pulse"
          : danger
            ? "bg-[var(--rf-surface-low)] text-[var(--rf-error)] hover:bg-[var(--rf-error-container)]/40"
            : "bg-[var(--rf-surface-low)] text-[var(--rf-on-surface)] hover:bg-[var(--rf-surface-high)]"
      }`}
    >
      {armed ? confirmLabel : label}
    </button>
  );
}

function ColorSwatches({
  value,
  onChange,
}: {
  value: string;
  onChange: (hex: string) => void;
}) {
  return (
    <div class="flex items-center gap-1">
      {DRAWING_PALETTE.map((sw) => {
        const active = value.toLowerCase() === sw.value.toLowerCase();
        return (
          <button
            key={sw.value}
            type="button"
            title={sw.label}
            onClick={() => onChange(sw.value)}
            style={{ backgroundColor: sw.value }}
            class={`h-4 w-4 shrink-0 rounded-full border transition-transform cursor-pointer ${
              active ? "scale-125 border-white ring-1 ring-white" : "border-black/40 opacity-85 hover:opacity-100"
            }`}
          />
        );
      })}
      <label
        title="Otro color"
        class="relative grid h-5 w-5 shrink-0 place-items-center overflow-hidden rounded-full border border-[var(--rf-outline-variant)] cursor-pointer"
      >
        <input
          type="color"
          value={value}
          onInput={(e) => onChange(e.currentTarget.value)}
          class="h-7 w-7 cursor-pointer border-0 bg-transparent p-0"
        />
      </label>
    </div>
  );
}

function PillToggle({
  label,
  active,
  onClick,
  title,
}: {
  label: string;
  active: boolean;
  onClick: () => void;
  title?: string;
}) {
  return (
    <button
      type="button"
      title={title}
      onClick={onClick}
      class={`rounded-[var(--rf-r-pill)] px-2.5 py-1 text-[11px] font-bold transition-colors cursor-pointer ${
        active
          ? "bg-[var(--rf-secondary-container)] text-[var(--rf-on-secondary-container)]"
          : "bg-[var(--rf-surface-low)] text-[var(--rf-on-surface-variant)] hover:text-[var(--rf-on-surface)]"
      }`}
    >
      {label}
    </button>
  );
}

export function CanvasSubbar() {
  const tool = activeCanvasTool.value;
  const isGM = effectiveIsGM.value;
  const rawIsGM = isGmRole(currentUser.value?.role);
  const scene = viewedScene.value;
  const sceneId = currentSceneId.value;
  const me = myUserId.value;
  const cell = scene?.system.grid.size ?? 50;
  const units = scene?.system.units ?? "ft";

  // 1. Extension-contributed sub-bar (e.g. packages/ruler)
  if (tool.startsWith("ext:")) {
    const extEntry = findActiveExtensionTool(tool);
    const ExtSubbar = extEntry?.registration.subbar;
    if (!extEntry || !ExtSubbar) return null;
    return (
      <div
        data-rf-shell="canvas-subbar"
        class="rf-island-strong pointer-events-auto flex max-w-[calc(100vw-24px)] items-center gap-1.5 overflow-x-auto rounded-[var(--rf-r-pill)] px-2.5 py-1.5"
      >
        <ExtSubbar api={extEntry.api} active={true} />
      </div>
    );
  }

  // 2. Ping sub-bar (GM gets "Traer jugadores a mi vista")
  if (tool === "ping") {
    if (!rawIsGM) return null;
    return (
      <div
        data-rf-shell="canvas-subbar"
        class="rf-island-strong pointer-events-auto flex items-center gap-2 rounded-[var(--rf-r-pill)] px-3 py-1.5 text-[11px]"
      >
        <span class="text-[var(--rf-on-surface-variant)]">
          Clic envía ping · <kbd class="font-mono">Shift+clic</kbd> mueve cámaras
        </span>
        <button
          type="button"
          onClick={() => {
            const vp = getViewport();
            if (!vp) return;
            sendIntent({
              type: "PingCanvas",
              sceneId,
              x: vp.center.x,
              y: vp.center.y,
              zoom: vp.scale.x,
              pull: true,
            });
          }}
          class="flex items-center gap-1 rounded-[var(--rf-r-pill)] bg-[var(--rf-primary)] px-2.5 py-1 font-bold text-[var(--rf-on-primary)] hover:brightness-105 cursor-pointer"
        >
          <LuLocateFixed className="h-3.5 w-3.5" aria-hidden="true" />
          <span>Traer jugadores aquí</span>
        </button>
      </div>
    );
  }

  // 3. Tactical Templates (AoE)
  if (tool === "template") {
    const allTpls = scene?.system.templates ?? [];
    const myCount = allTpls.filter((t) => t.authorId === me).length;
    return (
      <div
        data-rf-shell="canvas-subbar"
        class="rf-island-strong pointer-events-auto flex max-w-[calc(100vw-24px)] flex-wrap items-center justify-center gap-1.5 rounded-[var(--rf-r-xl)] px-2.5 py-1.5 text-[11px]"
      >
        <div class="flex items-center gap-0.5 rounded-[var(--rf-r-pill)] bg-[var(--rf-surface-low)] p-0.5">
          {TEMPLATE_KINDS.map((k) => {
            const KIcon = k.icon;
            const active = templateKind.value === k.id;
            return (
              <button
                key={k.id}
                type="button"
                onClick={() => (templateKind.value = k.id)}
                class={`flex items-center gap-1 rounded-[var(--rf-r-pill)] px-2.5 py-1 font-bold transition-colors cursor-pointer ${
                  active
                    ? "bg-[var(--rf-primary-container)] text-[var(--rf-on-primary-container)]"
                    : "text-[var(--rf-on-surface-variant)] hover:text-[var(--rf-on-surface)]"
                }`}
              >
                <KIcon className="h-3.5 w-3.5" aria-hidden="true" />
                <span>{k.label}</span>
              </button>
            );
          })}
        </div>

        {templateKind.value === "cone" && (
          <div class="flex items-center gap-0.5 rounded-[var(--rf-r-pill)] bg-[var(--rf-surface-low)] p-0.5">
            {[53, 60, 90].map((deg) => (
              <button
                key={deg}
                type="button"
                title={`Ángulo del cono: ${deg}°`}
                onClick={() => (templateConeAngleDeg.value = deg)}
                class={`rounded-[var(--rf-r-pill)] px-2 py-1 font-mono text-[10.5px] font-bold cursor-pointer ${
                  templateConeAngleDeg.value === deg
                    ? "bg-[var(--rf-secondary-container)] text-[var(--rf-on-secondary-container)]"
                    : "text-[var(--rf-on-surface-variant)]"
                }`}
              >
                {deg}°
              </button>
            ))}
          </div>
        )}

        {templateKind.value === "line" && (
          <div class="flex items-center gap-0.5 rounded-[var(--rf-r-pill)] bg-[var(--rf-surface-low)] p-0.5">
            {[5, 10, 15].map((wVal) => (
              <button
                key={wVal}
                type="button"
                title={`Ancho de línea: ${wVal} ${units}`}
                onClick={() => (templateLineWidthUnits.value = wVal)}
                class={`rounded-[var(--rf-r-pill)] px-2 py-1 font-mono text-[10.5px] font-bold cursor-pointer ${
                  templateLineWidthUnits.value === wVal
                    ? "bg-[var(--rf-secondary-container)] text-[var(--rf-on-secondary-container)]"
                    : "text-[var(--rf-on-surface-variant)]"
                }`}
              >
                {wVal}
                {units}
              </button>
            ))}
          </div>
        )}

        <span class="h-4 w-px bg-[var(--rf-outline-variant)]" />
        <ColorSwatches value={templateColor.value} onChange={(c) => (templateColor.value = c)} />
        <span class="h-4 w-px bg-[var(--rf-outline-variant)]" />

        <PillToggle
          label="Snap"
          active={templateSnap.value}
          onClick={() => (templateSnap.value = !templateSnap.value)}
          title="Ajustar origen y destino a la cuadrícula"
        />
        <PillToggle
          label="Casillas"
          active={templateShowCells.value}
          onClick={() => (templateShowCells.value = !templateShowCells.value)}
          title="Resaltar casillas de cuadrícula afectadas"
        />
        {isGM && (
          <PillToggle
            label="Solo GM"
            active={templateGmOnly.value}
            onClick={() => (templateGmOnly.value = !templateGmOnly.value)}
            title="Plantilla oculta para jugadores"
          />
        )}

        {myCount > 0 && (
          <button
            type="button"
            onClick={() =>
              sendIntent({
                type: "RemoveSceneAnnotation",
                sceneId,
                target: "templates",
                itemId: "*mine*",
              })
            }
            class="rounded-[var(--rf-r-pill)] bg-[var(--rf-surface-low)] px-2.5 py-1 font-bold text-[var(--rf-on-surface-variant)] hover:text-[var(--rf-on-surface)] cursor-pointer"
          >
            Limpiar mías ({myCount})
          </button>
        )}
        {isGM && allTpls.length > 0 && (
          <ConfirmActionButton
            label={`Borrar todas (${allTpls.length})`}
            onConfirm={() =>
              sendIntent({
                type: "UpdateSceneLayer",
                sceneId,
                patch: { templates: [] },
              })
            }
          />
        )}
      </div>
    );
  }

  // 4. Drawing sub-bar
  if (tool === "draw") {
    const sub = drawSubTool.value;
    const allDrawings = scene?.system.drawings ?? [];
    const myCount = allDrawings.filter((d) => d.authorId === me).length;
    const playersCanDraw = worldPermissions.value.drawAnnotations === "Player";

    return (
      <div
        data-rf-shell="canvas-subbar"
        class="rf-island-strong pointer-events-auto flex max-w-[calc(100vw-24px)] flex-wrap items-center justify-center gap-1.5 rounded-[var(--rf-r-xl)] px-2.5 py-1.5 text-[11px]"
      >
        <div class="flex items-center gap-0.5 rounded-[var(--rf-r-pill)] bg-[var(--rf-surface-low)] p-0.5">
          {DRAW_SUBTOOLS.map((st) => {
            const StIcon = st.icon;
            const active = sub === st.id;
            return (
              <button
                key={st.id}
                type="button"
                title={st.id === "laser" ? "Puntero láser temporal (todos lo ven desvanecerse)" : st.label}
                onClick={() => (drawSubTool.value = st.id)}
                class={`flex items-center gap-1 rounded-[var(--rf-r-pill)] px-2 py-1 font-bold transition-colors cursor-pointer ${
                  active
                    ? "bg-[var(--rf-primary-container)] text-[var(--rf-on-primary-container)]"
                    : "text-[var(--rf-on-surface-variant)] hover:text-[var(--rf-on-surface)]"
                }`}
              >
                <StIcon className="h-3.5 w-3.5" aria-hidden="true" />
                <span class="hidden sm:inline">{st.label}</span>
              </button>
            );
          })}
        </div>

        <span class="h-4 w-px bg-[var(--rf-outline-variant)]" />
        <ColorSwatches value={drawColor.value} onChange={(c) => (drawColor.value = c)} />

        {sub !== "laser" && (
          <>
            <div
              title="Grosor del trazo"
              class="flex items-center gap-0.5 rounded-[var(--rf-r-pill)] bg-[var(--rf-surface-low)] p-0.5"
            >
              {[2, 4, 7].map((w) => (
                <button
                  key={w}
                  type="button"
                  onClick={() => (drawStrokeWidth.value = w)}
                  class={`rounded-[var(--rf-r-pill)] px-2 py-1 font-mono text-[10.5px] font-bold cursor-pointer ${
                    drawStrokeWidth.value === w
                      ? "bg-[var(--rf-secondary-container)] text-[var(--rf-on-secondary-container)]"
                      : "text-[var(--rf-on-surface-variant)]"
                  }`}
                >
                  {w}px
                </button>
              ))}
            </div>

            {(sub === "rect" || sub === "circle") && (
              <PillToggle
                label="Relleno"
                active={drawFill.value}
                onClick={() => (drawFill.value = !drawFill.value)}
              />
            )}

            {sub !== "freehand" && (
              <PillToggle
                label="Snap"
                active={drawSnap.value}
                onClick={() => (drawSnap.value = !drawSnap.value)}
              />
            )}

            {isGM && (
              <PillToggle
                label="Solo GM"
                active={drawGmOnly.value}
                onClick={() => (drawGmOnly.value = !drawGmOnly.value)}
                title="Solo visible para el GM (redactado en servidor)"
              />
            )}
          </>
        )}

        {rawIsGM && (
          <PillToggle
            label={playersCanDraw ? "PJs dibujan: Sí" : "PJs dibujan: No"}
            active={playersCanDraw}
            onClick={() => {
              void saveWorldPermissions({
                ...worldPermissions.value,
                drawAnnotations: playersCanDraw ? "GM" : "Player",
              });
            }}
            title="Permitir o pausar que los jugadores dibujen y pongan plantillas"
          />
        )}

        {myCount > 0 && (
          <button
            type="button"
            onClick={() =>
              sendIntent({
                type: "RemoveSceneAnnotation",
                sceneId,
                target: "drawings",
                itemId: "*mine*",
              })
            }
            class="rounded-[var(--rf-r-pill)] bg-[var(--rf-surface-low)] px-2.5 py-1 font-bold text-[var(--rf-on-surface-variant)] hover:text-[var(--rf-on-surface)] cursor-pointer"
          >
            Limpiar míos ({myCount})
          </button>
        )}
        {isGM && allDrawings.length > 0 && (
          <ConfirmActionButton
            label={`Borrar todos (${allDrawings.length})`}
            onConfirm={() =>
              sendIntent({
                type: "UpdateSceneLayer",
                sceneId,
                patch: { drawings: [] },
              })
            }
          />
        )}
      </div>
    );
  }

  // 5. Eraser sub-bar
  if (tool === "eraser") {
    const myDrawings = (scene?.system.drawings ?? []).filter((d) => d.authorId === me).length;
    const myTemplates = (scene?.system.templates ?? []).filter((t) => t.authorId === me).length;
    const totalAll =
      (scene?.system.drawings?.length ?? 0) + (scene?.system.templates?.length ?? 0);

    return (
      <div
        data-rf-shell="canvas-subbar"
        class="rf-island-strong pointer-events-auto flex flex-wrap items-center gap-2 rounded-[var(--rf-r-pill)] px-3 py-1.5 text-[11px]"
      >
        <span class="text-[var(--rf-on-surface-variant)]">
          Haz clic o arrastra sobre trazos, áreas o notas{isGM ? ", muros o luces" : " propios"} para borrarlos
        </span>
        {myDrawings + myTemplates > 0 && (
          <button
            type="button"
            onClick={() => {
              sendIntent({
                type: "RemoveSceneAnnotation",
                sceneId,
                target: "drawings",
                itemId: "*mine*",
              });
              sendIntent({
                type: "RemoveSceneAnnotation",
                sceneId,
                target: "templates",
                itemId: "*mine*",
              });
            }}
            class="rounded-[var(--rf-r-pill)] bg-[var(--rf-surface-low)] px-2.5 py-1 font-bold hover:bg-[var(--rf-surface-high)] cursor-pointer"
          >
            Limpiar todo lo mío ({myDrawings + myTemplates})
          </button>
        )}
        {isGM && totalAll > 0 && (
          <ConfirmActionButton
            label={`Limpiar dibujos y áreas (${totalAll})`}
            onConfirm={() =>
              sendIntent({
                type: "UpdateSceneLayer",
                sceneId,
                patch: { drawings: [], templates: [] },
              })
            }
          />
        )}
      </div>
    );
  }

  // 6. Map Notes sub-bar
  if (tool === "note") {
    return (
      <div
        data-rf-shell="canvas-subbar"
        class="rf-island-strong pointer-events-auto flex flex-wrap items-center gap-1.5 rounded-[var(--rf-r-pill)] px-3 py-1.5 text-[11px]"
      >
        <div class="flex items-center gap-0.5 rounded-[var(--rf-r-pill)] bg-[var(--rf-surface-low)] p-0.5">
          {NOTE_ICONS.map((ic) => (
            <button
              key={ic}
              type="button"
              onClick={() => (noteDefaultIcon.value = ic)}
              class={`grid h-6 w-6 place-items-center rounded-[var(--rf-r-pill)] font-bold cursor-pointer ${
                noteDefaultIcon.value === ic
                  ? "bg-[var(--rf-primary-container)] text-[var(--rf-on-primary-container)]"
                  : "text-[var(--rf-on-surface-variant)]"
              }`}
            >
              {ic}
            </button>
          ))}
        </div>
        <ColorSwatches value={noteDefaultColor.value} onChange={(c) => (noteDefaultColor.value = c)} />
        {isGM && (
          <PillToggle
            label="Solo GM"
            active={noteDefaultGmOnly.value}
            onClick={() => (noteDefaultGmOnly.value = !noteDefaultGmOnly.value)}
          />
        )}
        <span class="hidden md:inline text-[var(--rf-on-surface-variant)]">
          Clic en mapa crea pin · Clic en pin existente lo edita
        </span>
      </div>
    );
  }

  if (!isGM) return null;

  // 7. GM Walls sub-bar
  if (tool === "wall") {
    const wallsCount = scene?.system.walls?.length ?? 0;
    return (
      <div
        data-rf-shell="canvas-subbar"
        class="rf-island-strong pointer-events-auto flex max-w-[calc(100vw-24px)] flex-wrap items-center justify-center gap-1.5 rounded-[var(--rf-r-xl)] px-2.5 py-1.5 text-[11px]"
      >
        <div class="flex items-center gap-0.5 rounded-[var(--rf-r-pill)] bg-[var(--rf-surface-low)] p-0.5">
          <button
            type="button"
            onClick={() => (wallAction.value = "draw")}
            class={`rounded-[var(--rf-r-pill)] px-2.5 py-1 font-bold cursor-pointer ${
              wallAction.value === "draw"
                ? "bg-[var(--rf-primary-container)] text-[var(--rf-on-primary-container)]"
                : "text-[var(--rf-on-surface-variant)]"
            }`}
          >
            Trazar
          </button>
          <button
            type="button"
            onClick={() => {
              wallAction.value = "erase";
              wallChainAnchor.value = null;
            }}
            class={`rounded-[var(--rf-r-pill)] px-2.5 py-1 font-bold cursor-pointer ${
              wallAction.value === "erase"
                ? "bg-[var(--rf-error-container)] text-[var(--rf-on-error-container)]"
                : "text-[var(--rf-on-surface-variant)]"
            }`}
          >
            Borrar tramo
          </button>
        </div>

        {wallAction.value === "draw" && (
          <>
            <div class="flex items-center gap-0.5 rounded-[var(--rf-r-pill)] bg-[var(--rf-surface-low)] p-0.5">
              {WALL_KINDS.map((wk) => (
                <button
                  key={wk.id}
                  type="button"
                  onClick={() => (wallKind.value = wk.id)}
                  class={`rounded-[var(--rf-r-pill)] px-2.5 py-1 font-bold cursor-pointer ${
                    wallKind.value === wk.id
                      ? "bg-[var(--rf-secondary-container)] text-[var(--rf-on-secondary-container)]"
                      : wk.badgeClass
                  }`}
                >
                  {wk.label}
                </button>
              ))}
            </div>

            <PillToggle
              label="Encadenar"
              active={wallChain.value}
              onClick={() => {
                wallChain.value = !wallChain.value;
                wallChainAnchor.value = null;
              }}
              title="Clic a clic encadenando vértices (clic derecho o Esc termina tramo)"
            />
            <PillToggle
              label="Snap rejilla"
              active={wallSnapGrid.value}
              onClick={() => (wallSnapGrid.value = !wallSnapGrid.value)}
            />
            <PillToggle
              label="Snap vértices"
              active={wallSnapVertices.value}
              onClick={() => (wallSnapVertices.value = !wallSnapVertices.value)}
            />

            {wallChainAnchor.value && (
              <button
                type="button"
                onClick={() => (wallChainAnchor.value = null)}
                class="rounded-[var(--rf-r-pill)] bg-[var(--rf-tertiary-container)] px-2.5 py-1 font-bold text-[var(--rf-on-tertiary-container)] cursor-pointer"
              >
                Cortar cadena (Esc)
              </button>
            )}
          </>
        )}

        {wallsCount > 0 && (
          <ConfirmActionButton
            label={`Limpiar muros (${wallsCount})`}
            onConfirm={() => {
              wallChainAnchor.value = null;
              sendIntent({
                type: "UpdateSceneLayer",
                sceneId,
                patch: { walls: [] },
              });
            }}
          />
        )}
      </div>
    );
  }

  // 8. GM Lights sub-bar
  if (tool === "light") {
    const lights = scene?.system.lights ?? [];
    const selectedLight = selectedLightId.value
      ? (lights.find((l) => l.id === selectedLightId.value) ?? null)
      : null;

    const currentBright = selectedLight
      ? Math.round((selectedLight.brightRange / cell) * 10) / 10
      : lightBrightCells.value;
    const currentDim = selectedLight
      ? Math.round(((selectedLight.dimRange ?? selectedLight.brightRange) / cell) * 10) / 10
      : lightDimCells.value;
    const currentColor = selectedLight?.color ?? lightColor.value;

    const applyLightParams = (brightC: number, dimC: number, col: string) => {
      lightBrightCells.value = brightC;
      lightDimCells.value = dimC;
      lightColor.value = col;
      if (selectedLight) {
        sendIntent({
          type: "UpdateSceneAnnotation",
          sceneId,
          target: "lights",
          item: {
            ...selectedLight,
            brightRange: Math.max(0, Math.round(brightC * cell)),
            dimRange: Math.max(0, Math.round(dimC * cell)),
            color: col,
          },
        });
      }
    };

    return (
      <div
        data-rf-shell="canvas-subbar"
        class="rf-island-strong pointer-events-auto flex max-w-[calc(100vw-24px)] flex-wrap items-center justify-center gap-1.5 rounded-[var(--rf-r-xl)] px-2.5 py-1.5 text-[11px]"
      >
        <div class="flex items-center gap-0.5 rounded-[var(--rf-r-pill)] bg-[var(--rf-surface-low)] p-0.5">
          {(
            [
              ["place", "Colocar"],
              ["select", "Mover"],
              ["erase", "Borrar"],
            ] as const
          ).map(([id, label]) => (
            <button
              key={id}
              type="button"
              onClick={() => (lightAction.value = id)}
              class={`rounded-[var(--rf-r-pill)] px-2.5 py-1 font-bold cursor-pointer ${
                lightAction.value === id
                  ? id === "erase"
                    ? "bg-[var(--rf-error-container)] text-[var(--rf-on-error-container)]"
                    : "bg-[var(--rf-primary-container)] text-[var(--rf-on-primary-container)]"
                  : "text-[var(--rf-on-surface-variant)]"
              }`}
            >
              {label}
            </button>
          ))}
        </div>

        <div class="flex items-center gap-0.5 rounded-[var(--rf-r-pill)] bg-[var(--rf-surface-low)] p-0.5">
          {LIGHT_PRESETS.map((p) => (
            <button
              key={p.id}
              type="button"
              title={`${p.label}: brillante ${p.brightCells} cas. / tenue ${p.dimCells} cas.`}
              onClick={() => applyLightParams(p.brightCells, p.dimCells, p.color)}
              class={`rounded-[var(--rf-r-pill)] px-2 py-1 font-bold cursor-pointer ${
                currentBright === p.brightCells && currentDim === p.dimCells
                  ? "bg-[var(--rf-secondary-container)] text-[var(--rf-on-secondary-container)]"
                  : "text-[var(--rf-on-surface-variant)] hover:text-[var(--rf-on-surface)]"
              }`}
            >
              {p.label}
            </button>
          ))}
        </div>

        <label class="flex items-center gap-1 rounded-[var(--rf-r-pill)] bg-[var(--rf-surface-low)] px-2 py-0.5">
          <span class="text-[10px] text-[var(--rf-on-surface-variant)]">Brill.</span>
          <input
            type="number"
            min={0}
            max={60}
            step={1}
            value={currentBright}
            onInput={(e) =>
              applyLightParams(
                Math.max(0, Number(e.currentTarget.value) || 0),
                currentDim,
                currentColor,
              )
            }
            class="w-10 bg-transparent text-center font-mono font-bold outline-none"
          />
        </label>

        <label class="flex items-center gap-1 rounded-[var(--rf-r-pill)] bg-[var(--rf-surface-low)] px-2 py-0.5">
          <span class="text-[10px] text-[var(--rf-on-surface-variant)]">Tenue</span>
          <input
            type="number"
            min={0}
            max={80}
            step={1}
            value={currentDim}
            onInput={(e) =>
              applyLightParams(
                currentBright,
                Math.max(0, Number(e.currentTarget.value) || 0),
                currentColor,
              )
            }
            class="w-10 bg-transparent text-center font-mono font-bold outline-none"
          />
        </label>

        <input
          type="color"
          title="Color de la luz"
          value={currentColor}
          onInput={(e) => applyLightParams(currentBright, currentDim, e.currentTarget.value)}
          class="h-6 w-6 cursor-pointer rounded-full border border-[var(--rf-outline-variant)] bg-transparent p-0"
        />

        {selectedLight && (
          <button
            type="button"
            title="Eliminar luz seleccionada"
            onClick={() => {
              sendIntent({
                type: "RemoveSceneAnnotation",
                sceneId,
                target: "lights",
                itemId: selectedLight.id,
              });
              selectedLightId.value = null;
            }}
            class="grid h-7 w-7 place-items-center rounded-[var(--rf-r-pill)] text-[var(--rf-error)] hover:bg-[var(--rf-error-container)]/40 cursor-pointer"
          >
            <LuTrash2 className="h-3.5 w-3.5" aria-hidden="true" />
          </button>
        )}

        {lights.length > 0 && (
          <ConfirmActionButton
            label={`Borrar todas (${lights.length})`}
            onConfirm={() => {
              selectedLightId.value = null;
              sendIntent({
                type: "UpdateSceneLayer",
                sceneId,
                patch: { lights: [] },
              });
            }}
          />
        )}
      </div>
    );
  }

  // 9. GM Fog sub-bar
  if (tool === "fog") {
    const fogEnabled = Boolean(scene?.system.fog?.enabled);
    const polyPts = fogPolygonPoints.value;

    return (
      <div
        data-rf-shell="canvas-subbar"
        class="rf-island-strong pointer-events-auto flex max-w-[calc(100vw-24px)] flex-wrap items-center justify-center gap-1.5 rounded-[var(--rf-r-xl)] px-2.5 py-1.5 text-[11px]"
      >
        <button
          type="button"
          onClick={() =>
            sendIntent({
              type: "UpdateSceneLayer",
              sceneId,
              patch: {
                fog: {
                  enabled: !fogEnabled,
                  revealed: scene?.system.fog?.revealed ?? [],
                },
              },
            })
          }
          class={`rounded-[var(--rf-r-pill)] px-2.5 py-1 font-bold transition-colors cursor-pointer ${
            fogEnabled
              ? "bg-[color-mix(in_srgb,var(--rf-warning)_22%,transparent)] text-[var(--rf-warning)]"
              : "bg-[var(--rf-surface-low)] text-[var(--rf-on-surface-variant)]"
          }`}
        >
          {fogEnabled ? "Niebla: Activa" : "Niebla: Off"}
        </button>

        <div class="flex items-center gap-0.5 rounded-[var(--rf-r-pill)] bg-[var(--rf-surface-low)] p-0.5">
          <button
            type="button"
            onClick={() => (fogMode.value = "reveal")}
            class={`rounded-[var(--rf-r-pill)] px-2.5 py-1 font-bold cursor-pointer ${
              fogMode.value === "reveal"
                ? "bg-emerald-500/25 text-emerald-300"
                : "text-[var(--rf-on-surface-variant)]"
            }`}
          >
            Revelar
          </button>
          <button
            type="button"
            onClick={() => (fogMode.value = "hide")}
            class={`rounded-[var(--rf-r-pill)] px-2.5 py-1 font-bold cursor-pointer ${
              fogMode.value === "hide"
                ? "bg-red-500/25 text-red-300"
                : "text-[var(--rf-on-surface-variant)]"
            }`}
          >
            Cubrir
          </button>
        </div>

        <div class="flex items-center gap-0.5 rounded-[var(--rf-r-pill)] bg-[var(--rf-surface-low)] p-0.5">
          {(
            [
              ["rect", "Rect"],
              ["circle", "Círc"],
              ["polygon", "Polígono"],
            ] as const
          ).map(([id, label]) => (
            <button
              key={id}
              type="button"
              onClick={() => {
                fogShape.value = id;
                fogPolygonPoints.value = [];
              }}
              class={`rounded-[var(--rf-r-pill)] px-2 py-1 font-bold cursor-pointer ${
                fogShape.value === id
                  ? "bg-[var(--rf-secondary-container)] text-[var(--rf-on-secondary-container)]"
                  : "text-[var(--rf-on-surface-variant)]"
              }`}
            >
              {label}
            </button>
          ))}
        </div>

        <PillToggle
          label="Snap casilla"
          active={fogSnap.value}
          onClick={() => (fogSnap.value = !fogSnap.value)}
        />

        {polyPts.length > 0 && (
          <>
            <button
              type="button"
              disabled={polyPts.length < 3}
              onClick={() => {
                if (polyPts.length < 3) return;
                const pts = [...polyPts];
                fogPolygonPoints.value = [];
                sendIntent({
                  type: "UpdateSceneLayer",
                  sceneId,
                  patch: {
                    fog: {
                      enabled: true,
                      revealed: [
                        ...(scene?.system.fog?.revealed ?? []),
                        {
                          id: `fog-${Date.now().toString(36)}`,
                          kind: "polygon",
                          mode: fogMode.value,
                          points: pts,
                        },
                      ],
                    },
                  },
                });
              }}
              class="rounded-[var(--rf-r-pill)] bg-[var(--rf-primary)] px-2.5 py-1 font-bold text-[var(--rf-on-primary)] disabled:opacity-40 cursor-pointer"
            >
              Cerrar ({polyPts.length})
            </button>
            <button
              type="button"
              onClick={() => (fogPolygonPoints.value = [])}
              class="rounded-[var(--rf-r-pill)] bg-[var(--rf-surface-low)] px-2 py-1 font-bold cursor-pointer"
            >
              Cancelar
            </button>
          </>
        )}

        <span class="h-4 w-px bg-[var(--rf-outline-variant)]" />

        <ConfirmActionButton
          label="Revelar todo"
          danger={false}
          onConfirm={() => {
            const w = scene?.system.width ?? 4000;
            const h = scene?.system.height ?? 4000;
            sendIntent({
              type: "UpdateSceneLayer",
              sceneId,
              patch: {
                fog: {
                  enabled: true,
                  revealed: [{ id: "reveal-all", kind: "rect", mode: "reveal", x: 0, y: 0, w, h }],
                },
              },
            });
          }}
        />
        <ConfirmActionButton
          label="Cubrir todo"
          onConfirm={() =>
            sendIntent({
              type: "UpdateSceneLayer",
              sceneId,
              patch: { fog: { enabled: true, revealed: [] } },
            })
          }
        />
      </div>
    );
  }

  return null;
}
