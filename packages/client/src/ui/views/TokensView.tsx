import { FaLock, FaUserGroup } from "react-icons/fa6";
import { LuCrosshair, LuEye, LuEyeOff, LuSettings2, LuTrash2 } from "react-icons/lu";
import {
  tokens,
  locks,
  currentSceneId,
  selectedTokenIds,
  selectToken,
} from "../../state/scene";
import { currentUser } from "../../state/auth";
import { openTokenConfigModal } from "../../state/ui";
import { getViewport } from "../../canvas/currentViewport";
import {
  createTokenRequest,
  deleteTokenRequest,
  updateTokenRequest,
} from "../../net/socket";

export function TokensView() {
  const tokenList = [...tokens.value.values()];
  const lockMap = locks.value;
  const selected = selectedTokenIds.value;
  const isGM = currentUser.value?.role === "GM";

  const handleCreate = () => {
    const vp = getViewport();
    const x = vp ? Math.round(vp.center.x) : 200;
    const y = vp ? Math.round(vp.center.y) : 200;
    createTokenRequest(currentSceneId.value, x, y);
  };

  return (
    <div class="custom-scroll flex h-full flex-col overflow-y-auto bg-transparent px-3 pb-3 pt-1 text-xs">
      <div class="mb-2.5 flex items-center justify-between px-1">
        <span class="font-bold uppercase tracking-wider text-[var(--rf-on-surface-variant)] text-[10.5px]">
          En escena ({tokenList.length})
        </span>
        <button
          type="button"
          onClick={handleCreate}
          class="rounded-[var(--rf-r-pill)] bg-[var(--rf-primary)] px-3 py-1 text-[11px] font-bold text-[var(--rf-on-primary)] hover:brightness-105 transition-all cursor-pointer"
        >
          + Añadir
        </button>
      </div>

      {tokenList.length === 0 ? (
        <div class="flex flex-1 flex-col items-center justify-center p-6 text-center text-[var(--rf-on-surface-variant)]">
          <FaUserGroup className="mb-2 h-7 w-7 opacity-45" aria-hidden="true" />
          <p class="font-bold text-[var(--rf-on-surface)]">No hay tokens en esta escena</p>
          <p class="text-[11px] opacity-80 mt-1">
            Pulsa "+ Añadir" o haz clic derecho en el mapa.
          </p>
        </div>
      ) : (
        <div class="space-y-2">
          {tokenList.map((t) => {
            const lockUser = lockMap.get(t.id);
            const isSelected = selected.has(t.id);
            const label = t.name || t.id;
            return (
              <div
                key={t.id}
                onClick={(e) => selectToken(t.id, e.shiftKey)}
                class={`rf-tonal-card group flex cursor-pointer items-center justify-between gap-2 p-2.5 text-xs ${
                  isSelected ? "rf-tonal-card-active" : ""
                } ${t.hidden ? "opacity-65" : ""}`}
              >
                <div class="flex items-center gap-2.5 min-w-0">
                  {t.img ? (
                    <img
                      src={t.img}
                      alt={label}
                      class="h-9 w-9 shrink-0 rounded-[var(--rf-r-sm)] object-cover bg-[var(--rf-surface-low)]"
                    />
                  ) : (
                    <div
                      class={`flex h-9 w-9 shrink-0 items-center justify-center rounded-[var(--rf-r-sm)] font-bold text-xs ${
                        isSelected
                          ? "bg-[var(--rf-primary)] text-[var(--rf-on-primary)]"
                          : "bg-[var(--rf-surface-low)] text-[var(--rf-primary)]"
                      }`}
                    >
                      {t.name ? t.name.slice(0, 2).toUpperCase() : "TK"}
                    </div>
                  )}
                  <div class="min-w-0">
                    <div class="flex items-center gap-1.5">
                      <p class="font-bold text-xs truncate">{label}</p>
                      {(t.w !== 1 || t.h !== 1) && (
                        <span class="shrink-0 rounded-[var(--rf-r-pill)] bg-[var(--rf-surface-low)] px-1.5 text-[9px] font-mono text-[var(--rf-on-surface-variant)]">
                          {t.w}×{t.h}
                        </span>
                      )}
                      {t.hidden && (
                        <span
                          class="shrink-0 rounded-[var(--rf-r-pill)] bg-[color-mix(in_srgb,var(--rf-warning)_20%,transparent)] px-1.5 text-[9px] font-bold text-[var(--rf-warning)]"
                          title="Oculto a jugadores"
                        >
                          Oculto
                        </span>
                      )}
                    </div>
                    <p
                      class={`text-[10.5px] font-mono tabular-nums ${
                        isSelected
                          ? "text-[var(--rf-on-primary-container)]/75"
                          : "text-[var(--rf-on-surface-variant)]"
                      }`}
                    >
                      x: {Math.round(t.x)} · y: {Math.round(t.y)}
                      {t.conditions && t.conditions.length > 0
                        ? ` · ${t.conditions.length} est.`
                        : ""}
                    </p>
                  </div>
                </div>

                <div
                  class="flex items-center gap-0.5 shrink-0"
                  onClick={(e) => e.stopPropagation()}
                >
                  {lockUser && (
                    <span
                      class="inline-flex items-center gap-1 shrink-0 rounded-[var(--rf-r-pill)] bg-[color-mix(in_srgb,var(--rf-warning)_20%,transparent)] px-1.5 py-0.5 text-[10px] font-semibold text-[var(--rf-warning)]"
                      title={`Bloqueado por ${lockUser}`}
                    >
                      <FaLock className="h-2.5 w-2.5" aria-hidden="true" />
                    </span>
                  )}
                  <button
                    type="button"
                    title="Centrar cámara"
                    onClick={() => getViewport()?.moveCenter(t.x, t.y)}
                    class="rf-icon-btn grid h-7 w-7 place-items-center cursor-pointer"
                  >
                    <LuCrosshair className="h-3.5 w-3.5" aria-hidden="true" />
                  </button>
                  <button
                    type="button"
                    title="Configurar token"
                    onClick={() => openTokenConfigModal({ sceneId: t.sceneId, tokenId: t.id })}
                    class="rf-icon-btn grid h-7 w-7 place-items-center cursor-pointer"
                  >
                    <LuSettings2 className="h-3.5 w-3.5" aria-hidden="true" />
                  </button>
                  {isGM && (
                    <>
                      <button
                        type="button"
                        title={t.hidden ? "Mostrar a jugadores" : "Ocultar a jugadores"}
                        onClick={() =>
                          updateTokenRequest(t.sceneId, t.id, { hidden: !t.hidden })
                        }
                        class="rf-icon-btn grid h-7 w-7 place-items-center cursor-pointer"
                      >
                        {t.hidden ? (
                          <LuEyeOff className="h-3.5 w-3.5 text-[var(--rf-warning)]" aria-hidden="true" />
                        ) : (
                          <LuEye className="h-3.5 w-3.5" aria-hidden="true" />
                        )}
                      </button>
                      <button
                        type="button"
                        title="Eliminar token"
                        onClick={() => {
                          if (window.confirm(`¿Eliminar token ${label}?`)) {
                            deleteTokenRequest(t.sceneId, t.id);
                          }
                        }}
                        class="rounded p-1 text-muted hover:bg-red-500/20 hover:text-red-300"
                      >
                        <LuTrash2 className="h-3.5 w-3.5" aria-hidden="true" />
                      </button>
                    </>
                  )}
                </div>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}
