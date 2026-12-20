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
    <div class="custom-scroll flex h-full flex-col overflow-y-auto bg-transparent p-3 text-xs">
      <div class="mb-3 flex items-center justify-between">
        <span class="font-semibold uppercase tracking-wider text-muted text-[11px]">
          Tokens en escena ({tokenList.length})
        </span>
        <button
          type="button"
          onClick={handleCreate}
          class="rounded bg-accent px-2 py-1 text-[11px] font-medium text-white hover:opacity-90 transition-opacity"
        >
          + Añadir
        </button>
      </div>

      {tokenList.length === 0 ? (
        <div class="flex flex-1 flex-col items-center justify-center p-6 text-center text-muted">
          <FaUserGroup className="mb-2 h-7 w-7 text-muted/60" aria-hidden="true" />
          <p class="font-medium">No hay tokens en esta escena</p>
          <p class="text-[11px] text-muted/70 mt-1">
            Haz clic en "+ Añadir" o haz clic derecho en el mapa.
          </p>
        </div>
      ) : (
        <div class="space-y-1.5">
          {tokenList.map((t) => {
            const lockUser = lockMap.get(t.id);
            const isSelected = selected.has(t.id);
            const label = t.name || t.id;
            return (
              <div
                key={t.id}
                onClick={(e) => selectToken(t.id, e.shiftKey)}
                class={`group flex cursor-pointer items-center justify-between gap-2 rounded-md border p-2 text-xs transition-colors ${
                  isSelected
                    ? "border-sky-400/60 bg-sky-500/10"
                    : "border-white/5 bg-black/20 hover:border-white/15"
                } ${t.hidden ? "opacity-65" : ""}`}
              >
                <div class="flex items-center gap-2 min-w-0">
                  {t.img ? (
                    <img
                      src={t.img}
                      alt={label}
                      class="h-7 w-7 shrink-0 rounded object-cover border border-white/10 bg-black/30"
                    />
                  ) : (
                    <div class="flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-white/10 font-bold text-white text-[11px]">
                      {t.name ? t.name.slice(0, 2).toUpperCase() : "TK"}
                    </div>
                  )}
                  <div class="min-w-0">
                    <div class="flex items-center gap-1.5">
                      <p class="font-medium text-white text-xs truncate">{label}</p>
                      {(t.w !== 1 || t.h !== 1) && (
                        <span class="shrink-0 rounded bg-white/10 px-1 text-[9px] font-mono text-muted">
                          {t.w}×{t.h}
                        </span>
                      )}
                      {t.hidden && (
                        <span
                          class="shrink-0 rounded bg-amber-500/20 px-1 text-[9px] text-amber-300"
                          title="Oculto a jugadores"
                        >
                          Oculto
                        </span>
                      )}
                    </div>
                    <p class="text-[10px] text-muted font-mono">
                      x: {Math.round(t.x)} · y: {Math.round(t.y)}
                      {t.conditions && t.conditions.length > 0
                        ? ` · ${t.conditions.length} est.`
                        : ""}
                    </p>
                  </div>
                </div>

                <div
                  class="flex items-center gap-1 shrink-0"
                  onClick={(e) => e.stopPropagation()}
                >
                  {lockUser && (
                    <span
                      class="inline-flex items-center gap-1 shrink-0 rounded bg-amber-500/20 px-1.5 py-0.5 text-[10px] font-semibold text-amber-300"
                      title={`Bloqueado por ${lockUser}`}
                    >
                      <FaLock className="h-2.5 w-2.5" aria-hidden="true" />
                    </span>
                  )}
                  <button
                    type="button"
                    title="Centrar cámara"
                    onClick={() => getViewport()?.moveCenter(t.x, t.y)}
                    class="rounded p-1 text-muted hover:bg-white/10 hover:text-white"
                  >
                    <LuCrosshair className="h-3.5 w-3.5" aria-hidden="true" />
                  </button>
                  <button
                    type="button"
                    title="Configurar token"
                    onClick={() => openTokenConfigModal({ sceneId: t.sceneId, tokenId: t.id })}
                    class="rounded p-1 text-muted hover:bg-white/10 hover:text-white"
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
                        class="rounded p-1 text-muted hover:bg-white/10 hover:text-white"
                      >
                        {t.hidden ? (
                          <LuEyeOff className="h-3.5 w-3.5 text-amber-300" aria-hidden="true" />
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
