import { tokens, locks } from "../../state/scene";
import { viewedScene } from "../../state/scenes";

/**
 * Lightweight floating metrics pill (replaces the old full-width footer bar so
 * the battlemap runs 100% edge-to-edge).
 */
export function StatusBar() {
  const scene = viewedScene.value;
  const gridSize = scene?.system.grid.size ?? 50;
  const tilesW = scene ? Math.round(scene.system.width / gridSize) : 80;
  const tilesH = scene ? Math.round(scene.system.height / gridSize) : 80;

  return (
    <div
      data-rf-shell="status-pill"
      class="rf-island pointer-events-none hidden lg:inline-flex items-center gap-2.5 rounded-[var(--rf-r-pill)] px-3 py-1.5 text-[10.5px] font-semibold text-[var(--rf-on-surface-variant)] tabular-nums"
    >
      <span>
        {tilesW}×{tilesH}
      </span>
      <span class="h-3 w-px bg-[var(--rf-outline-variant)]" />
      <span>
        <strong class="text-[var(--rf-on-surface)]">{tokens.value.size}</strong> tokens
      </span>
      {locks.value.size > 0 && (
        <>
          <span class="h-3 w-px bg-[var(--rf-outline-variant)]" />
          <span>
            <strong class="text-[var(--rf-warning)]">{locks.value.size}</strong> bloq.
          </span>
        </>
      )}
    </div>
  );
}
