import { randomUUID } from "node:crypto";
import type { Server as SocketIOServer, Socket } from "socket.io";
import {
  tickEffectDuration,
  type ActiveEffectSystem,
  type Combatant,
  type CombatDoc,
  type CombatSystem,
  type CombatTurnPayload,
  type Intent,
  type PostInitiativeRollPayload,
  type PreInitiativeRollPayload,
} from "@rollforge/protocol";
import type { HooksEngine } from "@rollforge/extension-api";
import type { DocumentStore } from "../db/documentStore";
import { saveDocumentWithHooks, updateDocumentWithHooks } from "../db/documentOperations";
import type { ChatStore } from "../db/chatStore";
import type { SceneState } from "./sceneState";
import { rollDice } from "../dice/adapter";
import { authorize } from "../security/authorize";

export interface CombatHandlerDeps {
  io: SocketIOServer;
  socket: Socket;
  userId: string;
  username: string;
  isGM: boolean;
  state: SceneState;
  documents: DocumentStore | null;
  chatStore: ChatStore | null;
  hooks?: HooksEngine | undefined;
}

export function sortCombatants(combatants: Combatant[]): Combatant[] {
  return [...combatants].sort((a, b) => {
    if (a.initiative === null && b.initiative === null) return 0;
    if (a.initiative === null) return 1;
    if (b.initiative === null) return -1;
    return b.initiative - a.initiative;
  });
}

function canEditCombatant(
  userId: string,
  isGM: boolean,
  combatant: Combatant,
  state: SceneState,
  documents: DocumentStore,
): boolean {
  if (isGM) return true;
  if (combatant.tokenId) {
    const token = state.getToken(combatant.tokenId);
    if (token) {
      const level = token.ownership[userId] ?? token.ownership.default ?? "NONE";
      if (level === "OWNER") return true;
    }
  }
  if (combatant.actorId) {
    const actor = documents.getById(combatant.actorId);
    if (actor && authorize(userId, "EditDocument", actor, false, (pid) => documents.getById(pid))) {
      return true;
    }
  }
  return false;
}

async function tickEffectsForParents(
  parentIds: string[],
  unit: "turn" | "round",
  deps: CombatHandlerDeps,
): Promise<void> {
  const { documents, state, hooks, io, userId } = deps;
  if (!documents || parentIds.length === 0) return;
  const seen = new Set<string>();
  for (const parentId of parentIds) {
    if (!parentId || seen.has(parentId)) continue;
    seen.add(parentId);
    const effects = documents.getByParent<ActiveEffectSystem>(parentId, "ActiveEffect");
    for (const effect of effects) {
      const ticked = tickEffectDuration(effect, unit);
      if (!ticked) continue;
      await updateDocumentWithHooks<ActiveEffectSystem>(
        ticked.effect,
        effect._rev,
        effect,
        { store: documents, sceneState: state, hooks, io, changedBy: { kind: "user", userId } },
      );
    }
  }
}

export async function handleCombatIntent(intent: Intent, deps: CombatHandlerDeps): Promise<boolean> {
  const { io, socket, userId, username, isGM, state, documents, chatStore, hooks } = deps;

  switch (intent.type) {
    case "StartCombat": {
      if (!isGM) {
        socket.emit("intentRejected", { intent, reason: "forbidden" });
        return true;
      }
      if (!documents) {
        socket.emit("intentRejected", { intent, reason: "not-found" });
        return true;
      }
      const existing = documents
        .getByType<CombatSystem>("Combat")
        .find((c) => c.system.sceneId === intent.sceneId && c.system.active);
      if (existing) return true;

      const id = intent.combatId && intent.combatId.trim() ? intent.combatId.trim() : `combat-${randomUUID()}`;
      await saveDocumentWithHooks<CombatSystem>(
        {
          id,
          type: "Combat",
          name: "Combate",
          system: {
            sceneId: intent.sceneId,
            round: 1,
            turn: 0,
            active: true,
            combatants: [],
          },
          flags: {},
          ownership: { default: "OBSERVER" },
        },
        {
          store: documents,
          sceneState: state,
          hooks,
          io,
          changedBy: { kind: "user", userId },
        },
      );
      return true;
    }

    case "EndCombat": {
      if (!isGM) {
        socket.emit("intentRejected", { intent, reason: "forbidden" });
        return true;
      }
      const doc = documents?.getById<CombatSystem>(intent.combatId);
      if (!doc || doc.type !== "Combat") {
        socket.emit("intentRejected", { intent, reason: "not-found" });
        return true;
      }
      const updatedDoc: CombatDoc = {
        ...doc,
        system: { ...doc.system, active: false },
      };
      const saved = await updateDocumentWithHooks<CombatSystem>(updatedDoc, doc._rev, doc, {
        store: documents!,
        sceneState: state,
        hooks,
        io,
        changedBy: { kind: "user", userId },
      });
      if (hooks) {
        const payload: CombatTurnPayload = {
          combat: saved,
          combatant: null,
          round: saved.system.round,
          turn: saved.system.turn,
        };
        await hooks.emit("onCombatEnd", payload);
      }
      return true;
    }

    case "AddCombatant": {
      if (!isGM) {
        socket.emit("intentRejected", { intent, reason: "forbidden" });
        return true;
      }
      const doc = documents?.getById<CombatSystem>(intent.combatId);
      if (!doc || doc.type !== "Combat") {
        socket.emit("intentRejected", { intent, reason: "not-found" });
        return true;
      }
      if (intent.tokenId && doc.system.combatants.some((c) => c.tokenId === intent.tokenId)) {
        return true;
      }
      const combatant: Combatant = {
        id: `c-${randomUUID()}`,
        name: intent.name.trim() || "Combatiente",
        initiative: intent.initiative ?? null,
        ...(intent.tokenId !== undefined ? { tokenId: intent.tokenId } : {}),
        ...(intent.actorId !== undefined ? { actorId: intent.actorId } : {}),
        ...(intent.img !== undefined ? { img: intent.img } : {}),
        ...(intent.hidden !== undefined ? { hidden: intent.hidden } : {}),
      };
      const combatants = sortCombatants([...doc.system.combatants, combatant]);
      await updateDocumentWithHooks<CombatSystem>(
        { ...doc, system: { ...doc.system, combatants } },
        doc._rev,
        doc,
        { store: documents!, sceneState: state, hooks, io, changedBy: { kind: "user", userId } },
      );
      return true;
    }

    case "RemoveCombatant": {
      if (!isGM) {
        socket.emit("intentRejected", { intent, reason: "forbidden" });
        return true;
      }
      const doc = documents?.getById<CombatSystem>(intent.combatId);
      if (!doc || doc.type !== "Combat") {
        socket.emit("intentRejected", { intent, reason: "not-found" });
        return true;
      }
      const combatants = doc.system.combatants.filter((c) => c.id !== intent.combatantId);
      const turn = combatants.length === 0 ? 0 : Math.min(doc.system.turn, combatants.length - 1);
      await updateDocumentWithHooks<CombatSystem>(
        { ...doc, system: { ...doc.system, combatants, turn } },
        doc._rev,
        doc,
        { store: documents!, sceneState: state, hooks, io, changedBy: { kind: "user", userId } },
      );
      return true;
    }

    case "SetInitiative": {
      const doc = documents?.getById<CombatSystem>(intent.combatId);
      if (!doc || doc.type !== "Combat") {
        socket.emit("intentRejected", { intent, reason: "not-found" });
        return true;
      }
      const target = doc.system.combatants.find((c) => c.id === intent.combatantId);
      if (!target) {
        socket.emit("intentRejected", { intent, reason: "not-found" });
        return true;
      }
      if (!canEditCombatant(userId, isGM, target, state, documents!)) {
        socket.emit("intentRejected", { intent, reason: "forbidden" });
        return true;
      }
      if (intent.initiative !== null && (typeof intent.initiative !== "number" || !Number.isFinite(intent.initiative))) {
        socket.emit("intentRejected", { intent, reason: "invalid" });
        return true;
      }
      const nextCombatants = sortCombatants(
        doc.system.combatants.map((c) =>
          c.id === intent.combatantId ? { ...c, initiative: intent.initiative } : c,
        ),
      );
      await updateDocumentWithHooks<CombatSystem>(
        { ...doc, system: { ...doc.system, combatants: nextCombatants } },
        doc._rev,
        doc,
        { store: documents!, sceneState: state, hooks, io, changedBy: { kind: "user", userId } },
      );
      return true;
    }

    case "RollInitiative": {
      const doc = documents?.getById<CombatSystem>(intent.combatId);
      if (!doc || doc.type !== "Combat") {
        socket.emit("intentRejected", { intent, reason: "not-found" });
        return true;
      }
      const baseFormula = intent.formula?.trim() || "1d20";
      const ids = new Set(intent.combatantIds);
      const targets = doc.system.combatants.filter((c) => ids.has(c.id));
      if (targets.length === 0) return true;

      let anyAllowed = false;
      const updatedMap = new Map<string, number>();

      for (const c of targets) {
        if (!canEditCombatant(userId, isGM, c, state, documents!)) continue;
        anyAllowed = true;
        let formula = baseFormula;
        let modifier = 0;

        if (hooks) {
          const prePayload: PreInitiativeRollPayload = {
            combat: doc,
            combatant: c,
            formula,
            modifier,
            userId,
          };
          const filtered = await hooks.runFilter("preInitiativeRoll", prePayload);
          if (filtered === null) continue;
          formula = filtered.formula;
          modifier = filtered.modifier;
        }

        const notation = modifier === 0 ? formula : `${formula}${modifier >= 0 ? "+" : ""}${modifier}`;
        let result;
        try {
          result = rollDice(notation);
        } catch {
          socket.emit("intentRejected", { intent, reason: "bad-notation" });
          return true;
        }
        updatedMap.set(c.id, result.total);

        if (hooks) {
          const postPayload: PostInitiativeRollPayload = {
            combat: doc,
            combatant: { ...c, initiative: result.total },
            formula: notation,
            total: result.total,
            userId,
          };
          await hooks.emit("postInitiativeRoll", postPayload);
        }

        if (chatStore && !c.hidden) {
          const msg = chatStore.append({
            userId,
            username,
            role: isGM ? "GM" : "Player",
            kind: "roll",
            text: `Iniciativa (${c.name}): ${notation}`,
            rolls: result.rolls,
            result,
          });
          io.to("world").emit("chatMessage", { type: "ChatMessage", ...msg });
        }
      }

      if (!anyAllowed) {
        socket.emit("intentRejected", { intent, reason: "forbidden" });
        return true;
      }

      const nextCombatants = sortCombatants(
        doc.system.combatants.map((c) => {
          const rolled = updatedMap.get(c.id);
          return rolled !== undefined ? { ...c, initiative: rolled } : c;
        }),
      );
      await updateDocumentWithHooks<CombatSystem>(
        { ...doc, system: { ...doc.system, combatants: nextCombatants } },
        doc._rev,
        doc,
        { store: documents!, sceneState: state, hooks, io, changedBy: { kind: "user", userId } },
      );
      return true;
    }

    case "NextTurn": {
      if (!isGM) {
        socket.emit("intentRejected", { intent, reason: "forbidden" });
        return true;
      }
      const doc = documents?.getById<CombatSystem>(intent.combatId);
      if (!doc || doc.type !== "Combat") {
        socket.emit("intentRejected", { intent, reason: "not-found" });
        return true;
      }
      if (!doc.system.active || doc.system.combatants.length === 0) return true;

      const oldRound = doc.system.round;
      const oldTurn = doc.system.turn;
      const wrapped = oldTurn + 1 >= doc.system.combatants.length;
      const nextTurn = wrapped ? 0 : oldTurn + 1;
      const nextRound = wrapped ? oldRound + 1 : oldRound;

      const saved = await updateDocumentWithHooks<CombatSystem>(
        { ...doc, system: { ...doc.system, round: nextRound, turn: nextTurn } },
        doc._rev,
        doc,
        { store: documents!, sceneState: state, hooks, io, changedBy: { kind: "user", userId } },
      );
      const endingCombatant = saved.system.combatants[oldTurn] ?? null;
      const turnParents = [
        ...(endingCombatant?.actorId ? [endingCombatant.actorId] : []),
        ...(endingCombatant?.tokenId ? [endingCombatant.tokenId] : []),
      ];
      await tickEffectsForParents(turnParents, "turn", deps);
      if (wrapped) {
        const allParents = saved.system.combatants.flatMap((c) => [
          ...(c.actorId ? [c.actorId] : []),
          ...(c.tokenId ? [c.tokenId] : []),
        ]);
        await tickEffectsForParents(allParents, "round", deps);
      }
      if (hooks) {
        if (wrapped) {
          await hooks.emit("onRoundEnd", {
            combat: saved,
            combatant: endingCombatant,
            round: oldRound,
            turn: oldTurn,
          } satisfies CombatTurnPayload);
        }
        await hooks.emit("onTurnStart", {
          combat: saved,
          combatant: saved.system.combatants[nextTurn] ?? null,
          round: nextRound,
          turn: nextTurn,
        } satisfies CombatTurnPayload);
      }
      return true;
    }

    case "PrevTurn": {
      if (!isGM) {
        socket.emit("intentRejected", { intent, reason: "forbidden" });
        return true;
      }
      const doc = documents?.getById<CombatSystem>(intent.combatId);
      if (!doc || doc.type !== "Combat") {
        socket.emit("intentRejected", { intent, reason: "not-found" });
        return true;
      }
      if (!doc.system.active || doc.system.combatants.length === 0) return true;

      let prevTurn = doc.system.turn - 1;
      let prevRound = doc.system.round;
      if (prevTurn < 0) {
        if (prevRound > 1) {
          prevRound -= 1;
          prevTurn = doc.system.combatants.length - 1;
        } else {
          prevTurn = 0;
        }
      }

      const saved = await updateDocumentWithHooks<CombatSystem>(
        { ...doc, system: { ...doc.system, round: prevRound, turn: prevTurn } },
        doc._rev,
        doc,
        { store: documents!, sceneState: state, hooks, io, changedBy: { kind: "user", userId } },
      );
      if (hooks) {
        await hooks.emit("onTurnStart", {
          combat: saved,
          combatant: saved.system.combatants[prevTurn] ?? null,
          round: prevRound,
          turn: prevTurn,
        } satisfies CombatTurnPayload);
      }
      return true;
    }

    case "NextRound": {
      if (!isGM) {
        socket.emit("intentRejected", { intent, reason: "forbidden" });
        return true;
      }
      const doc = documents?.getById<CombatSystem>(intent.combatId);
      if (!doc || doc.type !== "Combat") {
        socket.emit("intentRejected", { intent, reason: "not-found" });
        return true;
      }
      if (!doc.system.active) return true;

      const oldRound = doc.system.round;
      const oldTurn = doc.system.turn;
      const nextRound = oldRound + 1;
      const nextTurn = 0;

      const saved = await updateDocumentWithHooks<CombatSystem>(
        { ...doc, system: { ...doc.system, round: nextRound, turn: nextTurn } },
        doc._rev,
        doc,
        { store: documents!, sceneState: state, hooks, io, changedBy: { kind: "user", userId } },
      );
      const allParents = saved.system.combatants.flatMap((c) => [
        ...(c.actorId ? [c.actorId] : []),
        ...(c.tokenId ? [c.tokenId] : []),
      ]);
      await tickEffectsForParents(allParents, "round", deps);
      if (hooks) {
        await hooks.emit("onRoundEnd", {
          combat: saved,
          combatant: saved.system.combatants[oldTurn] ?? null,
          round: oldRound,
          turn: oldTurn,
        } satisfies CombatTurnPayload);
        await hooks.emit("onTurnStart", {
          combat: saved,
          combatant: saved.system.combatants[0] ?? null,
          round: nextRound,
          turn: nextTurn,
        } satisfies CombatTurnPayload);
      }
      return true;
    }

    default:
      return false;
  }
}
