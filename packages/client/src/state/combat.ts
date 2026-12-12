import { computed, signal } from "@preact/signals";
import type { CombatDoc } from "@rollforge/protocol";
import { documents, fetchDocuments } from "./documents";
import { currentSceneId, tokens } from "./scene";
import { sendIntent } from "../net/socket";

export const initiativeFormula = signal<string>("1d20");

export const activeCombat = computed<CombatDoc | null>(() => {
  const sceneId = currentSceneId.value;
  for (const doc of documents.value.values()) {
    if (doc.type === "Combat") {
      const combat = doc as CombatDoc;
      if (combat.system.sceneId === sceneId && combat.system.active) {
        return combat;
      }
    }
  }
  return null;
});

export const activeCombatTokenId = computed<string | null>(() => {
  const combat = activeCombat.value;
  if (!combat || !combat.system.active) return null;
  const current = combat.system.combatants[combat.system.turn];
  return current?.tokenId ?? null;
});

export async function refreshCombats(): Promise<void> {
  await fetchDocuments("Combat");
}

export function startCombat(sceneId: string = currentSceneId.value): void {
  sendIntent({ type: "StartCombat", sceneId });
}

export function endCombat(combatId: string): void {
  sendIntent({ type: "EndCombat", combatId });
}

export function addSceneTokensToCombat(combatId: string): void {
  for (const t of tokens.value.values()) {
    if (t.sceneId !== currentSceneId.value) continue;
    sendIntent({
      type: "AddCombatant",
      combatId,
      tokenId: t.id,
      name: t.name ?? t.id,
      ...(t.actorId !== undefined ? { actorId: t.actorId } : {}),
      ...(t.img !== undefined ? { img: t.img } : {}),
      ...(t.hidden !== undefined ? { hidden: t.hidden } : {}),
    });
  }
}

export function addTokenToCombat(combatId: string, tokenId: string): void {
  const t = tokens.value.get(tokenId);
  if (!t) return;
  sendIntent({
    type: "AddCombatant",
    combatId,
    tokenId: t.id,
    name: t.name ?? t.id,
    ...(t.actorId !== undefined ? { actorId: t.actorId } : {}),
    ...(t.img !== undefined ? { img: t.img } : {}),
    ...(t.hidden !== undefined ? { hidden: t.hidden } : {}),
  });
}

export function removeCombatant(combatId: string, combatantId: string): void {
  sendIntent({ type: "RemoveCombatant", combatId, combatantId });
}

export function setInitiative(combatId: string, combatantId: string, initiative: number | null): void {
  sendIntent({ type: "SetInitiative", combatId, combatantId, initiative });
}

export function rollInitiative(combatId: string, combatantIds: string[], formula = initiativeFormula.value): void {
  if (combatantIds.length === 0) return;
  sendIntent({ type: "RollInitiative", combatId, combatantIds, formula });
}

export function nextTurn(combatId: string): void {
  sendIntent({ type: "NextTurn", combatId });
}

export function prevTurn(combatId: string): void {
  sendIntent({ type: "PrevTurn", combatId });
}

export function nextRound(combatId: string): void {
  sendIntent({ type: "NextRound", combatId });
}
