import fs from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import type { Document, PreInitiativeRollPayload } from "@rollforge/protocol";
import type { RpcHandlerCtx, ServerExtensionAPI } from "@rollforge/extension-api/server";
import { CORE_CYBERWARE, CORE_SKILLS } from "./shared/coreDefaults";
import {
  CPR_ACTOR_TYPES,
  createDefaultActorSystem,
  createDefaultItemSystem,
  type CprActorCommonSystem,
  type CprActorType,
  type CprArmorSystem,
  type CprBlackIceSystem,
  type CprCyberwareSystem,
  type CprInstalledItems,
  type CprItemType,
  type CprLedger,
  type CprTransaction,
} from "./shared/datamodels";
import {
  applyDerivedToActorSystem,
  computeDerivedActorData,
  type CprDerivedComputation,
} from "./shared/derived";
import {
  calculateDamageApplication,
  evaluateCprD10Roll,
  extractDiceValues,
  getFireModeLabel,
  getFireModeModifier,
  isCriticalInjuryRoll,
  type CprChatDamageCardData,
  type CprChatRollCardData,
  type CprFireMode,
  type CprHitLocation,
  type CprRollKind,
  type CprRollModifierEntry,
} from "./shared/rolls";
import { normalizeCprWorldSettings, type CprWorldSettings } from "./shared/settings";

async function loadCprWorldSettings(api: ServerExtensionAPI): Promise<CprWorldSettings> {
  const raw = api.worldSettings ? await api.worldSettings.getAll() : null;
  return normalizeCprWorldSettings(raw);
}

function makeId(prefix: string): string {
  const rand =
    typeof globalThis.crypto?.randomUUID === "function"
      ? globalThis.crypto.randomUUID().replace(/-/g, "").slice(0, 12)
      : `${Date.now().toString(36)}${Math.random().toString(36).slice(2, 8)}`;
  return `${prefix}-${rand}`;
}

function isDerivedActorType(type: string): boolean {
  return type === "cpr-character" || type === "cpr-mook";
}

function assertGM(ctx: RpcHandlerCtx, action: string): void {
  if (!ctx.isGM) {
    throw new Error(`Permission denied: ${action} requires GM role.`);
  }
}

async function listActorOwnedItems(api: ServerExtensionAPI, actorId: string): Promise<Document[]> {
  const res = await api.documents.listChildren(actorId, { limit: 1000 });
  return res.items;
}

export async function recomputeActorDerived(
  api: ServerExtensionAPI,
  actorId: string,
): Promise<CprDerivedComputation | null> {
  const actor = await api.documents.get<Document<CprActorCommonSystem>>(actorId);
  if (!actor || !isDerivedActorType(actor.type)) return null;
  const owned = await listActorOwnedItems(api, actorId);
  const derived = computeDerivedActorData(actor, owned);
  const nextSystem = applyDerivedToActorSystem(actor.system, derived);
  await api.documents.update(actorId, { system: nextSystem });
  return derived;
}

async function removeFromInstalledList(
  api: ServerExtensionAPI,
  containerId: string,
  itemId: string,
  itemSize = 0,
): Promise<void> {
  const container = await api.documents.get(containerId);
  if (!container) return;
  const sys = container.system as { installedItems?: CprInstalledItems };
  if (!sys.installedItems || !Array.isArray(sys.installedItems.list)) return;
  if (!sys.installedItems.list.includes(itemId)) return;

  const nextList = sys.installedItems.list.filter((id) => id !== itemId);
  const nextUsed =
    typeof sys.installedItems.usedSlots === "number"
      ? Math.max(0, sys.installedItems.usedSlots - Math.max(0, itemSize))
      : undefined;

  await api.documents.update(containerId, {
    system: {
      ...container.system,
      installedItems: {
        ...sys.installedItems,
        list: nextList,
        ...(nextUsed !== undefined ? { usedSlots: nextUsed } : {}),
      },
    },
  });
}

export interface CreateActorWithDefaultsInput {
  name: string;
  type: CprActorType;
  id?: string;
  system?: Partial<CprActorCommonSystem>;
  skipDefaults?: boolean;
}

export interface AddItemInput {
  actorId: string;
  type: CprItemType;
  name: string;
  id?: string;
  img?: string;
  system?: Record<string, unknown>;
}

export interface DeleteItemInput {
  actorId: string;
  itemId: string;
}

export interface TransferItemInput {
  fromActorId: string;
  toActorId: string;
  itemId: string;
  amount?: number;
}

export interface EquipItemInput {
  actorId: string;
  itemId: string;
  equipped: "owned" | "carried" | "equipped";
}

export interface InstallCyberwareInput {
  actorId: string;
  itemId: string;
  targetId?: string;
  humanityLossType?: "roll" | "static" | "none";
}

export interface UninstallCyberwareInput {
  actorId: string;
  itemId: string;
}

export interface UpdateLedgerInput {
  actorId: string;
  property: "wealth" | "reputation" | "improvementPoints" | "hp" | "humanity";
  action: "delta" | "set" | "clear";
  value?: number;
  reason?: string;
}

export async function createCprActorWithDefaults(
  api: ServerExtensionAPI,
  input: CreateActorWithDefaultsInput,
  ownerUserId: string,
  extra?: { img?: string; parentId?: string; ownership?: Document["ownership"] },
): Promise<{
  actor: Document;
  createdItemsCount: number;
  derived: CprDerivedComputation | null;
}> {
  if (!CPR_ACTOR_TYPES.includes(input.type)) {
    throw new Error(`Invalid CPR actor type: ${input.type}`);
  }
  const name = input.name.trim();
  if (!name) throw new Error("Actor name is required.");

  const actorId = input.id ?? makeId("cpr-actor");
  const baseSystem = createDefaultActorSystem(input.type);
  const mergedSystem = input.system ? { ...baseSystem, ...input.system } : baseSystem;

  const actor = await api.documents.create({
    id: actorId,
    type: input.type,
    name,
    ...(extra?.img !== undefined ? { img: extra.img } : {}),
    ...(extra?.parentId !== undefined ? { parentId: extra.parentId } : {}),
    system: mergedSystem as Record<string, unknown>,
    flags: {},
    ownership: extra?.ownership ?? { default: "OBSERVER", [ownerUserId]: "OWNER" },
    schemaVersion: 1,
    migrationStatus: "ok",
  });

  let createdItemsCount = 0;

  if (isDerivedActorType(input.type) && !input.skipDefaults) {
    // Seed 63 core skills
    for (const seed of CORE_SKILLS) {
      const skillSys = createDefaultItemSystem("cpr-skill");
      await api.documents.create({
        id: makeId("cpr-skill"),
        type: "cpr-skill",
        name: seed.name,
        parentId: actor.id,
        system: {
          ...skillSys,
          category: seed.category,
          stat: seed.stat,
          difficulty: seed.difficulty,
          basic: seed.basic,
          level: seed.level,
          skillType: seed.skillType,
          core: true,
        },
        flags: {},
        ownership: { default: "OBSERVER", [ownerUserId]: "OWNER" },
        schemaVersion: 1,
        migrationStatus: "ok",
      });
      createdItemsCount += 1;
    }

    // Seed 3 foundational core cyberware containers and install them into actor
    const installedCoreIds: string[] = [];
    for (const cwSeed of CORE_CYBERWARE) {
      const cwSys = createDefaultItemSystem("cpr-cyberware");
      const cwId = makeId("cpr-cw");
      await api.documents.create({
        id: cwId,
        type: "cpr-cyberware",
        name: cwSeed.name,
        parentId: actor.id,
        system: {
          ...cwSys,
          type: cwSeed.type,
          core: true,
          isFoundational: true,
          isInstalled: true,
          installedIn: [actor.id],
          installLocation: cwSeed.installLocation,
          humanityLoss: { static: 0, roll: "0" },
          installedItems: {
            allowed: true,
            allowedTypes: ["itemUpgrade", "cyberware"],
            list: [],
            slots: cwSeed.slots,
            usedSlots: 0,
          },
        },
        flags: {},
        ownership: { default: "OBSERVER", [ownerUserId]: "OWNER" },
        schemaVersion: 1,
        migrationStatus: "ok",
      });
      installedCoreIds.push(cwId);
      createdItemsCount += 1;
    }

    const actorCommon = actor.system as unknown as CprActorCommonSystem;
    await api.documents.update(actor.id, {
      system: {
        ...actor.system,
        installedItems: {
          ...actorCommon.installedItems,
          list: installedCoreIds,
        },
      },
    });
  }

  const derived = await recomputeActorDerived(api, actor.id);
  const updatedActor = (await api.documents.get(actor.id)) ?? actor;
  return { actor: updatedActor, createdItemsCount, derived };
}

export function registerCprDocumentCreators(api: ServerExtensionAPI): void {
  if (!api.documents.registerCreator) return;
  for (const actorType of CPR_ACTOR_TYPES) {
    api.documents.registerCreator(actorType, async (input) => {
      const res = await createCprActorWithDefaults(
        api,
        { id: input.id, type: actorType, name: input.name },
        input.userId,
        {
          ...(input.img !== undefined ? { img: input.img } : {}),
          ...(input.parentId !== undefined ? { parentId: input.parentId } : {}),
          ...(input.ownership !== undefined ? { ownership: input.ownership } : {}),
        },
      );
      return res.actor;
    });
  }
}

export function registerCprRpcs(api: ServerExtensionAPI): void {
  if (!api.rpc) return;

  // 1. cpr:createActorWithDefaults
  api.rpc.register<CreateActorWithDefaultsInput>(
    "cpr:createActorWithDefaults",
    async (input, ctx) => {
      assertGM(ctx, "cpr:createActorWithDefaults");
      return createCprActorWithDefaults(api, input, ctx.userId);
    },
  );

  // 2. cpr:addItem
  api.rpc.register<AddItemInput>("cpr:addItem", async (input, ctx) => {
    const actor = await api.documents.get(input.actorId);
    if (!actor) throw new Error(`Actor not found: ${input.actorId}`);
    const name = input.name.trim();
    if (!name) throw new Error("Item name is required.");

    const baseSystem = createDefaultItemSystem(input.type) as unknown as Record<string, unknown>;
    const item = await api.documents.create({
      id: input.id ?? makeId("cpr-item"),
      type: input.type,
      name,
      parentId: input.actorId,
      ...(typeof input.img === "string" && input.img ? { img: input.img } : {}),
      system: input.system ? { ...baseSystem, ...input.system } : baseSystem,
      flags: {},
      ownership: { default: "OBSERVER", [ctx.userId]: "OWNER" },
      schemaVersion: 1,
      migrationStatus: "ok",
    });

    const derived = await recomputeActorDerived(api, input.actorId);
    return { item, derived };
  });

  // 3. cpr:deleteItem
  api.rpc.register<DeleteItemInput>("cpr:deleteItem", async (input) => {
    const item = await api.documents.get(input.itemId);
    if (!item || item.parentId !== input.actorId) {
      throw new Error(`Item ${input.itemId} not found on actor ${input.actorId}`);
    }

    const cwSys = item.system as Partial<CprCyberwareSystem>;
    if (Array.isArray(cwSys.installedIn)) {
      for (const containerId of cwSys.installedIn) {
        await removeFromInstalledList(api, containerId, item.id, cwSys.size ?? 0);
      }
    }
    await removeFromInstalledList(api, input.actorId, item.id, 0);

    await api.documents.delete(item.id);
    const derived = await recomputeActorDerived(api, input.actorId);
    return { deleted: true, itemId: item.id, derived };
  });

  // 4. cpr:transferItem
  api.rpc.register<TransferItemInput>("cpr:transferItem", async (input, ctx) => {
    if (input.fromActorId === input.toActorId) {
      throw new Error("Source and destination actors must be different.");
    }
    const [fromActor, toActor, item] = await Promise.all([
      api.documents.get(input.fromActorId),
      api.documents.get(input.toActorId),
      api.documents.get(input.itemId),
    ]);
    if (!fromActor) throw new Error(`Source actor not found: ${input.fromActorId}`);
    if (!toActor) throw new Error(`Target actor not found: ${input.toActorId}`);
    if (!item || item.parentId !== input.fromActorId) {
      throw new Error(`Item ${input.itemId} not found on source actor ${input.fromActorId}`);
    }

    const sys = item.system as Record<string, unknown>;
    const currentAmount = typeof sys.amount === "number" ? sys.amount : 1;
    const transferAmount = input.amount ?? currentAmount;
    if (transferAmount <= 0 || transferAmount > currentAmount) {
      throw new Error(`Invalid transfer amount: ${transferAmount}`);
    }

    if (transferAmount < currentAmount && typeof sys.amount === "number") {
      await api.documents.update(item.id, {
        system: { ...sys, amount: currentAmount - transferAmount },
      });
      const created = await api.documents.create({
        id: makeId("cpr-item"),
        type: item.type,
        name: item.name,
        parentId: input.toActorId,
        system: {
          ...sys,
          amount: transferAmount,
          ...(typeof sys.equipped === "string" ? { equipped: "owned" } : {}),
        },
        flags: item.flags,
        ownership: { default: "OBSERVER", [ctx.userId]: "OWNER" },
        schemaVersion: item.schemaVersion,
        migrationStatus: "ok",
      });
      const [fromDerived, toDerived] = await Promise.all([
        recomputeActorDerived(api, input.fromActorId),
        recomputeActorDerived(api, input.toActorId),
      ]);
      return { transferredItem: created, fromDerived, toDerived };
    }

    // Full item transfer: unequip / uninstall if needed
    const cwSys = sys as Partial<CprCyberwareSystem>;
    if (Array.isArray(cwSys.installedIn)) {
      for (const containerId of cwSys.installedIn) {
        await removeFromInstalledList(api, containerId, item.id, cwSys.size ?? 0);
      }
    }
    await removeFromInstalledList(api, input.fromActorId, item.id, 0);

    const moved = await api.documents.update(item.id, {
      parentId: input.toActorId,
      system: {
        ...sys,
        ...(typeof sys.equipped === "string" ? { equipped: "owned" } : {}),
        ...(typeof sys.isInstalled === "boolean" ? { isInstalled: false, installedIn: [] } : {}),
      },
    });

    const [fromDerived, toDerived] = await Promise.all([
      recomputeActorDerived(api, input.fromActorId),
      recomputeActorDerived(api, input.toActorId),
    ]);
    return { transferredItem: moved, fromDerived, toDerived };
  });

  // 5. cpr:equipItem
  api.rpc.register<EquipItemInput>("cpr:equipItem", async (input) => {
    const item = await api.documents.get(input.itemId);
    if (!item || item.parentId !== input.actorId) {
      throw new Error(`Item ${input.itemId} not found on actor ${input.actorId}`);
    }
    const updated = await api.documents.update(item.id, {
      system: {
        ...item.system,
        equipped: input.equipped,
      },
    });
    const derived = await recomputeActorDerived(api, input.actorId);
    return { item: updated, derived };
  });

  // 6. cpr:installCyberware
  api.rpc.register<InstallCyberwareInput>("cpr:installCyberware", async (input, ctx) => {
    const actor = await api.documents.get<Document<CprActorCommonSystem>>(input.actorId);
    if (!actor) throw new Error(`Actor not found: ${input.actorId}`);
    const item = await api.documents.get<Document<CprCyberwareSystem>>(input.itemId);
    if (!item || item.type !== "cpr-cyberware" || item.parentId !== input.actorId) {
      throw new Error(`Cyberware ${input.itemId} not found on actor ${input.actorId}`);
    }
    if (item.system.isInstalled) {
      throw new Error(`Cyberware ${item.name} is already installed.`);
    }

    const ownedItems = await listActorOwnedItems(api, input.actorId);
    let targetId = input.actorId;
    let targetContainer: Document | null = null;

    if (!item.system.isFoundational) {
      const size = Math.max(0, item.system.size ?? 1);
      const candidates = ownedItems.filter((doc): doc is Document<CprCyberwareSystem> => {
        if (doc.type !== "cpr-cyberware" || !doc.system.isInstalled) return false;
        if (!doc.system.installedItems?.allowed) return false;
        if (!doc.system.installedItems.allowedTypes.includes("cyberware")) return false;
        const slots = doc.system.installedItems.slots ?? 0;
        const used = doc.system.installedItems.usedSlots ?? 0;
        const typeMatches = doc.system.isFoundational
          ? doc.system.type === item.system.type
          : true;
        return typeMatches && slots - used >= size;
      });

      const chosen = input.targetId
        ? candidates.find((c) => c.id === input.targetId)
        : candidates[0];

      if (!chosen) {
        throw new Error(
          `No compatible installed foundational cyberware with ${size} available slot(s) for ${item.name}.`,
        );
      }
      targetId = chosen.id;
      targetContainer = chosen;
    }

    // Update target container's installedItems
    if (targetContainer) {
      const cSys = targetContainer.system as unknown as CprCyberwareSystem;
      const slots = cSys.installedItems.slots ?? 0;
      const used = cSys.installedItems.usedSlots ?? 0;
      const size = Math.max(0, item.system.size ?? 1);
      if (used + size > slots) {
        throw new Error(`Not enough slots on ${targetContainer.name}.`);
      }
      await api.documents.update(targetContainer.id, {
        system: {
          ...cSys,
          installedItems: {
            ...cSys.installedItems,
            list: [...cSys.installedItems.list, item.id],
            usedSlots: used + size,
          },
        },
      });
    } else {
      await api.documents.update(actor.id, {
        system: {
          ...actor.system,
          installedItems: {
            ...actor.system.installedItems,
            list: [...actor.system.installedItems.list, item.id],
          },
        },
      });
    }

    await api.documents.update(item.id, {
      system: {
        ...item.system,
        isInstalled: true,
        installedIn: [targetId],
      },
    });

    // Apply Humanity loss
    const lossMode = input.humanityLossType ?? "static";
    let humanityLoss = 0;
    if (lossMode === "static") {
      humanityLoss = Math.max(0, item.system.humanityLoss?.static ?? 0);
    } else if (lossMode === "roll") {
      const formula = item.system.humanityLoss?.roll?.trim() || "0";
      if (formula !== "0") {
        const rollRes = await api.dice.roll(formula, {
          actorId: actor.id,
          label: `${item.name} Humanity Loss`,
          userId: ctx.userId,
        });
        humanityLoss = Math.max(0, rollRes.total);
      }
    }

    if (humanityLoss > 0) {
      const freshActor = (await api.documents.get<Document<CprActorCommonSystem>>(actor.id)) ?? actor;
      const currentHum = freshActor.system.derivedStats.humanity.value;
      const nextHum = Math.max(0, currentHum - humanityLoss);
      const tx: CprTransaction = [
        `Humanity decreased by ${humanityLoss} to ${nextHum}`,
        `Installed ${item.name}`,
      ];
      await api.documents.update(actor.id, {
        system: {
          ...freshActor.system,
          derivedStats: {
            ...freshActor.system.derivedStats,
            humanity: {
              ...freshActor.system.derivedStats.humanity,
              value: nextHum,
              transactions: [...freshActor.system.derivedStats.humanity.transactions, tx],
            },
          },
        },
      });
    }

    const derived = await recomputeActorDerived(api, actor.id);
    return { installed: true, targetId, humanityLoss, derived };
  });

  // 7. cpr:uninstallCyberware
  api.rpc.register<UninstallCyberwareInput>("cpr:uninstallCyberware", async (input) => {
    const item = await api.documents.get<Document<CprCyberwareSystem>>(input.itemId);
    if (!item || item.type !== "cpr-cyberware" || item.parentId !== input.actorId) {
      throw new Error(`Cyberware ${input.itemId} not found on actor ${input.actorId}`);
    }

    const installedIn = Array.isArray(item.system.installedIn) ? item.system.installedIn : [];
    for (const containerId of installedIn) {
      await removeFromInstalledList(api, containerId, item.id, item.system.size ?? 0);
    }
    await removeFromInstalledList(api, input.actorId, item.id, 0);

    await api.documents.update(item.id, {
      system: {
        ...item.system,
        isInstalled: false,
        installedIn: [],
      },
    });

    const derived = await recomputeActorDerived(api, input.actorId);
    return { uninstalled: true, itemId: item.id, derived };
  });

  // 8. cpr:updateLedger
  api.rpc.register<UpdateLedgerInput>("cpr:updateLedger", async (input) => {
    const actor = await api.documents.get(input.actorId);
    if (!actor) throw new Error(`Actor not found: ${input.actorId}`);

    const sys = actor.system as Record<string, unknown>;
    const reason = (input.reason ?? "").trim() || "Manual adjustment";
    let ledger: CprLedger | undefined;
    let isDerivedField = false;

    if (input.property === "hp" || input.property === "humanity") {
      isDerivedField = true;
      const derivedStats = sys.derivedStats as Record<string, unknown> | undefined;
      ledger = derivedStats?.[input.property] as CprLedger | undefined;
    } else {
      ledger = sys[input.property] as CprLedger | undefined;
    }

    if (!ledger || typeof ledger.value !== "number" || !Array.isArray(ledger.transactions)) {
      throw new Error(`Property ${input.property} is not a valid ledger on actor ${input.actorId}`);
    }

    let nextValue = ledger.value;
    let nextTransactions = [...ledger.transactions];

    if (input.action === "clear") {
      nextValue = 0;
      nextTransactions = [];
    } else if (input.action === "set") {
      const target = input.value ?? 0;
      nextValue = target;
      nextTransactions.push([`${input.property} set to ${nextValue}`, reason]);
    } else {
      const delta = input.value ?? 0;
      nextValue = ledger.value + delta;
      const verb = delta >= 0 ? "increased" : "decreased";
      nextTransactions.push([
        `${input.property} ${verb} by ${Math.abs(delta)} to ${nextValue}`,
        reason,
      ]);
    }

    const updatedLedger: CprLedger = {
      ...ledger,
      value: nextValue,
      transactions: nextTransactions,
    };

    const nextSystem = isDerivedField
      ? {
          ...sys,
          derivedStats: {
            ...(sys.derivedStats as Record<string, unknown>),
            [input.property]: updatedLedger,
          },
        }
      : {
          ...sys,
          [input.property]: updatedLedger,
        };

    await api.documents.update(actor.id, { system: nextSystem });
    const derived = await recomputeActorDerived(api, actor.id);
    return {
      property: input.property,
      value: nextValue,
      transactions: nextTransactions,
      derived,
    };
  });

  // 9. cpr:rollCheck
  api.rpc.register<RollCheckInput>("cpr:rollCheck", async (input, ctx) => {
    const actor = await api.documents.get<Document<CprActorCommonSystem>>(input.actorId);
    if (!actor) throw new Error(`Actor not found: ${input.actorId}`);

    const kind = input.kind;
    const isDamage = kind === "damage";
    const isCritTable = kind === "criticalInjury";
    const isD10 = !isDamage && !isCritTable;

    const requestedLuck = Math.max(0, Math.floor(input.luckSpent ?? 0));
    const currentLuck = actor.system.stats?.luck?.value ?? 0;
    const luckSpent = isD10 ? Math.min(requestedLuck, Math.max(0, currentLuck)) : 0;

    if (luckSpent > 0 && actor.system.stats?.luck) {
      await api.documents.update(actor.id, {
        system: {
          ...actor.system,
          stats: {
            ...actor.system.stats,
            luck: {
              ...actor.system.stats.luck,
              value: Math.max(0, currentLuck - luckSpent),
            },
          },
        },
      });
    }

    const modifiers: CprRollModifierEntry[] = [];
    const baseMod = Math.floor(input.baseMod ?? 0);
    if (isD10 && baseMod !== 0) {
      modifiers.push({ label: "Base", value: baseMod });
    }
    const situationalMod = Math.floor(input.situationalMod ?? 0);
    if (situationalMod !== 0) {
      modifiers.push({ label: "Situational", value: situationalMod });
    }
    if (luckSpent > 0) {
      modifiers.push({ label: "Luck", value: luckSpent });
    }
    const fireModeMod = kind === "attack" ? getFireModeModifier(input.fireMode) : 0;
    if (fireModeMod !== 0 && input.fireMode) {
      modifiers.push({ label: getFireModeLabel(input.fireMode), value: fireModeMod });
    }

    let total = 0;
    let formula = "";
    let diceValues: number[] = [];
    let initialDie: number | undefined;
    let followUpDie: number | null = null;
    let isCritSuccess = false;
    let isCritFailure = false;
    let criticalInjury = false;
    let success: boolean | undefined;
    let targetNumber: number | undefined = input.targetNumber;
    let serverRollResult: unknown;

    if (isD10) {
      const first = await api.dice.roll("1d10", {
        actorId: actor.id,
        label: input.title,
        userId: ctx.userId,
      });
      serverRollResult = first;
      const firstVals = extractDiceValues(first);
      initialDie = firstVals[0] ?? first.total;

      if (initialDie === 10 || initialDie === 1) {
        const second = await api.dice.roll("1d10", {
          actorId: actor.id,
          label: `${input.title} (Crit)`,
          userId: ctx.userId,
        });
        const secondVals = extractDiceValues(second);
        followUpDie = secondVals[0] ?? second.total;
      }

      const evalRes = evaluateCprD10Roll(initialDie, followUpDie);
      isCritSuccess = evalRes.isCritSuccess;
      isCritFailure = evalRes.isCritFailure;
      diceValues = followUpDie !== null ? [initialDie, followUpDie] : [initialDie];

      const modSum = modifiers.reduce((sum, m) => sum + m.value, 0);
      total = evalRes.dieTotal + modSum;
      formula = modSum === 0 ? "1d10" : `1d10 ${modSum >= 0 ? "+" : "-"} ${Math.abs(modSum)}`;

      if (kind === "deathSave") {
        const bodyVal = targetNumber ?? actor.system.stats?.body?.value ?? 0;
        const penalty = actor.system.derivedStats?.deathSave?.value ?? 0;
        targetNumber = bodyVal;
        total = evalRes.dieTotal + penalty + situationalMod;
        success = initialDie !== 10 && total < bodyVal;
        modifiers.length = 0;
        if (penalty !== 0) modifiers.push({ label: "Death Save Penalty", value: penalty });
        if (situationalMod !== 0) modifiers.push({ label: "Situational", value: situationalMod });
        formula = penalty === 0 ? "1d10" : `1d10 + ${penalty}`;
      }
    } else {
      const baseFormula = (input.formula?.trim() || (isCritTable ? "2d6" : "2d6"));
      const fullFormula =
        situationalMod === 0
          ? baseFormula
          : `${baseFormula} ${situationalMod >= 0 ? "+" : "-"} ${Math.abs(situationalMod)}`;
      const res = await api.dice.roll(fullFormula, {
        actorId: actor.id,
        label: input.title,
        userId: ctx.userId,
      });
      serverRollResult = res;
      formula = fullFormula;
      total = res.total;
      diceValues = extractDiceValues(res);
      if (isDamage) {
        const settings = await loadCprWorldSettings(api);
        criticalInjury = settings.enableCriticalInjuries ? isCriticalInjuryRoll(diceValues) : false;
      }
    }

    const cardData: CprChatRollCardData = {
      kind: "cpr-roll",
      rollKind: kind,
      title: input.title,
      ...(input.subtitle ? { subtitle: input.subtitle } : {}),
      actorId: actor.id,
      actorName: actor.name,
      formula,
      total,
      isD10,
      diceValues,
      ...(initialDie !== undefined ? { initialDie, followUpDie } : {}),
      isCritSuccess,
      isCritFailure,
      modifiers,
      luckSpent,
      ...(input.fireMode ? { fireMode: input.fireMode } : {}),
      ...(targetNumber !== undefined ? { targetNumber } : {}),
      ...(success !== undefined ? { success } : {}),
      ...(isDamage ? { criticalInjury } : {}),
      ...(input.weaponDamage ? { damageFormula: input.weaponDamage } : {}),
      ...(input.sourceName ? { sourceName: input.sourceName } : {}),
    };

    await api.chat.send(`${input.title}: ${total}`, {
      kind: "roll",
      result: serverRollResult,
      actor: {
        id: actor.id,
        name: actor.name,
        ...(actor.img ? { img: actor.img } : {}),
      },
      card: {
        extensionId: "cpr",
        kind: "cpr-roll",
        data: cardData as unknown as Record<string, unknown>,
      },
    });

    return cardData;
  });

  // 10. cpr:applyDamage
  api.rpc.register<ApplyDamageInput>("cpr:applyDamage", async (input) => {
    let targetActorId = input.targetActorId;

    if (!targetActorId && input.targetTokenId && input.sceneId) {
      const tokens = await api.tokens.listInScene(input.sceneId);
      const token = tokens.find((t) => t.id === input.targetTokenId);
      targetActorId = token?.actorId;
    }

    if (!targetActorId) {
      throw new Error("No target actor resolved for damage application.");
    }

    const actor = await api.documents.get<Document<CprActorCommonSystem>>(targetActorId);
    if (!actor) throw new Error(`Target actor not found: ${targetActorId}`);

    const location: CprHitLocation = input.location ?? "body";
    const ext = actor.system.externalData;
    const armorRef =
      location === "head"
        ? ext?.currentArmorHead
        : location === "shield"
          ? ext?.currentArmorShield
          : ext?.currentArmorBody;

    let armorItem: Document<CprArmorSystem> | null = null;
    let armorSpBefore = armorRef?.value ?? 0;

    if (armorRef?.id) {
      const found = await api.documents.get<Document<CprArmorSystem>>(armorRef.id);
      if (found && found.type === "cpr-armor") {
        armorItem = found;
        if (location === "head") {
          armorSpBefore = Math.max(0, found.system.headLocation.sp - found.system.headLocation.ablation);
        } else if (location === "body") {
          armorSpBefore = Math.max(0, found.system.bodyLocation.sp - found.system.bodyLocation.ablation);
        } else {
          armorSpBefore = Math.max(0, found.system.shieldHitPoints.value);
        }
      }
    }

    const settings = await loadCprWorldSettings(api);
    const effectiveAblation =
      input.ablation !== undefined
        ? input.ablation
        : settings.autoAblation
          ? settings.defaultAblationAmount
          : 0;

    const dmg = calculateDamageApplication({
      damage: input.damage,
      location,
      armorSp: armorSpBefore,
      ...(input.halfSp !== undefined ? { halfSp: input.halfSp } : {}),
      ...(input.ignoreArmor !== undefined ? { ignoreArmor: input.ignoreArmor } : {}),
      ablationAmount: effectiveAblation,
      headshotMultiplier: settings.headshotMultiplier,
    });

    // Ablate armor item on penetration
    if (armorItem && dmg.spAblated > 0) {
      if (location === "head") {
        const nextAblation = Math.min(
          armorItem.system.headLocation.sp,
          armorItem.system.headLocation.ablation + dmg.spAblated,
        );
        await api.documents.update(armorItem.id, {
          system: {
            ...armorItem.system,
            headLocation: { ...armorItem.system.headLocation, ablation: nextAblation },
          },
        });
      } else if (location === "body") {
        const nextAblation = Math.min(
          armorItem.system.bodyLocation.sp,
          armorItem.system.bodyLocation.ablation + dmg.spAblated,
        );
        await api.documents.update(armorItem.id, {
          system: {
            ...armorItem.system,
            bodyLocation: { ...armorItem.system.bodyLocation, ablation: nextAblation },
          },
        });
      } else {
        const nextVal = Math.max(0, armorItem.system.shieldHitPoints.value - dmg.spAblated);
        await api.documents.update(armorItem.id, {
          system: {
            ...armorItem.system,
            shieldHitPoints: { ...armorItem.system.shieldHitPoints, value: nextVal },
          },
        });
      }
    }

    // Apply HP loss to actor (shield absorbs HP damage unless penetrated)
    const hpBefore = actor.system.derivedStats.hp.value;
    const hpAfter = Math.max(0, hpBefore - dmg.hpDamage);
    const sourceName = input.sourceName?.trim() || "Attack";

    if (dmg.hpDamage > 0) {
      const tx: CprTransaction = [
        `HP decreased by ${dmg.hpDamage} to ${hpAfter}`,
        `${sourceName} (${location})`,
      ];
      await api.documents.update(actor.id, {
        system: {
          ...actor.system,
          derivedStats: {
            ...actor.system.derivedStats,
            hp: {
              ...actor.system.derivedStats.hp,
              value: hpAfter,
              transactions: [...actor.system.derivedStats.hp.transactions, tx],
            },
          },
        },
      });
    }

    await recomputeActorDerived(api, actor.id);

    const cardData: CprChatDamageCardData = {
      kind: "cpr-damage-applied",
      targetActorId: actor.id,
      targetActorName: actor.name,
      sourceName,
      location,
      rawDamage: dmg.rawDamage,
      armorSpBefore: dmg.armorSpBefore,
      effectiveSp: dmg.effectiveSp,
      spAblated: dmg.spAblated,
      armorSpAfter: dmg.armorSpAfter,
      hpDamage: dmg.hpDamage,
      hpBefore,
      hpAfter,
      halfSp: Boolean(input.halfSp),
      ignoreArmor: Boolean(input.ignoreArmor),
      criticalInjury: Boolean(input.criticalInjury),
    };

    await api.chat.send(`${actor.name} took ${dmg.hpDamage} damage (${location})`, {
      kind: "system",
      actor: {
        id: actor.id,
        name: actor.name,
        ...(actor.img ? { img: actor.img } : {}),
      },
      card: {
        extensionId: "cpr",
        kind: "cpr-damage-applied",
        data: cardData as unknown as Record<string, unknown>,
      },
    });

    return cardData;
  });

  api.rpc.register<SetTokenDvTableInput, { sceneId: string; tokenId: string; dvTable: string }>(
    "cpr:setTokenDvTable",
    async (input) => {
      if (!input.sceneId || !input.tokenId) {
        throw new Error("sceneId and tokenId are required.");
      }
      const tokens = await api.tokens.listInScene(input.sceneId);
      const token = tokens.find((t) => t.id === input.tokenId);
      if (!token) {
        throw new Error(`Token not found: ${input.tokenId}`);
      }
      const prevFlags = token.flags ?? {};
      const prevCpr = (prevFlags["cpr"] && typeof prevFlags["cpr"] === "object"
        ? prevFlags["cpr"]
        : {}) as Record<string, unknown>;
      const dvTable = typeof input.dvTable === "string" ? input.dvTable.trim() : "";

      await api.tokens.update(input.sceneId, input.tokenId, {
        flags: {
          ...prevFlags,
          cpr: {
            ...prevCpr,
            dvTable,
          },
        },
      });

      return { sceneId: input.sceneId, tokenId: input.tokenId, dvTable };
    },
  );
}

export interface SetTokenDvTableInput {
  sceneId: string;
  tokenId: string;
  dvTable: string;
}

const CPR_PACK_IDS = [
  "ammo",
  "armor",
  "clothing",
  "critical-injuries-body",
  "critical-injuries-head",
  "cyberware",
  "drugs",
  "gear",
  "programs",
  "roles",
  "skills-languages",
  "skills-local-expert",
  "skills-martial-arts",
  "skills-play-instrument",
  "skills-science",
  "upgrades",
  "vehicles",
  "weapons",
  "internal-skills",
  "internal-cyberware-core",
  "internal-critical-injury-tables",
  "internal-net-rolltables",
  "internal-dv-tables",
] as const;

const CPR_DEFAULT_PACKS_VERSION = 2;

interface CprFolderDef {
  id: string;
  name: string;
  scope: "compendium" | "RollTable";
  parent: string | null;
}

const CPR_ROOT_FOLDERS: readonly CprFolderDef[] = [
  { id: "cpr-folder-comp-core", name: "Cyberpunk RED: Core", scope: "compendium", parent: null },
  { id: "cpr-folder-comp-internal", name: "Cyberpunk RED: Internal", scope: "compendium", parent: null },
  { id: "cpr-folder-rt-internal", name: "Cyberpunk RED: Internal", scope: "RollTable", parent: null },
];

const CPR_PACK_FOLDER_META: Record<string, { label: string; scope: "compendium" | "RollTable"; parent: string }> = {
  ammo: { label: "Ammo", scope: "compendium", parent: "cpr-folder-comp-core" },
  armor: { label: "Armor", scope: "compendium", parent: "cpr-folder-comp-core" },
  clothing: { label: "Clothing", scope: "compendium", parent: "cpr-folder-comp-core" },
  "critical-injuries-body": { label: "Critical Injuries (Body)", scope: "compendium", parent: "cpr-folder-comp-core" },
  "critical-injuries-head": { label: "Critical Injuries (Head)", scope: "compendium", parent: "cpr-folder-comp-core" },
  cyberware: { label: "Cyberware", scope: "compendium", parent: "cpr-folder-comp-core" },
  drugs: { label: "Drugs", scope: "compendium", parent: "cpr-folder-comp-core" },
  gear: { label: "Gear", scope: "compendium", parent: "cpr-folder-comp-core" },
  programs: { label: "Programs", scope: "compendium", parent: "cpr-folder-comp-core" },
  roles: { label: "Roles", scope: "compendium", parent: "cpr-folder-comp-core" },
  "skills-languages": { label: "Skills (Languages)", scope: "compendium", parent: "cpr-folder-comp-core" },
  "skills-local-expert": { label: "Skills (Local Expert)", scope: "compendium", parent: "cpr-folder-comp-core" },
  "skills-martial-arts": { label: "Skills (Martial Arts)", scope: "compendium", parent: "cpr-folder-comp-core" },
  "skills-play-instrument": { label: "Skills (Play Instrument)", scope: "compendium", parent: "cpr-folder-comp-core" },
  "skills-science": { label: "Skills (Science)", scope: "compendium", parent: "cpr-folder-comp-core" },
  upgrades: { label: "Upgrades", scope: "compendium", parent: "cpr-folder-comp-core" },
  vehicles: { label: "Vehicles", scope: "compendium", parent: "cpr-folder-comp-core" },
  weapons: { label: "Weapons", scope: "compendium", parent: "cpr-folder-comp-core" },
  "internal-skills": { label: "Skills (Core)", scope: "compendium", parent: "cpr-folder-comp-internal" },
  "internal-cyberware-core": { label: "Cyberware (Core)", scope: "compendium", parent: "cpr-folder-comp-internal" },
  "internal-critical-injury-tables": { label: "Critical Injury Tables", scope: "RollTable", parent: "cpr-folder-rt-internal" },
  "internal-net-rolltables": { label: "NET Architectures", scope: "RollTable", parent: "cpr-folder-rt-internal" },
  "internal-dv-tables": { label: "DV Tables", scope: "RollTable", parent: "cpr-folder-rt-internal" },
};

function getPackFolderId(packId: string): string | undefined {
  return packId in CPR_PACK_FOLDER_META ? `cpr-folder-${packId}` : undefined;
}

async function ensureFolder(api: ServerExtensionAPI, def: CprFolderDef): Promise<void> {
  const existing = await api.documents.get(def.id);
  if (existing) return;
  await api.documents.create({
    id: def.id,
    type: "Folder",
    name: def.name,
    system: { scope: def.scope, parent: def.parent },
    flags: {},
    ownership: { default: "OBSERVER" },
    schemaVersion: 0,
    migrationStatus: "ok",
  });
}

async function ensureCprFolders(api: ServerExtensionAPI, targets: readonly string[]): Promise<void> {
  const neededRoots = new Set<string>();
  const subDefs: CprFolderDef[] = [];
  for (const packId of targets) {
    const meta = CPR_PACK_FOLDER_META[packId];
    if (!meta) continue;
    neededRoots.add(meta.parent);
    subDefs.push({
      id: `cpr-folder-${packId}`,
      name: meta.label,
      scope: meta.scope,
      parent: meta.parent,
    });
  }
  for (const root of CPR_ROOT_FOLDERS) {
    if (neededRoots.has(root.id)) {
      await ensureFolder(api, root);
    }
  }
  for (const sub of subDefs) {
    await ensureFolder(api, sub);
  }
}

function resolveCprPacksDir(): string {
  return path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..", "packs");
}

async function loadCprPacks(
  api: ServerExtensionAPI,
  targets: readonly string[],
): Promise<{ created: number; skipped: number; missing: string[] }> {
  await ensureCprFolders(api, targets);
  const packsDir = resolveCprPacksDir();
  let created = 0;
  let skipped = 0;
  const missing: string[] = [];

  for (const packId of targets) {
    const folderId = getPackFolderId(packId);
    const filePath = path.join(packsDir, `${packId}.json`);
    let raw: string;
    try {
      raw = await fs.readFile(filePath, "utf8");
    } catch {
      missing.push(packId);
      continue;
    }
    const parsed = JSON.parse(raw) as { items?: Array<Partial<Document>> };
    const items = Array.isArray(parsed.items) ? parsed.items : [];
    for (const item of items) {
      if (!item.id || !item.type || !item.name) continue;
      const existing = await api.documents.get(item.id);
      if (existing) {
        const existingSys = (existing.system ?? {}) as Record<string, unknown>;
        if (folderId && !existingSys["folder"]) {
          await api.documents.update(existing.id, {
            system: { ...existingSys, folder: folderId },
          });
        }
        skipped += 1;
        continue;
      }
      const baseSystem =
        item.system && typeof item.system === "object"
          ? (item.system as Record<string, unknown>)
          : {};
      await api.documents.create({
        id: item.id,
        type: item.type,
        name: item.name,
        ...(typeof item.img === "string" && item.img ? { img: item.img } : {}),
        system: folderId ? { ...baseSystem, folder: folderId } : baseSystem,
        flags: item.flags && typeof item.flags === "object" ? item.flags : {},
        ownership:
          item.ownership && typeof item.ownership === "object"
            ? item.ownership
            : { default: "OBSERVER" },
        schemaVersion: typeof item.schemaVersion === "number" ? item.schemaVersion : 1,
        migrationStatus: "ok",
      });
      created += 1;
    }
  }

  return { created, skipped, missing };
}

export async function seedCprDefaultPacks(api: ServerExtensionAPI): Promise<{
  seeded: boolean;
  created: number;
  skipped: number;
  missing: string[];
}> {
  const currentVersion = await api.worldSettings?.get<number>("defaultPacksVersion");
  if (currentVersion === CPR_DEFAULT_PACKS_VERSION) {
    return { seeded: false, created: 0, skipped: 0, missing: [] };
  }
  const res = await loadCprPacks(api, CPR_PACK_IDS);
  if (res.missing.length === 0) {
    await api.worldSettings?.set("defaultPacksVersion", CPR_DEFAULT_PACKS_VERSION);
  }
  return { seeded: true, ...res };
}

function scheduleDefaultPacksSeed(api: ServerExtensionAPI, attempt = 0): void {
  const delayMs = attempt === 0 ? 50 : Math.min(2000, 250 * attempt);
  const timer = setTimeout(() => {
    void seedCprDefaultPacks(api)
      .then((res) => {
        if (res.seeded) {
          console.log(
            `[cpr] Default packs ready: ${res.created} created, ${res.skipped} skipped` +
              (res.missing.length ? `, missing: ${res.missing.join(", ")}` : ""),
          );
        }
      })
      .catch((err) => {
        const msg = err instanceof Error ? err.message : String(err);
        if (msg.includes("extension-not-ready") && attempt < 6) {
          scheduleDefaultPacksSeed(api, attempt + 1);
          return;
        }
        console.warn(`[cpr] Failed to seed default packs: ${msg}`);
      });
  }, delayMs);
  if (typeof timer.unref === "function") timer.unref();
}

export function registerCprPacksCommand(api: ServerExtensionAPI): void {
  api.chat.registerCommand({
    name: "cpr-packs",
    description: "Compendios CPR: packs | load <packId|all>",
    requiredPermission: "GM",
    handler: async ({ rest }) => {
      const [sub, arg] = rest.trim().split(/\s+/);

      if (!sub || sub === "packs") {
        const lines = CPR_PACK_IDS.map((id) => `· ${id}`);
        await api.chat.send(`Packs CPR disponibles:\n${lines.join("\n")}`, { kind: "system" });
        return;
      }

      if (sub === "load") {
        const targets =
          arg === "all"
            ? [...CPR_PACK_IDS]
            : arg && (CPR_PACK_IDS as readonly string[]).includes(arg)
              ? [arg]
              : [];

        if (targets.length === 0) {
          throw new api.errors.CommandRejection(
            `Pack CPR desconocido "${String(arg ?? "")}". Usa /cpr-packs packs para ver la lista.`,
          );
        }

        const { created, skipped, missing } = await loadCprPacks(api, targets);
        if (arg === "all" && missing.length === 0) {
          await api.worldSettings?.set("defaultPacksVersion", CPR_DEFAULT_PACKS_VERSION);
        }

        const missingNote =
          missing.length > 0
            ? `\nPacks sin generar (${missing.join(", ")}). Ejecuta: node packages/cpr/scripts/convert-packs.mjs`
            : "";
        await api.chat.send(
          `Compendios CPR: ${created} creado(s), ${skipped} ya existían.${missingNote}`,
          { kind: "system" },
        );
        return;
      }

      throw new api.errors.CommandRejection("Uso: /cpr-packs packs | /cpr-packs load <packId|all>");
    },
  });
}

export interface RollCheckInput {
  actorId: string;
  title: string;
  subtitle?: string;
  kind: CprRollKind;
  baseMod?: number;
  formula?: string;
  luckSpent?: number;
  situationalMod?: number;
  fireMode?: CprFireMode;
  targetNumber?: number;
  weaponDamage?: string;
  sourceName?: string;
}

export interface ApplyDamageInput {
  targetActorId?: string;
  targetTokenId?: string;
  sceneId?: string;
  damage: number;
  location?: CprHitLocation;
  halfSp?: boolean;
  ignoreArmor?: boolean;
  ablation?: number;
  sourceName?: string;
  criticalInjury?: boolean;
}

export function registerCprInitiativeHook(api: ServerExtensionAPI): void {
  api.hooks.filter<PreInitiativeRollPayload>("preInitiativeRoll", async (payload) => {
    const actorId = payload.combatant.actorId;
    if (!actorId) return payload;
    const actor = await api.documents.get(actorId);
    if (!actor) return payload;

    if (actor.type === "cpr-character" || actor.type === "cpr-mook") {
      const sys = actor.system as unknown as CprActorCommonSystem;
      const refVal = sys.stats?.ref?.value ?? 0;
      const settings = await loadCprWorldSettings(api);
      const woundPenalty =
        settings.woundPenaltyEnabled &&
        sys.derivedStats?.currentWoundState === "seriouslyWounded"
          ? -2
          : 0;
      return {
        ...payload,
        formula: "1d10",
        modifier: refVal + woundPenalty,
      };
    }

    if (actor.type === "cpr-black-ice") {
      const sys = actor.system as unknown as CprBlackIceSystem;
      return {
        ...payload,
        formula: "1d10",
        modifier: sys.stats?.spd ?? 0,
      };
    }

    return payload;
  });
}

export function activate(api: ServerExtensionAPI): void {
  registerCprDocumentCreators(api);
  registerCprRpcs(api);
  registerCprInitiativeHook(api);
  registerCprPacksCommand(api);
  scheduleDefaultPacksSeed(api);
}
