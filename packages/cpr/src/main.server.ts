import fs from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import type { Document, PreInitiativeRollPayload } from "@rollforge/protocol";
import type { RpcHandlerCtx, ServerExtensionAPI } from "@rollforge/extension-api/server";
import { getFireModeAmmoCost } from "./shared/combat";
import { CORE_CYBERWARE, CORE_SKILLS } from "./shared/coreDefaults";
import {
  CPR_ACTOR_TYPES,
  createDefaultActorSystem,
  createDefaultItemSystem,
  type CprActorCommonSystem,
  type CprActorType,
  type CprAmmoSystem,
  type CprArmorSystem,
  type CprBlackIceSystem,
  type CprCyberwareSystem,
  type CprDemonSystem,
  type CprDrugSystem,
  type CprInstalledItems,
  type CprItemType,
  type CprLedger,
  type CprProgramSystem,
  type CprTransaction,
  type CprWeaponSystem,
} from "./shared/datamodels";
import {
  applyDerivedToActorSystem,
  computeDerivedActorData,
  type CprDerivedComputation,
  readAllEffectsFromFlags,
} from "./shared/derived";
import {
  canInstall,
  getAvailableInstallSlots,
  getEffectiveArmorStats,
  getEquippedHandsUsed,
  getInstalledContainer,
  getInstalledIn,
  getLoadedAmmo,
  getMagazineCapacity,
  getRecursiveInstalledIds,
  getUsedInstallSlots,
  isInstalled,
  isInstalledInActor,
} from "./shared/items";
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
  flags?: Record<string, unknown>;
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

export interface AblateArmorInput {
  actorId: string;
  location: "head" | "body" | "shield";
  delta?: number;
}

export interface RepairArmorInput {
  actorId: string;
  itemId: string;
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
    const actor = await api.documents.get<Document<CprActorCommonSystem>>(input.actorId);
    if (!actor) throw new Error(`Actor not found: ${input.actorId}`);
    const name = input.name.trim();
    if (!name) throw new Error("Item name is required.");

    const isMook = actor.type === "cpr-mook";
    if (isMook && input.type === "cpr-critical-injury") {
      const derived = await recomputeActorDerived(api, input.actorId);
      return { item: null, ignored: true, derived };
    }

    const baseSystem = createDefaultItemSystem(input.type) as unknown as Record<string, unknown>;
    const mergedSystem: Record<string, unknown> = input.system
      ? { ...baseSystem, ...input.system }
      : { ...baseSystem };

    if (
      isMook &&
      (input.type === "cpr-weapon" ||
        input.type === "cpr-armor" ||
        input.type === "cpr-cyberdeck" ||
        input.type === "cpr-gear" ||
        input.type === "cpr-clothing")
    ) {
      mergedSystem.equipped = "equipped";
    }

    const itemFlags =
      input.flags && typeof input.flags === "object" && !Array.isArray(input.flags)
        ? (structuredClone(input.flags) as Record<string, unknown>)
        : {};

    let item = await api.documents.create({
      id: input.id ?? makeId("cpr-item"),
      type: input.type,
      name,
      parentId: input.actorId,
      ...(typeof input.img === "string" && input.img ? { img: input.img } : {}),
      system: mergedSystem,
      flags: itemFlags,
      ownership: { default: "OBSERVER", [ctx.userId]: "OWNER" },
      schemaVersion: 1,
      migrationStatus: "ok",
    });

    if (isMook && input.type === "cpr-cyberware") {
      const cwItem = item as unknown as Document<CprCyberwareSystem>;
      const ownedItems = await listActorOwnedItems(api, input.actorId);
      const allDocs: Document[] = [actor, ...ownedItems];
      try {
        if (cwItem.system.isFoundational) {
          const actorInstalled = [...(actor.system.installedItems?.list ?? [])];
          if (!actorInstalled.includes(item.id)) {
            actorInstalled.push(item.id);
            await api.documents.update(actor.id, {
              system: {
                ...actor.system,
                installedItems: {
                  ...(actor.system.installedItems ?? { allowed: true, allowedTypes: ["cyberware"], list: [], slots: 0, usedSlots: 0 }),
                  list: actorInstalled,
                },
              },
            });
          }
          const updated = await api.documents.update(item.id, {
            system: {
              ...cwItem.system,
              isInstalled: true,
              installedIn: [actor.id],
            },
          });
          if (updated) item = updated;
        } else {
          const size = Math.max(0, cwItem.system.size ?? 1);
          const candidate = ownedItems.find((doc): doc is Document<CprCyberwareSystem> => {
            if (doc.id === item.id || doc.type !== "cpr-cyberware") return false;
            if (!isInstalledInActor(doc.id, actor.id, allDocs)) return false;
            if (!doc.system.installedItems?.allowed) return false;
            if (!doc.system.installedItems.allowedTypes.includes("cyberware")) return false;
            if (doc.system.type !== cwItem.system.type) return false;
            return getAvailableInstallSlots(doc, allDocs) >= size;
          });
          if (!candidate) {
            throw new Error(
              `No compatible installed cyberware container with ${size} available slot(s) for ${item.name}.`,
            );
          }
          const cSys = candidate.system;
          const nextList = [...(cSys.installedItems?.list ?? [])];
          if (!nextList.includes(item.id)) nextList.push(item.id);
          await api.documents.update(candidate.id, {
            system: {
              ...cSys,
              installedItems: {
                ...cSys.installedItems,
                list: nextList,
                usedSlots: (cSys.installedItems?.usedSlots ?? 0) + size,
              },
            },
          });
          const updated = await api.documents.update(item.id, {
            system: {
              ...cwItem.system,
              isInstalled: true,
              installedIn: [candidate.id],
            },
          });
          if (updated) item = updated;
        }
      } catch (err) {
        await api.documents.delete(item.id);
        throw err;
      }
    }

    if (isMook && input.type === "cpr-armor") {
      const armSys = item.system as unknown as CprArmorSystem;
      const ext = { ...actor.system.externalData };
      let changed = false;
      if (armSys.isHeadLocation && !ext.currentArmorHead?.id) {
        ext.currentArmorHead = { id: item.id, value: armSys.headLocation?.sp ?? 0, max: armSys.headLocation?.sp ?? 0 };
        changed = true;
      }
      if (armSys.isBodyLocation && !ext.currentArmorBody?.id) {
        ext.currentArmorBody = { id: item.id, value: armSys.bodyLocation?.sp ?? 0, max: armSys.bodyLocation?.sp ?? 0 };
        changed = true;
      }
      if (armSys.isShield && !ext.currentArmorShield?.id) {
        ext.currentArmorShield = { id: item.id, value: armSys.shieldHitPoints?.value ?? 0, max: armSys.shieldHitPoints?.max ?? 0 };
        changed = true;
      }
      if (changed) {
        await api.documents.update(actor.id, {
          system: { ...actor.system, externalData: ext },
        });
      }
    }

    const derived = await recomputeActorDerived(api, input.actorId);
    return { item, derived };
  });

  // 3. cpr:deleteItem
  api.rpc.register<DeleteItemInput>("cpr:deleteItem", async (input) => {
    const item = await api.documents.get(input.itemId);
    if (!item || item.parentId !== input.actorId) {
      throw new Error(`Item ${input.itemId} not found on actor ${input.actorId}`);
    }

    const [actor, ownedItems] = await Promise.all([
      api.documents.get(input.actorId),
      listActorOwnedItems(api, input.actorId),
    ]);
    const allDocs = actor ? [actor, ...ownedItems] : ownedItems;
    const itemSize =
      typeof (item.system as { size?: unknown }).size === "number"
        ? (item.system as { size: number }).size
        : 0;
    for (const containerId of getInstalledIn(item.id, allDocs)) {
      await removeFromInstalledList(api, containerId, item.id, containerId === input.actorId ? 0 : itemSize);
    }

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
    const fromOwnedItems = await listActorOwnedItems(api, input.fromActorId);
    const allFromDocs = [fromActor, ...fromOwnedItems];
    const itemSize =
      typeof (sys as { size?: unknown }).size === "number"
        ? (sys as { size: number }).size
        : 0;
    for (const containerId of getInstalledIn(item.id, allFromDocs)) {
      await removeFromInstalledList(
        api,
        containerId,
        item.id,
        containerId === input.fromActorId ? 0 : itemSize,
      );
    }

    const moved = await api.documents.update(item.id, {
      parentId: input.toActorId,
      system: {
        ...sys,
        ...(typeof sys.equipped === "string" ? { equipped: "owned" } : {}),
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
    const actor = await api.documents.get<Document<CprActorCommonSystem>>(input.actorId);
    if (!actor) {
      throw new Error(`Actor ${input.actorId} not found`);
    }
    const item = await api.documents.get(input.itemId);
    if (!item || item.parentId !== input.actorId) {
      throw new Error(`Item ${input.itemId} not found on actor ${input.actorId}`);
    }

    const owned = await listActorOwnedItems(api, input.actorId);

    // Validate hand limit for weapons (base 2 + bonuses.hands, e.g. Artificial Shoulder Mount)
    if (item.type === "cpr-weapon" && input.equipped === "equipped") {
      const derivedForHands = computeDerivedActorData(actor, owned);
      const maxHands = Math.max(2, 2 + (derivedForHands.bonuses.hands ?? 0));
      const handsReq = Math.max(
        0,
        Number((item.system as { handsReq?: number }).handsReq ?? 1),
      );
      const usedHands = getEquippedHandsUsed(owned, item.id);
      if (usedHands + handsReq > maxHands) {
        throw new Error(
          `Cannot equip ${item.name}: requires ${handsReq} hand(s), ${usedHands}/${maxHands} already used`,
        );
      }
    }

    // Validate single equipped cyberdeck
    if (item.type === "cpr-cyberdeck" && input.equipped === "equipped") {
      const otherEquippedDeck = owned.find(
        (d) =>
          d.id !== item.id &&
          d.type === "cpr-cyberdeck" &&
          (d.system as { equipped?: string }).equipped === "equipped",
      );
      if (otherEquippedDeck) {
        throw new Error(
          `Cannot equip ${item.name}: ${otherEquippedDeck.name} is already equipped`,
        );
      }
    }

    const nextItemSystem: Record<string, unknown> = {
      ...item.system,
      equipped: input.equipped,
    };

    // Unload weapon ammo when setting weapon to "owned"
    if (item.type === "cpr-weapon" && input.equipped === "owned") {
      const mag = (item.system as {
        magazine?: { value?: number; max?: number; ammoData?: { uuid?: string } | null };
      }).magazine;
      const loadedCount = Number(mag?.value ?? 0);
      const loadedAmmo =
        getLoadedAmmo(item, owned) ??
        (mag?.ammoData?.uuid ? owned.find((d) => d.id === mag.ammoData?.uuid) : undefined);
      if (loadedAmmo && loadedCount > 0) {
        const ammoSys = loadedAmmo.system as { amount?: number };
        await api.documents.update(loadedAmmo.id, {
          system: {
            ...ammoSys,
            amount: Number(ammoSys.amount ?? 0) + loadedCount,
          },
        });
      }
      if (mag) {
        nextItemSystem["magazine"] = {
          ...mag,
          value: 0,
          ammoData: null,
        };
      }
    }

    const updated = await api.documents.update(item.id, {
      system: nextItemSystem,
    });

    // Derez installed programs when unequipping cyberdeck
    if (item.type === "cpr-cyberdeck" && input.equipped !== "equipped") {
      const installedIds = (
        (item.system as { installedItems?: CprInstalledItems }).installedItems?.list ?? []
      );
      for (const childId of installedIds) {
        const child = owned.find((d) => d.id === childId);
        if (
          child &&
          child.type === "cpr-program" &&
          Boolean((child.system as { isRezzed?: boolean }).isRezzed)
        ) {
          await api.documents.update(child.id, {
            system: {
              ...child.system,
              isRezzed: false,
            },
          });
        }
      }
    }

    // Cascade equipped state to installed items that have an equipped field
    const nestedIds = getRecursiveInstalledIds(item.id, [actor, ...owned]);
    for (const nestedId of nestedIds) {
      const nested = owned.find((d) => d.id === nestedId);
      if (nested && "equipped" in (nested.system as Record<string, unknown>)) {
        await api.documents.update(nested.id, {
          system: {
            ...nested.system,
            equipped: input.equipped,
          },
        });
      }
    }

    // Auto-track / clear externalData.currentArmor* when equipping/unequipping armor
    if (item.type === "cpr-armor") {
      const freshOwned = await listActorOwnedItems(api, input.actorId);
      const freshArmor = updated as Document<CprArmorSystem>;
      const eff = getEffectiveArmorStats(freshArmor, freshOwned);
      const ext = { ...(actor.system.externalData ?? createDefaultActorSystem("cpr-character").externalData) };

      if (input.equipped === "equipped") {
        if (freshArmor.system.isHeadLocation && !ext.currentArmorHead?.id) {
          ext.currentArmorHead = { id: freshArmor.id, value: eff.headCurrent, max: eff.headSp };
        }
        if (freshArmor.system.isBodyLocation && !ext.currentArmorBody?.id) {
          ext.currentArmorBody = { id: freshArmor.id, value: eff.bodyCurrent, max: eff.bodySp };
        }
        if (freshArmor.system.isShield && !ext.currentArmorShield?.id) {
          ext.currentArmorShield = { id: freshArmor.id, value: eff.shieldCurrent, max: eff.shieldMax };
        }
      } else {
        const equippedArmors = freshOwned.filter(
          (d): d is Document<CprArmorSystem> =>
            d.type === "cpr-armor" &&
            d.id !== freshArmor.id &&
            d.system.equipped === "equipped",
        );
        if (ext.currentArmorHead?.id === freshArmor.id) {
          const nextHead = equippedArmors.find((a) => a.system.isHeadLocation);
          const nextHeadEff = nextHead ? getEffectiveArmorStats(nextHead, freshOwned) : null;
          ext.currentArmorHead = nextHead && nextHeadEff
            ? { id: nextHead.id, value: nextHeadEff.headCurrent, max: nextHeadEff.headSp }
            : { id: "", value: 0, max: 0 };
        }
        if (ext.currentArmorBody?.id === freshArmor.id) {
          const nextBody = equippedArmors.find((a) => a.system.isBodyLocation);
          const nextBodyEff = nextBody ? getEffectiveArmorStats(nextBody, freshOwned) : null;
          ext.currentArmorBody = nextBody && nextBodyEff
            ? { id: nextBody.id, value: nextBodyEff.bodyCurrent, max: nextBodyEff.bodySp }
            : { id: "", value: 0, max: 0 };
        }
        if (ext.currentArmorShield?.id === freshArmor.id) {
          const nextShield = equippedArmors.find((a) => a.system.isShield);
          const nextShieldEff = nextShield ? getEffectiveArmorStats(nextShield, freshOwned) : null;
          ext.currentArmorShield = nextShield && nextShieldEff
            ? { id: nextShield.id, value: nextShieldEff.shieldCurrent, max: nextShieldEff.shieldMax }
            : { id: "", value: 0, max: 0 };
        }
      }

      await api.documents.update(actor.id, {
        system: {
          ...actor.system,
          externalData: ext,
        },
      });
    }

    const derived = await recomputeActorDerived(api, input.actorId);
    return { item: updated, derived };
  });

  // 5b. cpr:ablateArmor
  api.rpc.register<AblateArmorInput>("cpr:ablateArmor", async (input) => {
    const delta = input.delta ?? 1;
    const owned = await listActorOwnedItems(api, input.actorId);
    const equippedArmors = owned.filter(
      (d): d is Document<CprArmorSystem> =>
        d.type === "cpr-armor" && d.system.equipped === "equipped",
    );

    const updatedIds: string[] = [];
    for (const armor of equippedArmors) {
      const eff = getEffectiveArmorStats(armor, owned);
      if (input.location === "head" && armor.system.isHeadLocation) {
        const nextAblation = Math.max(
          0,
          Math.min(eff.headSp, armor.system.headLocation.ablation + delta),
        );
        await api.documents.update(armor.id, {
          system: {
            ...armor.system,
            headLocation: { ...armor.system.headLocation, ablation: nextAblation },
          },
        });
        updatedIds.push(armor.id);
      } else if (input.location === "body" && armor.system.isBodyLocation) {
        const nextAblation = Math.max(
          0,
          Math.min(eff.bodySp, armor.system.bodyLocation.ablation + delta),
        );
        await api.documents.update(armor.id, {
          system: {
            ...armor.system,
            bodyLocation: { ...armor.system.bodyLocation, ablation: nextAblation },
          },
        });
        updatedIds.push(armor.id);
      } else if (input.location === "shield" && armor.system.isShield) {
        const nextVal = Math.max(
          0,
          Math.min(eff.shieldMax, armor.system.shieldHitPoints.value - delta),
        );
        await api.documents.update(armor.id, {
          system: {
            ...armor.system,
            shieldHitPoints: { ...armor.system.shieldHitPoints, value: nextVal },
          },
        });
        updatedIds.push(armor.id);
      }
    }

    const derived = await recomputeActorDerived(api, input.actorId);
    return { updatedIds, derived };
  });

  // 5c. cpr:repairArmor
  api.rpc.register<RepairArmorInput>("cpr:repairArmor", async (input) => {
    const item = await api.documents.get<Document<CprArmorSystem>>(input.itemId);
    if (!item || item.parentId !== input.actorId || item.type !== "cpr-armor") {
      throw new Error(`Armor ${input.itemId} not found on actor ${input.actorId}`);
    }
    const owned = await listActorOwnedItems(api, input.actorId);
    const eff = getEffectiveArmorStats(item, owned);
    const updated = await api.documents.update(item.id, {
      system: {
        ...item.system,
        headLocation: { ...item.system.headLocation, ablation: 0 },
        bodyLocation: { ...item.system.bodyLocation, ablation: 0 },
        shieldHitPoints: {
          ...item.system.shieldHitPoints,
          value: eff.shieldMax,
        },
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

    const ownedItems = await listActorOwnedItems(api, input.actorId);
    const allDocs: Document[] = [actor, ...ownedItems];
    if (isInstalled(item.id, allDocs)) {
      throw new Error(`Cyberware ${item.name} is already installed.`);
    }

    let targetId = input.actorId;
    let targetContainer: Document | null = null;

    if (!item.system.isFoundational) {
      const size = Math.max(0, item.system.size ?? 1);
      const candidates = ownedItems.filter((doc): doc is Document<CprCyberwareSystem> => {
        if (doc.id === item.id || doc.type !== "cpr-cyberware") return false;
        if (!isInstalledInActor(doc.id, actor.id, allDocs)) return false;
        if (!doc.system.installedItems?.allowed) return false;
        if (!doc.system.installedItems.allowedTypes.includes("cyberware")) return false;
        if (doc.system.type !== item.system.type) return false;
        return getAvailableInstallSlots(doc, allDocs) >= size;
      });

      const chosen = input.targetId
        ? candidates.find((c) => c.id === input.targetId)
        : candidates[0];

      if (!chosen) {
        throw new Error(
          `No compatible installed cyberware container with ${size} available slot(s) for ${item.name}.`,
        );
      }
      targetId = chosen.id;
      targetContainer = chosen;
    } else if (input.targetId && input.targetId !== actor.id) {
      throw new Error(`Foundational cyberware ${item.name} must be installed directly on the actor.`);
    }

    // Update target container's installedItems
    if (targetContainer) {
      const cSys = targetContainer.system as unknown as CprCyberwareSystem;
      const available = getAvailableInstallSlots(targetContainer, allDocs);
      const used = getUsedInstallSlots(targetContainer, allDocs);
      const size = Math.max(0, item.system.size ?? 1);
      if (size > available) {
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

    // Apply Humanity loss recursively across item and any already-nested options
    const byId = new Map(ownedItems.map((d) => [d.id, d]));
    const nestedIds = getRecursiveInstalledIds(item.id, allDocs);
    const itemsToCharge: Document<CprCyberwareSystem>[] = [item];
    for (const nid of nestedIds) {
      const child = byId.get(nid);
      if (child && child.type === "cpr-cyberware") {
        itemsToCharge.push(child as Document<CprCyberwareSystem>);
      }
    }

    const lossMode = input.humanityLossType ?? "static";
    let humanityLoss = 0;
    if (lossMode === "static") {
      for (const cw of itemsToCharge) {
        humanityLoss += Math.max(0, cw.system.humanityLoss?.static ?? 0);
      }
    } else if (lossMode === "roll") {
      const parts = itemsToCharge
        .map((cw) => cw.system.humanityLoss?.roll?.trim() || "0")
        .filter((f) => f !== "0");
      if (parts.length > 0) {
        const rollRes = await api.dice.roll(parts.join(" + "), {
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
    const [actor, item] = await Promise.all([
      api.documents.get<Document<CprActorCommonSystem>>(input.actorId),
      api.documents.get<Document<CprCyberwareSystem>>(input.itemId),
    ]);
    if (!actor) throw new Error(`Actor not found: ${input.actorId}`);
    if (!item || item.type !== "cpr-cyberware" || item.parentId !== input.actorId) {
      throw new Error(`Cyberware ${input.itemId} not found on actor ${input.actorId}`);
    }
    if (item.system.core) {
      throw new Error(`Cannot uninstall core cyberware ${item.name}.`);
    }

    const ownedItems = await listActorOwnedItems(api, input.actorId);
    const allDocs: Document[] = [actor, ...ownedItems];
    const prevDerived = computeDerivedActorData(actor, ownedItems);
    const wasAtMaxHumanity = actor.system.derivedStats.humanity.value >= prevDerived.humanity.max;

    // Remove from all parent containers
    for (const containerId of getInstalledIn(item.id, allDocs)) {
      await removeFromInstalledList(
        api,
        containerId,
        item.id,
        containerId === input.actorId ? 0 : (item.system.size ?? 0),
      );
    }

    // Recursively uninstall any nested options inside this cyberware
    const nestedIds = getRecursiveInstalledIds(item.id, allDocs);
    const byId = new Map(ownedItems.map((d) => [d.id, d]));
    for (const containerId of [item.id, ...nestedIds]) {
      const containerDoc = containerId === item.id ? item : byId.get(containerId);
      if (!containerDoc) continue;
      const cSys = containerDoc.system as { installedItems?: CprInstalledItems };
      if (cSys.installedItems && cSys.installedItems.list.length > 0) {
        await api.documents.update(containerDoc.id, {
          system: {
            ...containerDoc.system,
            installedItems: {
              ...cSys.installedItems,
              list: [],
              ...(typeof cSys.installedItems.usedSlots === "number" ? { usedSlots: 0 } : {}),
            },
          },
        });
      }
    }

    let derived = await recomputeActorDerived(api, input.actorId);
    if (wasAtMaxHumanity && derived && derived.humanity.max > prevDerived.humanity.max) {
      const freshActor = await api.documents.get<Document<CprActorCommonSystem>>(input.actorId);
      if (freshActor) {
        await api.documents.update(input.actorId, {
          system: {
            ...freshActor.system,
            derivedStats: {
              ...freshActor.system.derivedStats,
              humanity: {
                ...freshActor.system.derivedStats.humanity,
                value: derived.humanity.max,
              },
            },
          },
        });
        derived = await recomputeActorDerived(api, input.actorId);
      }
    }

    return { uninstalled: true, itemId: item.id, nestedUninstalled: nestedIds, derived };
  });

  // 7b. cpr:installItem
  api.rpc.register<{ actorId: string; itemId: string; targetId: string }>(
    "cpr:installItem",
    async (input) => {
      const actor = await api.documents.get<Document<CprActorCommonSystem>>(input.actorId);
      if (!actor) throw new Error(`Actor not found: ${input.actorId}`);

      const ownedItems = await listActorOwnedItems(api, input.actorId);
      const allDocs: Document[] = [actor, ...ownedItems];
      const item = ownedItems.find((d) => d.id === input.itemId);
      if (!item) throw new Error(`Item ${input.itemId} not found on actor ${input.actorId}`);

      const target =
        input.targetId === actor.id ? actor : ownedItems.find((d) => d.id === input.targetId);
      if (!target) {
        throw new Error(`Target container ${input.targetId} not found on actor ${input.actorId}`);
      }

      const existingContainer = getInstalledContainer(item.id, allDocs);
      if (existingContainer) {
        if (existingContainer.id === target.id) {
          const derived = await recomputeActorDerived(api, input.actorId);
          return { installed: true, itemId: item.id, targetId: target.id, derived };
        }
        if (
          item.type === "cpr-ammo" &&
          target.type === "cpr-weapon" &&
          existingContainer.type === "cpr-weapon"
        ) {
          const oldWepSys = existingContainer.system as unknown as CprWeaponSystem;
          const bullets = Math.max(0, oldWepSys.magazine?.value ?? 0);
          if (bullets > 0) {
            const ammoSys = item.system as unknown as CprAmmoSystem;
            await api.documents.update(item.id, {
              system: { ...ammoSys, amount: (ammoSys.amount ?? 0) + bullets },
            });
          }
          const nextOldList = (oldWepSys.installedItems?.list ?? []).filter((id) => id !== item.id);
          await api.documents.update(existingContainer.id, {
            system: {
              ...oldWepSys,
              installedItems: {
                ...oldWepSys.installedItems,
                list: nextOldList,
              },
              magazine: {
                ...oldWepSys.magazine,
                value: 0,
                ammoData: null,
              },
            },
          });
        } else {
          throw new Error(`${item.name} is already installed in ${existingContainer.name}.`);
        }
      }

      const freshOwned = await listActorOwnedItems(api, input.actorId);
      const freshDocs: Document[] = [actor, ...freshOwned];
      let freshTarget =
        target.id === actor.id ? actor : freshOwned.find((d) => d.id === target.id) ?? target;
      const freshItem = freshOwned.find((d) => d.id === item.id) ?? item;

      // If loading ammo into a weapon that already has different ammo loaded, unload it first
      if (freshTarget.type === "cpr-weapon" && freshItem.type === "cpr-ammo") {
        const previousAmmo = getLoadedAmmo(freshTarget, freshDocs);
        if (previousAmmo && previousAmmo.id !== freshItem.id) {
          const wepSys = freshTarget.system as unknown as CprWeaponSystem;
          const bullets = Math.max(0, wepSys.magazine?.value ?? 0);
          if (bullets > 0) {
            await api.documents.update(previousAmmo.id, {
              system: {
                ...previousAmmo.system,
                amount: (previousAmmo.system.amount ?? 0) + bullets,
              },
            });
          }
          const nextList = (wepSys.installedItems?.list ?? []).filter(
            (id) => id !== previousAmmo.id,
          );
          freshTarget = await api.documents.update(freshTarget.id, {
            system: {
              ...wepSys,
              installedItems: {
                ...wepSys.installedItems,
                list: nextList,
              },
              magazine: {
                ...wepSys.magazine,
                value: 0,
                ammoData: null,
              },
            },
          });
        }
      }

      const refreshedOwned = await listActorOwnedItems(api, input.actorId);
      const refreshedDocs: Document[] = [actor, ...refreshedOwned];
      const check = canInstall(freshTarget, freshItem, refreshedDocs);
      if (!check.ok) {
        throw new Error(check.reason);
      }

      const targetSys = freshTarget.system as Record<string, unknown>;
      const targetInstalled = targetSys.installedItems as CprInstalledItems;
      const nextList = [...targetInstalled.list, freshItem.id];
      const previewTarget: Document = {
        ...freshTarget,
        system: {
          ...targetSys,
          installedItems: { ...targetInstalled, list: nextList },
        },
      };
      const nextUsedSlots = getUsedInstallSlots(previewTarget, refreshedDocs);

      const nextTargetSystem: Record<string, unknown> = {
        ...targetSys,
        installedItems: {
          ...targetInstalled,
          list: nextList,
          usedSlots: nextUsedSlots,
        },
      };
      if (freshTarget.type === "cpr-weapon" && freshItem.type === "cpr-ammo") {
        const wepSys = targetSys as unknown as CprWeaponSystem;
        const ammoSys = freshItem.system as unknown as CprAmmoSystem;
        nextTargetSystem.magazine = {
          ...wepSys.magazine,
          ammoData: { name: freshItem.name, variety: ammoSys.variety },
        };
      }

      await api.documents.update(freshTarget.id, { system: nextTargetSystem });

      // Inherit equipped state if container is equipped
      const targetEquipped = (targetSys as { equipped?: string }).equipped;
      if (targetEquipped === "equipped" && "equipped" in (freshItem.system as Record<string, unknown>)) {
        await api.documents.update(freshItem.id, {
          system: {
            ...freshItem.system,
            equipped: "equipped",
          },
        });
      }

      const derived = await recomputeActorDerived(api, input.actorId);
      return { installed: true, itemId: freshItem.id, targetId: freshTarget.id, derived };
    },
  );

  // 7c. cpr:uninstallItem
  api.rpc.register<{ actorId: string; itemId: string; targetId?: string }>(
    "cpr:uninstallItem",
    async (input) => {
      const actor = await api.documents.get<Document<CprActorCommonSystem>>(input.actorId);
      if (!actor) throw new Error(`Actor not found: ${input.actorId}`);

      const ownedItems = await listActorOwnedItems(api, input.actorId);
      const allDocs: Document[] = [actor, ...ownedItems];
      const item = ownedItems.find((d) => d.id === input.itemId);
      if (!item) throw new Error(`Item ${input.itemId} not found on actor ${input.actorId}`);

      const container = input.targetId
        ? allDocs.find((d) => d.id === input.targetId)
        : getInstalledContainer(item.id, allDocs);
      if (!container) {
        throw new Error(`${item.name} is not installed in any container.`);
      }

      const cSys = container.system as Record<string, unknown>;
      const cInstalled = cSys.installedItems as CprInstalledItems | undefined;
      if (!cInstalled || !cInstalled.list.includes(item.id)) {
        throw new Error(`${item.name} is not installed in ${container.name}.`);
      }

      const nextList = cInstalled.list.filter((id) => id !== item.id);
      const previewContainer: Document = {
        ...container,
        system: {
          ...cSys,
          installedItems: { ...cInstalled, list: nextList },
        },
      };
      const nextUsedSlots = getUsedInstallSlots(previewContainer, allDocs);
      const nextContainerSystem: Record<string, unknown> = {
        ...cSys,
        installedItems: {
          ...cInstalled,
          list: nextList,
          usedSlots: nextUsedSlots,
        },
      };

      let updatedItemSystem: Record<string, unknown> = {
        ...(item.system as Record<string, unknown>),
      };

      // Unload ammo back into ammo stack when uninstalling ammo from a weapon
      if (container.type === "cpr-weapon" && item.type === "cpr-ammo") {
        const wepSys = cSys as unknown as CprWeaponSystem;
        const bullets = Math.max(0, wepSys.magazine?.value ?? 0);
        if (bullets > 0) {
          updatedItemSystem.amount = ((updatedItemSystem.amount as number) ?? 0) + bullets;
        }
        nextContainerSystem.magazine = {
          ...wepSys.magazine,
          value: 0,
          ammoData: null,
        };
      }

      // Clamp weapon magazine if removing a magazine upgrade reduces capacity
      if (container.type === "cpr-weapon" && item.type === "cpr-item-upgrade") {
        const wepSys = cSys as unknown as CprWeaponSystem;
        const newCap = getMagazineCapacity(previewContainer, allDocs);
        const curMag = Math.max(0, wepSys.magazine?.value ?? 0);
        if (curMag > newCap) {
          const excess = curMag - newCap;
          const loadedAmmo = getLoadedAmmo(previewContainer, allDocs);
          if (loadedAmmo) {
            await api.documents.update(loadedAmmo.id, {
              system: {
                ...loadedAmmo.system,
                amount: (loadedAmmo.system.amount ?? 0) + excess,
              },
            });
          }
          nextContainerSystem.magazine = {
            ...wepSys.magazine,
            value: newCap,
          };
        }
      }

      // Derez program when uninstalled
      if (item.type === "cpr-program" && Boolean(updatedItemSystem.isRezzed)) {
        updatedItemSystem.isRezzed = false;
      }

      if (updatedItemSystem.equipped === "equipped") {
        updatedItemSystem.equipped = "carried";
      }

      await api.documents.update(container.id, { system: nextContainerSystem });
      await api.documents.update(item.id, { system: updatedItemSystem });

      const derived = await recomputeActorDerived(api, input.actorId);
      return { uninstalled: true, itemId: item.id, targetId: container.id, derived };
    },
  );

  // 7d. cpr:loadWeaponAmmo
  api.rpc.register<{ actorId: string; weaponId: string; ammoId: string | null }>(
    "cpr:loadWeaponAmmo",
    async (input) => {
      const actor = await api.documents.get<Document<CprActorCommonSystem>>(input.actorId);
      if (!actor) throw new Error(`Actor not found: ${input.actorId}`);

      const ownedItems = await listActorOwnedItems(api, input.actorId);
      const allDocs: Document[] = [actor, ...ownedItems];
      const weapon = ownedItems.find(
        (d): d is Document<CprWeaponSystem> =>
          d.id === input.weaponId && d.type === "cpr-weapon",
      );
      if (!weapon) throw new Error(`Weapon ${input.weaponId} not found on actor ${input.actorId}`);

      const currentlyLoaded = getLoadedAmmo(weapon, allDocs);
      if (input.ammoId === null) {
        if (currentlyLoaded) {
          const bullets = Math.max(0, weapon.system.magazine?.value ?? 0);
          if (bullets > 0) {
            await api.documents.update(currentlyLoaded.id, {
              system: {
                ...currentlyLoaded.system,
                amount: (currentlyLoaded.system.amount ?? 0) + bullets,
              },
            });
          }
          const nextList = weapon.system.installedItems.list.filter(
            (id) => id !== currentlyLoaded.id,
          );
          await api.documents.update(weapon.id, {
            system: {
              ...weapon.system,
              installedItems: {
                ...weapon.system.installedItems,
                list: nextList,
              },
              magazine: {
                ...weapon.system.magazine,
                value: 0,
                ammoData: null,
              },
            },
          });
        }
        const derived = await recomputeActorDerived(api, input.actorId);
        return { weaponId: weapon.id, ammoId: null, derived };
      }

      const ammo = ownedItems.find(
        (d): d is Document<CprAmmoSystem> => d.id === input.ammoId && d.type === "cpr-ammo",
      );
      if (!ammo) throw new Error(`Ammo ${input.ammoId} not found on actor ${input.actorId}`);

      const allowedVarieties = weapon.system.ammoVariety ?? [];
      if (allowedVarieties.length > 0 && !allowedVarieties.includes(ammo.system.variety)) {
        throw new Error(
          `Ammo variety "${ammo.system.variety}" is not compatible with ${weapon.name}.`,
        );
      }

      // Unload previous ammo from this weapon if switching
      let nextList = [...weapon.system.installedItems.list];
      let nextMag = { ...weapon.system.magazine };
      if (currentlyLoaded && currentlyLoaded.id !== ammo.id) {
        const bullets = Math.max(0, weapon.system.magazine?.value ?? 0);
        if (bullets > 0) {
          await api.documents.update(currentlyLoaded.id, {
            system: {
              ...currentlyLoaded.system,
              amount: (currentlyLoaded.system.amount ?? 0) + bullets,
            },
          });
        }
        nextList = nextList.filter((id) => id !== currentlyLoaded.id);
        nextMag = { ...nextMag, value: 0, ammoData: null };
      }

      // Detach ammo from any other weapon it was previously loaded into
      const otherContainer = getInstalledContainer(ammo.id, allDocs);
      if (otherContainer && otherContainer.id !== weapon.id && otherContainer.type === "cpr-weapon") {
        const otherSys = otherContainer.system as unknown as CprWeaponSystem;
        const otherBullets = Math.max(0, otherSys.magazine?.value ?? 0);
        if (otherBullets > 0) {
          await api.documents.update(ammo.id, {
            system: {
              ...ammo.system,
              amount: (ammo.system.amount ?? 0) + otherBullets,
            },
          });
        }
        await api.documents.update(otherContainer.id, {
          system: {
            ...otherSys,
            installedItems: {
              ...otherSys.installedItems,
              list: otherSys.installedItems.list.filter((id) => id !== ammo.id),
            },
            magazine: {
              ...otherSys.magazine,
              value: 0,
              ammoData: null,
            },
          },
        });
      }

      if (!nextList.includes(ammo.id)) {
        nextList.push(ammo.id);
      }
      await api.documents.update(weapon.id, {
        system: {
          ...weapon.system,
          installedItems: {
            ...weapon.system.installedItems,
            list: nextList,
          },
          magazine: {
            ...nextMag,
            ammoData: { name: ammo.name, variety: ammo.system.variety },
          },
        },
      });

      if (weapon.system.equipped === "equipped" && "equipped" in ammo.system) {
        await api.documents.update(ammo.id, {
          system: {
            ...ammo.system,
            equipped: "equipped",
          },
        });
      }

      const derived = await recomputeActorDerived(api, input.actorId);
      return { weaponId: weapon.id, ammoId: ammo.id, derived };
    },
  );

  // 7e. cpr:reloadWeapon
  api.rpc.register<{ actorId: string; weaponId: string }>(
    "cpr:reloadWeapon",
    async (input) => {
      const actor = await api.documents.get<Document<CprActorCommonSystem>>(input.actorId);
      if (!actor) throw new Error(`Actor not found: ${input.actorId}`);

      const ownedItems = await listActorOwnedItems(api, input.actorId);
      const allDocs: Document[] = [actor, ...ownedItems];
      const weapon = ownedItems.find(
        (d): d is Document<CprWeaponSystem> =>
          d.id === input.weaponId && d.type === "cpr-weapon",
      );
      if (!weapon) throw new Error(`Weapon ${input.weaponId} not found on actor ${input.actorId}`);

      const loadedAmmo = getLoadedAmmo(weapon, allDocs);
      if (!loadedAmmo) {
        throw new Error(`No ammo loaded in ${weapon.name}.`);
      }

      const capacity = getMagazineCapacity(weapon, allDocs);
      const current = Math.max(0, weapon.system.magazine?.value ?? 0);
      const needed = Math.max(0, capacity - current);
      const available = Math.max(0, loadedAmmo.system.amount ?? 0);
      const toLoad = Math.min(needed, available);

      if (toLoad > 0) {
        await api.documents.update(loadedAmmo.id, {
          system: {
            ...loadedAmmo.system,
            amount: available - toLoad,
          },
        });
        await api.documents.update(weapon.id, {
          system: {
            ...weapon.system,
            magazine: {
              ...weapon.system.magazine,
              value: current + toLoad,
              ammoData: { name: loadedAmmo.name, variety: loadedAmmo.system.variety },
            },
          },
        });
      }

      const derived = await recomputeActorDerived(api, input.actorId);
      return {
        weaponId: weapon.id,
        ammoId: loadedAmmo.id,
        loaded: toLoad,
        magazineValue: current + toLoad,
        magazineMax: capacity,
        derived,
      };
    },
  );

  // 7f. cpr:rezProgram
  api.rpc.register<{ actorId: string; programId: string; rezzed: boolean }>(
    "cpr:rezProgram",
    async (input) => {
      const actor = await api.documents.get<Document<CprActorCommonSystem>>(input.actorId);
      if (!actor) throw new Error(`Actor not found: ${input.actorId}`);

      const ownedItems = await listActorOwnedItems(api, input.actorId);
      const allDocs: Document[] = [actor, ...ownedItems];
      const program = ownedItems.find(
        (d): d is Document<CprProgramSystem> =>
          d.id === input.programId && d.type === "cpr-program",
      );
      if (!program) {
        throw new Error(`Program ${input.programId} not found on actor ${input.actorId}`);
      }

      const container = getInstalledContainer(program.id, allDocs);
      if (!container || container.type !== "cpr-cyberdeck") {
        throw new Error(`Program ${program.name} must be installed in a Cyberdeck.`);
      }
      if (input.rezzed && (container.system as { equipped?: string }).equipped !== "equipped") {
        throw new Error(`Cyberdeck ${container.name} must be equipped to rez programs.`);
      }

      await api.documents.update(program.id, {
        system: {
          ...program.system,
          isRezzed: input.rezzed,
        },
      });

      const derived = await recomputeActorDerived(api, input.actorId);
      return { programId: program.id, isRezzed: input.rezzed, derived };
    },
  );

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
      ledger: updatedLedger,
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

    let weaponToConsume: Document<CprWeaponSystem> | null = null;
    let ammoCost = 0;
    if (kind === "attack" && input.weaponId) {
      const weapon = await api.documents.get<Document<CprWeaponSystem>>(input.weaponId);
      if (weapon && weapon.parentId === actor.id && weapon.type === "cpr-weapon") {
        const wSys = weapon.system;
        const hasMag = Boolean(
          wSys.isRanged && ((wSys.magazine?.max ?? 0) > 0 || Boolean(wSys.magazine?.ammoData)),
        );
        if (hasMag) {
          ammoCost = getFireModeAmmoCost(input.fireMode ?? "single", true);
          const magVal = wSys.magazine?.value ?? 0;
          if (magVal < ammoCost) {
            throw new Error(
              `Not enough ammo in ${weapon.name} (need ${ammoCost}, have ${magVal}).`,
            );
          }
          weaponToConsume = weapon;
        }
      }
    }

    const canSpendLuck = isD10 && kind !== "deathSave";
    const requestedLuck = Math.max(0, Math.floor(input.luckSpent ?? 0));
    const currentLuck = actor.system.stats?.luck?.value ?? 0;
    const luckSpent = canSpendLuck ? Math.min(requestedLuck, Math.max(0, currentLuck)) : 0;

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

      if (kind === "deathSave") {
        followUpDie = null;
        diceValues = [initialDie];
        isCritSuccess = false;
        isCritFailure = initialDie === 10;

        const ownedForSave = isDerivedActorType(actor.type)
          ? await listActorOwnedItems(api, actor.id)
          : [];
        const derivedForSave = isDerivedActorType(actor.type)
          ? computeDerivedActorData(actor, ownedForSave)
          : null;
        const bodyVal =
          targetNumber ??
          derivedForSave?.effectiveStats.body ??
          actor.system.stats?.body?.value ??
          0;
        const penalty =
          derivedForSave?.deathSave.value ??
          actor.system.derivedStats?.deathSave?.value ??
          0;

        targetNumber = bodyVal;
        total = initialDie + penalty + situationalMod;
        success = initialDie !== 10 && total < bodyVal;
        modifiers.length = 0;
        if (penalty !== 0) modifiers.push({ label: "Death Save Penalty", value: penalty });
        if (situationalMod !== 0) modifiers.push({ label: "Situational", value: situationalMod });
        const dsMod = penalty + situationalMod;
        formula =
          dsMod === 0
            ? "1d10"
            : `1d10 ${dsMod >= 0 ? "+" : "-"} ${Math.abs(dsMod)}`;

        if (success && isDerivedActorType(actor.type)) {
          const prevDeathSave = actor.system.derivedStats?.deathSave ?? {
            basePenalty: derivedForSave?.deathSave.basePenalty ?? 0,
            penalty: 0,
            value: 0,
          };
          const nextPenalty = (prevDeathSave.penalty ?? 0) + 1;
          await api.documents.update(actor.id, {
            system: {
              ...actor.system,
              derivedStats: {
                ...actor.system.derivedStats,
                deathSave: {
                  ...prevDeathSave,
                  penalty: nextPenalty,
                  value: (prevDeathSave.basePenalty ?? 0) + nextPenalty,
                },
              },
            },
          });
          await recomputeActorDerived(api, actor.id);
        }
      } else {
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

    if (weaponToConsume && ammoCost > 0) {
      const wSys = weaponToConsume.system;
      const nextMagVal = Math.max(0, (wSys.magazine?.value ?? 0) - ammoCost);
      await api.documents.update(weaponToConsume.id, {
        system: {
          ...wSys,
          magazine: {
            ...wSys.magazine,
            value: nextMagVal,
          },
        },
      });
    }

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

    const ownedForDmg = await listActorOwnedItems(api, actor.id);
    let armorSpBefore = armorRef?.value ?? 0;

    if (armorRef?.id) {
      const found = ownedForDmg.find((d) => d.id === armorRef.id);
      if (found && found.type === "cpr-armor") {
        const eff = getEffectiveArmorStats(found as Document<CprArmorSystem>, ownedForDmg);
        if (location === "head") {
          armorSpBefore = eff.headCurrent;
        } else if (location === "body") {
          armorSpBefore = eff.bodyCurrent;
        } else {
          armorSpBefore = eff.shieldCurrent;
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

    // Ablate all equipped armors covering the hit location on penetration
    if (dmg.spAblated > 0) {
      const equippedCovering = ownedForDmg.filter((d): d is Document<CprArmorSystem> => {
        if (d.type !== "cpr-armor" || d.system.equipped !== "equipped") return false;
        if (location === "head") return d.system.isHeadLocation;
        if (location === "body") return d.system.isBodyLocation;
        return d.system.isShield;
      });
      for (const eqArmor of equippedCovering) {
        const eff = getEffectiveArmorStats(eqArmor, ownedForDmg);
        if (location === "head") {
          const nextAblation = Math.min(
            eff.headSp,
            eqArmor.system.headLocation.ablation + dmg.spAblated,
          );
          await api.documents.update(eqArmor.id, {
            system: {
              ...eqArmor.system,
              headLocation: { ...eqArmor.system.headLocation, ablation: nextAblation },
            },
          });
        } else if (location === "body") {
          const nextAblation = Math.min(
            eff.bodySp,
            eqArmor.system.bodyLocation.ablation + dmg.spAblated,
          );
          await api.documents.update(eqArmor.id, {
            system: {
              ...eqArmor.system,
              bodyLocation: { ...eqArmor.system.bodyLocation, ablation: nextAblation },
            },
          });
        } else {
          const nextVal = Math.max(0, eff.shieldCurrent - dmg.spAblated);
          await api.documents.update(eqArmor.id, {
            system: {
              ...eqArmor.system,
              shieldHitPoints: { ...eqArmor.system.shieldHitPoints, value: nextVal },
            },
          });
        }
      }
    }

    // Apply HP loss to actor (or REZ loss for Black ICE / Demons)
    const isNetActor = actor.type === "cpr-black-ice" || actor.type === "cpr-demon";
    const sourceName = input.sourceName?.trim() || "Attack";
    let hpBefore = 0;
    let hpAfter = 0;

    if (isNetActor) {
      const netSys = actor.system as unknown as CprBlackIceSystem | CprDemonSystem;
      hpBefore = netSys.stats?.rez?.value ?? 0;
      hpAfter = Math.max(0, hpBefore - dmg.hpDamage);
      if (dmg.hpDamage > 0) {
        await api.documents.update(actor.id, {
          system: {
            ...netSys,
            stats: {
              ...netSys.stats,
              rez: {
                ...netSys.stats.rez,
                value: hpAfter,
              },
            },
          },
        });
      }
    } else {
      hpBefore = actor.system.derivedStats?.hp?.value ?? 0;
      hpAfter = Math.max(0, hpBefore - dmg.hpDamage);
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

  // 11. cpr:setFireMode
  api.rpc.register<SetFireModeInput>("cpr:setFireMode", async (input) => {
    const actor = await api.documents.get<Document<CprActorCommonSystem>>(input.actorId);
    if (!actor) throw new Error(`Actor not found: ${input.actorId}`);
    const prevFlags = actor.flags ?? {};
    const prevCpr = (
      prevFlags["cpr"] && typeof prevFlags["cpr"] === "object" ? prevFlags["cpr"] : {}
    ) as Record<string, unknown>;
    const prevModes = (
      prevCpr["fireModes"] && typeof prevCpr["fireModes"] === "object"
        ? prevCpr["fireModes"]
        : {}
    ) as Record<string, unknown>;

    await api.documents.update(actor.id, {
      flags: {
        ...prevFlags,
        cpr: {
          ...prevCpr,
          fireModes: {
            ...prevModes,
            [input.weaponId]: input.mode,
          },
        },
      },
    });
    return { weaponId: input.weaponId, mode: input.mode };
  });

  // 12. cpr:snortDrug
  api.rpc.register<SnortDrugInput>("cpr:snortDrug", async (input) => {
    const item = await api.documents.get<Document<CprDrugSystem>>(input.itemId);
    if (!item || item.type !== "cpr-drug" || item.parentId !== input.actorId) {
      throw new Error(`Drug ${input.itemId} not found on actor ${input.actorId}`);
    }
    const currentAmount = item.system.amount ?? 0;
    if (currentAmount < 1) {
      throw new Error(`No ${item.name} remaining to consume.`);
    }

    const consumedTarget = (item.system.consumed ?? "None").trim();
    const enableAll = !consumedTarget || consumedTarget.toLowerCase() === "none";
    const existingEffects = readAllEffectsFromFlags(item);
    const updatedEffects = existingEffects.map((eff) => {
      const shouldEnable =
        enableAll || eff.name.trim().toLowerCase() === consumedTarget.toLowerCase();
      if (!shouldEnable) return eff;
      return { ...eff, disabled: false };
    });

    const prevFlags = item.flags ?? {};
    const prevCpr = (
      prevFlags["cpr"] && typeof prevFlags["cpr"] === "object" ? prevFlags["cpr"] : {}
    ) as Record<string, unknown>;

    await api.documents.update(item.id, {
      system: {
        ...item.system,
        amount: currentAmount - 1,
        usage: "snorted",
      },
      flags: {
        ...prevFlags,
        cpr: {
          ...prevCpr,
          effects: updatedEffects,
        },
      },
    });

    const derived = await recomputeActorDerived(api, input.actorId);
    return {
      itemId: item.id,
      amount: currentAmount - 1,
      effectsEnabled: updatedEffects.filter((e) => !e.disabled).length,
      derived,
    };
  });

  // 13. cpr:splitItem
  api.rpc.register<SplitItemInput>("cpr:splitItem", async (input, ctx) => {
    const item = await api.documents.get(input.itemId);
    if (!item || item.parentId !== input.actorId) {
      throw new Error(`Item ${input.itemId} not found on actor ${input.actorId}`);
    }
    const sys = item.system as Record<string, unknown>;
    const currentAmount = typeof sys.amount === "number" ? sys.amount : 1;
    const splitAmount = Math.floor(input.amount);
    if (!Number.isFinite(splitAmount) || splitAmount <= 0 || splitAmount >= currentAmount) {
      throw new Error(`Invalid split amount ${input.amount} (current amount: ${currentAmount}).`);
    }

    await api.documents.update(item.id, {
      system: {
        ...sys,
        amount: currentAmount - splitAmount,
      },
    });

    const newItem = await api.documents.create({
      id: makeId("cpr-item"),
      type: item.type,
      name: item.name,
      parentId: input.actorId,
      ...(item.img ? { img: item.img } : {}),
      system: {
        ...sys,
        amount: splitAmount,
        ...(typeof sys.equipped === "string" ? { equipped: "owned" } : {}),
      },
      flags: item.flags ? structuredClone(item.flags) : {},
      ownership: { default: "OBSERVER", [ctx.userId]: "OWNER" },
      schemaVersion: item.schemaVersion ?? 1,
      migrationStatus: "ok",
    });

    const derived = await recomputeActorDerived(api, input.actorId);
    return { originalId: item.id, newItem, remainingAmount: currentAmount - splitAmount, derived };
  });

  // 14. cpr:listCatalog — returns compendium items + world-level items for a given CPR item type
  api.rpc.register<{ type: CprItemType; query?: string }>(
    "cpr:listCatalog",
    async (input) => {
      const compendiumType = input.type.replace(/^cpr-/, "cpr-compendium-");
      const q = (input.query ?? "").trim().toLowerCase();

      const [compRes, worldRes] = await Promise.all([
        api.documents.list(compendiumType, { limit: 1000 }),
        api.documents.list(input.type, { limit: 1000 }),
      ]);

      const summarize = (doc: Document): string => {
        const s = (doc.system ?? {}) as Record<string, unknown>;
        const parts: string[] = [];
        if (typeof s["damage"] === "string" && s["damage"]) parts.push(`DMG ${s["damage"]}`);
        if (typeof s["variety"] === "string" && s["variety"]) parts.push(s["variety"]);
        if (typeof s["category"] === "string" && s["category"]) parts.push(s["category"]);
        if (typeof s["stat"] === "string" && s["stat"]) parts.push(s["stat"].toUpperCase());
        if (typeof s["type"] === "string" && s["type"]) parts.push(s["type"]);
        const head = s["headLocation"] as { sp?: number } | undefined;
        const body = s["bodyLocation"] as { sp?: number } | undefined;
        if (head?.sp) parts.push(`Cabeza SP ${head.sp}`);
        if (body?.sp) parts.push(`Cuerpo SP ${body.sp}`);
        const price = s["price"] as { market?: number } | undefined;
        if (price?.market) parts.push(`${price.market} eb`);
        return parts.slice(0, 3).join(" · ");
      };

      const entries: Array<{
        id: string;
        type: string;
        source: "compendium" | "world";
        name: string;
        img?: string;
        summary: string;
        defaultAmount?: number;
      }> = [];

      const readAmount = (doc: Document): number | undefined => {
        const raw = (doc.system as Record<string, unknown> | undefined)?.["amount"];
        return typeof raw === "number" && Number.isFinite(raw) && raw > 0
          ? Math.floor(raw)
          : undefined;
      };

      for (const doc of worldRes.items) {
        if (doc.parentId) continue; // exclude items already owned by actors
        if (q && !doc.name.toLowerCase().includes(q)) continue;
        const defaultAmount = readAmount(doc);
        entries.push({
          id: doc.id,
          type: doc.type,
          source: "world",
          name: doc.name,
          ...(doc.img ? { img: doc.img } : {}),
          summary: summarize(doc),
          ...(defaultAmount !== undefined ? { defaultAmount } : {}),
        });
      }

      for (const doc of compRes.items) {
        if (q && !doc.name.toLowerCase().includes(q)) continue;
        const defaultAmount = readAmount(doc);
        entries.push({
          id: doc.id,
          type: doc.type,
          source: "compendium",
          name: doc.name,
          ...(doc.img ? { img: doc.img } : {}),
          summary: summarize(doc),
          ...(defaultAmount !== undefined ? { defaultAmount } : {}),
        });
      }

      entries.sort((a, b) => a.name.localeCompare(b.name));
      return { items: entries };
    },
  );

  // 14b. cpr:recomputeActor — recalculates derived stats after direct item edits
  api.rpc.register<{ actorId: string }>(
    "cpr:recomputeActor",
    async (input) => {
      await recomputeActorDerived(api, input.actorId);
      return { ok: true };
    },
  );

  // 15. cpr:importItem — clones a compendium or world item into an actor (stacking if applicable)
  api.rpc.register<{
    actorId: string;
    sourceId: string;
    targetType: CprItemType;
    amount?: number;
  }>(
    "cpr:importItem",
    async (input, ctx) => {
      const actor = await api.documents.get(input.actorId);
      if (!actor) throw new Error(`Actor not found: ${input.actorId}`);

      const source = await api.documents.get(input.sourceId);
      if (!source) throw new Error(`Source item not found: ${input.sourceId}`);

      const rawSys =
        source.system && typeof source.system === "object"
          ? (structuredClone(source.system) as Record<string, unknown>)
          : {};
      delete rawSys["folder"];

      const stackableTypes: readonly string[] = [
        "cpr-ammo",
        "cpr-drug",
        "cpr-gear",
        "cpr-clothing",
      ];
      const isStackable = stackableTypes.includes(input.targetType);
      const requestedAmount =
        typeof input.amount === "number" && Number.isFinite(input.amount) && input.amount >= 1
          ? Math.floor(input.amount)
          : undefined;

      if (isStackable) {
        const addAmount =
          requestedAmount ??
          (typeof rawSys["amount"] === "number" && Number.isFinite(rawSys["amount"]) && rawSys["amount"] >= 1
            ? Math.floor(rawSys["amount"])
            : 1);
        rawSys["amount"] = addAmount;

        // Merge into an existing matching stack on the actor to avoid duplicate rows
        const existingRes = await api.documents.list(input.targetType, {
          parentId: input.actorId,
          limit: 1000,
        });
        const srcVariety = typeof rawSys["variety"] === "string" ? rawSys["variety"] : "";
        const srcSubType = typeof rawSys["type"] === "string" ? rawSys["type"] : "";
        const match = existingRes.items.find((doc) => {
          if (doc.name !== source.name) return false;
          if (input.targetType === "cpr-ammo") {
            const ds = (doc.system ?? {}) as Record<string, unknown>;
            const dv = typeof ds["variety"] === "string" ? ds["variety"] : "";
            const dt = typeof ds["type"] === "string" ? ds["type"] : "";
            return dv === srcVariety && dt === srcSubType;
          }
          return true;
        });

        if (match) {
          const ms = (match.system ?? {}) as Record<string, unknown>;
          const prevAmount =
            typeof ms["amount"] === "number" && Number.isFinite(ms["amount"])
              ? Math.max(0, Math.floor(ms["amount"]))
              : 0;
          const updated = await api.documents.update(match.id, {
            system: {
              ...ms,
              amount: prevAmount + addAmount,
            },
          });
          const derived = await recomputeActorDerived(api, input.actorId);
          return { item: updated, derived, stacked: true, amount: addAmount };
        }
      }

      const img =
        typeof source.img === "string" && source.img.length > 0 ? source.img : undefined;

      const created = await api.documents.create({
        id: makeId(input.targetType),
        type: input.targetType,
        name: source.name,
        parentId: input.actorId,
        ...(img ? { img } : {}),
        system: rawSys,
        flags: source.flags ? structuredClone(source.flags) : {},
        ownership: { default: "OBSERVER", [ctx.userId]: "OWNER" },
        schemaVersion: 1,
        migrationStatus: "ok",
      });

      const derived = await recomputeActorDerived(api, input.actorId);
      return {
        item: created,
        derived,
        stacked: false,
        ...(isStackable ? { amount: rawSys["amount"] } : {}),
      };
    },
  );
}

export interface SetFireModeInput {
  actorId: string;
  weaponId: string;
  mode: CprFireMode;
}

export interface SnortDrugInput {
  actorId: string;
  itemId: string;
}

export interface SplitItemInput {
  actorId: string;
  itemId: string;
  amount: number;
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

const CPR_DEFAULT_PACKS_VERSION = 3;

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
        const patch: Partial<Document> = {};
        if (folderId && !existingSys["folder"]) {
          patch.system = { ...existingSys, folder: folderId };
        }
        const incomingEffects = (
          item.flags as { cpr?: { effects?: unknown[] } } | undefined
        )?.cpr?.effects;
        const existingEffects = (
          existing.flags as { cpr?: { effects?: unknown[] } } | undefined
        )?.cpr?.effects;
        if (
          Array.isArray(incomingEffects) &&
          incomingEffects.length > 0 &&
          (!Array.isArray(existingEffects) || existingEffects.length === 0)
        ) {
          patch.flags = {
            ...(existing.flags ?? {}),
            ...(item.flags as Record<string, Record<string, unknown>>),
          };
        }
        if (patch.system || patch.flags) {
          await api.documents.update(existing.id, patch);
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
  weaponId?: string;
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
      const typedActor = actor as Document<CprActorCommonSystem>;
      const owned = await listActorOwnedItems(api, typedActor.id);
      const derived = computeDerivedActorData(typedActor, owned);
      const initBase = derived.effectiveStats.ref + derived.bonuses.initiative;
      const settings = await loadCprWorldSettings(api);
      const woundPenalty = !settings.woundPenaltyEnabled
        ? 0
        : derived.currentWoundState === "mortallyWounded"
          ? -4
          : derived.currentWoundState === "seriouslyWounded"
            ? -2
            : 0;
      return {
        ...payload,
        formula: "1d10",
        modifier: initBase + woundPenalty,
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
