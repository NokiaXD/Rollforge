import { isGmRole } from "@rollforge/protocol";
import {
  LuCrosshair,
  LuEye,
  LuGrid3X3,
  LuMaximize2,
  LuMinus,
  LuPlus,
  LuUserPlus,
} from "react-icons/lu";
import { getViewport } from "../canvas/currentViewport";
import { createTokenRequest } from "../net/socket";
import { currentUser } from "../state/auth";
import {
  cycleCenterOnMyToken,
  fitSceneToViewport,
  gmPlayerPreview,
  localShowGrid,
  resetViewportZoom,
  toggleGmPlayerPreview,
  toggleLocalShowGrid,
  viewportZoomPercent,
  zoomViewportBy,
} from "../state/canvasToolbar";
import { currentSceneId } from "../state/scene";
import { addToast } from "../state/toasts";

export function ViewControlsPopover({
  includeMobileActions = false,
  onClose,
}: {
  includeMobileActions?: boolean;
  onClose: () => void;
}) {
  const rawIsGM = isGmRole(currentUser.value?.role);
  const zoomPct = viewportZoomPercent.value;
  const gridOn = localShowGrid.value;
  const previewOn = gmPlayerPreview.value;

  return (
    <div class="rf-island-strong pointer-events-auto w-60 rounded-[var(--rf-r-lg)] p-2.5 text-xs text-[var(--rf-on-surface)] space-y-1.5">
      {/* Zoom controls row */}
      <div class="flex items-center justify-between gap-1 rounded-[var(--rf-r-pill)] bg-[var(--rf-surface-low)] p-1">
        <button
          type="button"
          title="Alejar zoom"
          onClick={() => zoomViewportBy(0.8)}
          class="grid h-7 w-8 place-items-center rounded-[var(--rf-r-pill)] hover:bg-[var(--rf-surface-high)] cursor-pointer"
        >
          <LuMinus className="h-3.5 w-3.5" aria-hidden="true" />
        </button>
        <button
          type="button"
          title="Restablecer zoom al 100%"
          onClick={resetViewportZoom}
          class="flex-1 rounded-[var(--rf-r-pill)] py-1 text-center font-mono text-xs font-extrabold hover:bg-[var(--rf-surface-high)] cursor-pointer tabular-nums"
        >
          {zoomPct}%
        </button>
        <button
          type="button"
          title="Acercar zoom"
          onClick={() => zoomViewportBy(1.25)}
          class="grid h-7 w-8 place-items-center rounded-[var(--rf-r-pill)] hover:bg-[var(--rf-surface-high)] cursor-pointer"
        >
          <LuPlus className="h-3.5 w-3.5" aria-hidden="true" />
        </button>
      </div>

      <button
        type="button"
        onClick={() => {
          fitSceneToViewport();
          onClose();
        }}
        class="flex w-full items-center gap-2.5 rounded-[var(--rf-r-md)] px-2.5 py-2 text-left font-semibold hover:bg-[var(--rf-surface-high)] cursor-pointer"
      >
        <LuMaximize2 className="h-4 w-4 text-[var(--rf-on-surface-variant)]" aria-hidden="true" />
        <span>Encuadrar mapa en pantalla</span>
      </button>

      <button
        type="button"
        onClick={() => {
          cycleCenterOnMyToken();
          onClose();
        }}
        class="flex w-full items-center gap-2.5 rounded-[var(--rf-r-md)] px-2.5 py-2 text-left font-semibold hover:bg-[var(--rf-surface-high)] cursor-pointer"
      >
        <LuCrosshair className="h-4 w-4 text-[var(--rf-on-surface-variant)]" aria-hidden="true" />
        <span>Centrar en mi token</span>
      </button>

      <button
        type="button"
        onClick={toggleLocalShowGrid}
        class="flex w-full items-center justify-between gap-2 rounded-[var(--rf-r-md)] px-2.5 py-2 text-left font-semibold hover:bg-[var(--rf-surface-high)] cursor-pointer"
      >
        <span class="flex items-center gap-2.5">
          <LuGrid3X3 className="h-4 w-4 text-[var(--rf-on-surface-variant)]" aria-hidden="true" />
          <span>Mostrar cuadrícula</span>
        </span>
        <span
          class={`rounded-[var(--rf-r-pill)] px-2 py-0.5 text-[10px] font-bold ${
            gridOn
              ? "bg-[var(--rf-primary-container)] text-[var(--rf-on-primary-container)]"
              : "bg-[var(--rf-surface-low)] text-[var(--rf-on-surface-variant)]"
          }`}
        >
          {gridOn ? "Sí" : "No"}
        </span>
      </button>

      {includeMobileActions && rawIsGM && (
        <>
          <div class="my-1 h-px bg-[var(--rf-outline-variant)]" />
          <button
            type="button"
            onClick={() => {
              toggleGmPlayerPreview();
              onClose();
            }}
            class="flex w-full items-center justify-between gap-2 rounded-[var(--rf-r-md)] px-2.5 py-2 text-left font-semibold hover:bg-[var(--rf-surface-high)] cursor-pointer"
          >
            <span class="flex items-center gap-2.5">
              <LuEye className="h-4 w-4 text-[var(--rf-warning)]" aria-hidden="true" />
              <span>Vista como jugador</span>
            </span>
            <span class="text-[10px] font-bold text-[var(--rf-warning)]">
              {previewOn ? "Activa" : "Off"}
            </span>
          </button>
          <button
            type="button"
            onClick={() => {
              const vp = getViewport();
              const x = vp ? Math.round(vp.center.x) : 200;
              const y = vp ? Math.round(vp.center.y) : 200;
              createTokenRequest(currentSceneId.value, x, y);
              addToast({ text: "Token creado en el centro", kind: "info" });
              onClose();
            }}
            class="flex w-full items-center gap-2.5 rounded-[var(--rf-r-md)] px-2.5 py-2 text-left font-semibold hover:bg-[var(--rf-surface-high)] cursor-pointer"
          >
            <LuUserPlus className="h-4 w-4 text-[var(--rf-primary)]" aria-hidden="true" />
            <span>Crear token en el centro</span>
          </button>
        </>
      )}
    </div>
  );
}
