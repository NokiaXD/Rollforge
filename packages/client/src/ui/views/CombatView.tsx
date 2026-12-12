import { useEffect } from "preact/hooks";
import { FaCaretLeft, FaCaretRight, FaDiceD20, FaPlay } from "react-icons/fa6";
import { LuX } from "react-icons/lu";
import { currentUser } from "../../state/auth";
import { currentSceneId, focusedTokenId, tokens } from "../../state/scene";
import {
  activeCombat,
  addSceneTokensToCombat,
  endCombat,
  initiativeFormula,
  nextRound,
  nextTurn,
  prevTurn,
  refreshCombats,
  removeCombatant,
  rollInitiative,
  setInitiative,
  startCombat,
} from "../../state/combat";

export function CombatView() {
  const isGM = currentUser.value?.role === "GM";
  const combat = activeCombat.value;

  useEffect(() => {
    void refreshCombats();
  }, []);

  if (!combat) {
    return (
      <div class="flex h-full flex-col gap-3 p-3 text-xs text-[#e7e9ee]">
        <div class="rounded-lg border border-white/10 bg-white/[0.03] p-4 text-center">
          <p class="text-muted mb-3">No hay ningún combate activo en esta escena.</p>
          {isGM && (
            <button
              type="button"
              onClick={() => startCombat(currentSceneId.value)}
              class="rounded bg-accent px-3 py-1.5 font-medium text-white hover:bg-accent/90 transition-colors"
            >
              Iniciar combate
            </button>
          )}
        </div>
      </div>
    );
  }

  const visibleCombatants = combat.system.combatants.filter((c) => isGM || !c.hidden);
  const currentTurnCombatant = combat.system.combatants[combat.system.turn] ?? null;

  const canEdit = (c: { tokenId?: string }) => {
    if (isGM) return true;
    const userId = currentUser.value?.id;
    if (!userId || !c.tokenId) return false;
    const tok = tokens.value.get(c.tokenId);
    if (!tok) return false;
    return tok.ownerId === userId;
  };

  return (
    <div class="flex h-full flex-col text-xs text-[#e7e9ee]">
      {/* Header: Round & Turn Controls */}
      <div class="flex flex-col gap-2 border-b border-white/10 p-3">
        <div class="flex items-center justify-between">
          <div class="flex items-center gap-2">
            <span class="rounded bg-accent/20 px-2 py-0.5 font-semibold text-accent">
              Ronda {combat.system.round}
            </span>
            <span class="text-muted">
              {visibleCombatants.length} combatientes
            </span>
          </div>
          {isGM && (
            <button
              type="button"
              onClick={() => endCombat(combat.id)}
              class="rounded border border-red-500/30 px-2 py-1 text-[11px] text-red-400 hover:bg-red-500/15 transition-colors"
            >
              Finalizar
            </button>
          )}
        </div>

        {isGM && (
          <>
            <div class="flex items-center gap-1.5">
              <button
                type="button"
                onClick={() => prevTurn(combat.id)}
                class="flex-1 inline-flex items-center justify-center gap-1 rounded border border-white/10 bg-white/5 px-2 py-1.5 hover:bg-white/10 transition-colors"
                title="Turno anterior"
              >
                <FaCaretLeft className="h-3 w-3" aria-hidden="true" /> Anterior
              </button>
              <button
                type="button"
                onClick={() => nextTurn(combat.id)}
                class="flex-1 inline-flex items-center justify-center gap-1 rounded bg-accent px-2 py-1.5 font-medium text-white hover:bg-accent/90 transition-colors"
                title="Siguiente turno"
              >
                Siguiente <FaCaretRight className="h-3 w-3" aria-hidden="true" />
              </button>
              <button
                type="button"
                onClick={() => nextRound(combat.id)}
                class="rounded border border-white/10 bg-white/5 px-2 py-1.5 hover:bg-white/10 transition-colors"
                title="Avanzar ronda"
              >
                +Ronda
              </button>
            </div>

            <div class="flex items-center gap-1.5">
              <input
                type="text"
                value={initiativeFormula.value}
                onInput={(e) => {
                  initiativeFormula.value = (e.target as HTMLInputElement).value;
                }}
                placeholder="1d20"
                class="w-20 rounded border border-white/10 bg-black/30 px-2 py-1 text-[11px] text-white outline-none focus:border-accent"
                title="Fórmula de iniciativa por defecto"
              />
              <button
                type="button"
                onClick={() =>
                  rollInitiative(
                    combat.id,
                    combat.system.combatants.map((c) => c.id),
                  )
                }
                class="flex-1 inline-flex items-center justify-center gap-1.5 rounded border border-white/10 bg-white/5 px-2 py-1 hover:bg-white/10 transition-colors"
              >
                <FaDiceD20 className="h-3 w-3" aria-hidden="true" /> Tirar todos
              </button>
              <button
                type="button"
                onClick={() => addSceneTokensToCombat(combat.id)}
                class="rounded border border-white/10 bg-white/5 px-2 py-1 hover:bg-white/10 transition-colors"
                title="Añadir todos los tokens de la escena"
              >
                + Tokens
              </button>
            </div>
          </>
        )}
      </div>

      {/* Combatant List */}
      <div class="flex-1 overflow-y-auto p-2 space-y-1">
        {visibleCombatants.length === 0 ? (
          <p class="p-4 text-center text-muted">
            Sin combatientes. {isGM ? 'Pulsa "+ Tokens" para añadir los tokens de la escena.' : ""}
          </p>
        ) : (
          visibleCombatants.map((c) => {
            const isCurrent = currentTurnCombatant?.id === c.id;
            const editable = canEdit(c);
            return (
              <div
                key={c.id}
                onClick={() => {
                  if (c.tokenId) focusedTokenId.value = c.tokenId;
                }}
                class={`flex items-center gap-2 rounded-lg border px-2.5 py-2 transition-colors ${
                  isCurrent
                    ? "border-accent bg-accent/15"
                    : "border-white/10 bg-white/[0.02] hover:bg-white/[0.05]"
                } ${c.hidden ? "opacity-60" : ""}`}
              >
                <div class="flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-white/10 text-[11px] font-bold overflow-hidden">
                  {c.img ? (
                    <img src={c.img} alt={c.name} class="h-full w-full object-cover" />
                  ) : (
                    c.name.slice(0, 2).toUpperCase()
                  )}
                </div>

                <div class="min-w-0 flex-1">
                  <div class="flex items-center gap-1.5">
                    {isCurrent && <FaPlay className="h-2.5 w-2.5 shrink-0 text-accent" aria-hidden="true" />}
                    <span class="truncate font-medium">{c.name}</span>
                    {c.hidden && <span class="text-[10px] text-muted">(Oculto)</span>}
                  </div>
                </div>

                <div class="flex items-center gap-1" onClick={(e) => e.stopPropagation()}>
                  {editable && (
                    <button
                      type="button"
                      onClick={() => rollInitiative(combat.id, [c.id])}
                      class="rounded p-1 text-muted hover:bg-white/10 hover:text-white"
                      title="Tirar iniciativa"
                    >
                      <FaDiceD20 className="h-3.5 w-3.5" aria-hidden="true" />
                    </button>
                  )}
                  <input
                    type="number"
                    disabled={!editable}
                    value={c.initiative ?? ""}
                    placeholder="—"
                    onChange={(e) => {
                      const raw = (e.target as HTMLInputElement).value.trim();
                      const val = raw === "" ? null : Number(raw);
                      if (val === null || Number.isFinite(val)) {
                        setInitiative(combat.id, c.id, val);
                      }
                    }}
                    class="w-12 rounded border border-white/10 bg-black/30 px-1.5 py-0.5 text-center text-xs text-white outline-none focus:border-accent disabled:opacity-60"
                  />
                  {isGM && (
                    <button
                      type="button"
                      onClick={() => removeCombatant(combat.id, c.id)}
                      class="rounded p-1 text-muted hover:bg-red-500/20 hover:text-red-400"
                      title="Quitar del combate"
                    >
                      <LuX className="h-3.5 w-3.5" aria-hidden="true" />
                    </button>
                  )}
                </div>
              </div>
            );
          })
        )}
      </div>
    </div>
  );
}
