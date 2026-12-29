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
      <div class="flex h-full flex-col gap-3 px-3 pb-3 pt-1 text-xs text-[var(--rf-on-surface)]">
        <div class="rf-tonal-card p-5 text-center">
          <p class="mb-3 text-[var(--rf-on-surface-variant)]">
            No hay ningún combate activo en esta escena.
          </p>
          {isGM && (
            <button
              type="button"
              onClick={() => startCombat(currentSceneId.value)}
              class="rounded-[var(--rf-r-pill)] bg-[var(--rf-primary)] px-4 py-2 font-bold text-[var(--rf-on-primary)] hover:brightness-105 transition-all cursor-pointer"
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
    const level = tok.ownership?.[userId] ?? tok.ownership?.default ?? "NONE";
    return level === "OWNER";
  };

  return (
    <div class="flex h-full flex-col text-xs text-[var(--rf-on-surface)]">
      {/* Header: Round & Turn Controls */}
      <div class="flex flex-col gap-2.5 px-3 pb-3 pt-1">
        <div class="flex items-center justify-between">
          <div class="flex items-center gap-2">
            <span class="rounded-[var(--rf-r-pill)] bg-[var(--rf-secondary-container)] px-2.5 py-1 text-[11px] font-bold text-[var(--rf-on-secondary-container)]">
              Asalto {combat.system.round}
            </span>
            <span class="text-[var(--rf-on-surface-variant)]">
              {visibleCombatants.length} combatientes
            </span>
          </div>
          {isGM && (
            <button
              type="button"
              onClick={() => endCombat(combat.id)}
              class="rounded-[var(--rf-r-pill)] bg-[var(--rf-error-container)] px-2.5 py-1 text-[10.5px] font-bold text-[var(--rf-on-error-container)] hover:brightness-110 transition-all cursor-pointer"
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
                class="flex-1 inline-flex h-9 items-center justify-center gap-1 rounded-[var(--rf-r-pill)] bg-[var(--rf-surface-high)] px-2 font-bold hover:bg-[var(--rf-surface-highest)] transition-colors cursor-pointer"
                title="Turno anterior"
              >
                <FaCaretLeft className="h-3 w-3" aria-hidden="true" /> Ant.
              </button>
              <button
                type="button"
                onClick={() => nextTurn(combat.id)}
                class="flex-1 inline-flex h-9 items-center justify-center gap-1 rounded-[var(--rf-r-pill)] bg-[var(--rf-primary)] px-2 font-bold text-[var(--rf-on-primary)] hover:brightness-105 transition-all cursor-pointer"
                title="Siguiente turno"
              >
                Siguiente <FaCaretRight className="h-3 w-3" aria-hidden="true" />
              </button>
              <button
                type="button"
                onClick={() => nextRound(combat.id)}
                class="h-9 rounded-[var(--rf-r-pill)] bg-[var(--rf-surface-high)] px-3 font-bold hover:bg-[var(--rf-surface-highest)] transition-colors cursor-pointer"
                title="Avanzar ronda"
              >
                +R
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
                class="h-8 w-20 rounded-[var(--rf-r-pill)] border border-[var(--rf-outline-variant)] bg-[var(--rf-surface-high)] px-2.5 text-center font-mono text-[11px] text-[var(--rf-on-surface)] outline-none focus:border-[var(--rf-primary)]"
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
                class="flex-1 inline-flex h-8 items-center justify-center gap-1.5 rounded-[var(--rf-r-pill)] bg-[var(--rf-surface-high)] px-2 font-bold hover:bg-[var(--rf-surface-highest)] transition-colors cursor-pointer"
              >
                <FaDiceD20 className="h-3 w-3" aria-hidden="true" /> Tirar todos
              </button>
              <button
                type="button"
                onClick={() => addSceneTokensToCombat(combat.id)}
                class="h-8 rounded-[var(--rf-r-pill)] bg-[var(--rf-surface-high)] px-2.5 font-bold hover:bg-[var(--rf-surface-highest)] transition-colors cursor-pointer"
                title="Añadir todos los tokens de la escena"
              >
                + Tokens
              </button>
            </div>
          </>
        )}
      </div>

      {/* Combatant List */}
      <div class="flex-1 overflow-y-auto px-3 pb-3 space-y-2">
        {visibleCombatants.length === 0 ? (
          <p class="p-4 text-center text-[var(--rf-on-surface-variant)]">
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
                class={`rf-tonal-card flex cursor-pointer items-center gap-2.5 px-3 py-2.5 ${
                  isCurrent ? "rf-tonal-card-active" : ""
                } ${c.hidden ? "opacity-65" : ""}`}
              >
                <div
                  class={`flex h-9 w-9 shrink-0 items-center justify-center overflow-hidden rounded-[var(--rf-r-sm)] font-bold text-xs ${
                    isCurrent
                      ? "bg-[var(--rf-primary)] text-[var(--rf-on-primary)]"
                      : "bg-[var(--rf-surface-low)] text-[var(--rf-primary)]"
                  }`}
                >
                  {c.img ? (
                    <img src={c.img} alt={c.name} class="h-full w-full object-cover" />
                  ) : (
                    c.name.slice(0, 2).toUpperCase()
                  )}
                </div>

                <div class="min-w-0 flex-1">
                  <div class="flex items-center gap-1.5">
                    {isCurrent && <FaPlay className="h-2.5 w-2.5 shrink-0" aria-hidden="true" />}
                    <span class="truncate font-bold">{c.name}</span>
                  </div>
                  {c.hidden && (
                    <span class="text-[10px] opacity-75">Oculto a jugadores</span>
                  )}
                </div>

                <div class="flex items-center gap-1" onClick={(e) => e.stopPropagation()}>
                  {editable && (
                    <button
                      type="button"
                      onClick={() => rollInitiative(combat.id, [c.id])}
                      class="rf-icon-btn grid h-7 w-7 place-items-center cursor-pointer"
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
                    class="h-7 w-12 rounded-[var(--rf-r-sm)] bg-[var(--rf-surface-low)] px-1.5 text-center font-mono text-xs font-bold text-[var(--rf-on-surface)] outline-none focus:ring-1 focus:ring-[var(--rf-primary)] disabled:opacity-60 tabular-nums"
                  />
                  {isGM && (
                    <button
                      type="button"
                      onClick={() => removeCombatant(combat.id, c.id)}
                      class="rf-icon-btn grid h-7 w-7 place-items-center cursor-pointer hover:text-[var(--rf-error)]"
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
