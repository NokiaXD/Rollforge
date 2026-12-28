import type { Document } from "@rollforge/protocol";
import type {
  CprActorCommonSystem,
  CprAmmoSystem,
  CprArmorSystem,
  CprInstalledItems,
  CprItemUpgradeSystem,
  CprUpgradeModifier,
  CprWeaponSystem,
} from "./datamodels";

const ITEM_TYPE_TO_ALLOWED_KEY: Record<string, string> = {
  "cpr-weapon": "weapon",
  "cpr-armor": "armor",
  "cpr-ammo": "ammo",
  "cpr-cyberware": "cyberware",
  "cpr-cyberdeck": "cyberdeck",
  "cpr-program": "program",
  "cpr-item-upgrade": "itemUpgrade",
  "cpr-gear": "gear",
  "cpr-clothing": "clothing",
  "cpr-vehicle": "vehicle",
};

export function toAllowedItemTypeKey(docType: string): string {
  return ITEM_TYPE_TO_ALLOWED_KEY[docType] ?? docType.replace(/^cpr-/, "");
}

function getInstalledItemsData(doc: Document): CprInstalledItems | undefined {
  const sys = doc.system as { installedItems?: CprInstalledItems } | undefined;
  if (!sys?.installedItems || !Array.isArray(sys.installedItems.list)) {
    return undefined;
  }
  return sys.installedItems;
}

/**
 * Returns true if `itemId` appears in any container's `installedItems.list`.
 */
export function isInstalled(itemId: string, docs: readonly Document[]): boolean {
  for (const doc of docs) {
    const installed = getInstalledItemsData(doc);
    if (installed && installed.list.includes(itemId)) {
      return true;
    }
  }
  return false;
}

/**
 * Returns the IDs of all containers in `docs` whose `installedItems.list` contains `itemId`.
 */
export function getInstalledIn(itemId: string, docs: readonly Document[]): string[] {
  const containers: string[] = [];
  for (const doc of docs) {
    const installed = getInstalledItemsData(doc);
    if (installed && installed.list.includes(itemId)) {
      containers.push(doc.id);
    }
  }
  return containers;
}

/**
 * Returns the first container Document in `docs` whose `installedItems.list` contains `itemId`, if any.
 */
export function getInstalledContainer(
  itemId: string,
  docs: readonly Document[],
): Document | undefined {
  const containerId = getInstalledIn(itemId, docs)[0];
  return containerId ? docs.find((d) => d.id === containerId) : undefined;
}

/**
 * Walks up container chains to determine whether `itemId` is installed in `actorId`
 * (either directly in the actor's `installedItems.list` or inside an installed container).
 */
export function isInstalledInActor(
  itemId: string,
  actorId: string,
  docs: readonly Document[],
): boolean {
  const visited = new Set<string>();
  const queue: string[] = [itemId];

  while (queue.length > 0) {
    const currentId = queue.shift()!;
    if (visited.has(currentId)) continue;
    visited.add(currentId);

    const parents = getInstalledIn(currentId, docs);
    for (const parentId of parents) {
      if (parentId === actorId) return true;
      if (!visited.has(parentId)) {
        queue.push(parentId);
      }
    }
  }

  return false;
}

/**
 * BFS over `installedItems.list` returning all descendant installed item IDs (excluding `containerId` itself).
 */
export function getRecursiveInstalledIds(
  containerId: string,
  docs: readonly Document[],
): string[] {
  const byId = new Map(docs.map((d) => [d.id, d]));
  const result: string[] = [];
  const visited = new Set<string>([containerId]);
  const queue: string[] = [containerId];

  while (queue.length > 0) {
    const currentId = queue.shift()!;
    const currentDoc = byId.get(currentId);
    if (!currentDoc) continue;
    const installed = getInstalledItemsData(currentDoc);
    if (!installed) continue;

    for (const childId of installed.list) {
      if (visited.has(childId)) continue;
      visited.add(childId);
      result.push(childId);
      queue.push(childId);
    }
  }

  return result;
}

export function getInstalledUpgrades(
  item: Document,
  docs: readonly Document[],
): Document<CprItemUpgradeSystem>[] {
  const installed = getInstalledItemsData(item);
  if (!installed) return [];
  const byId = new Map(docs.map((d) => [d.id, d]));
  const upgrades: Document<CprItemUpgradeSystem>[] = [];
  for (const childId of installed.list) {
    const child = byId.get(childId);
    if (child && child.type === "cpr-item-upgrade") {
      upgrades.push(child as Document<CprItemUpgradeSystem>);
    }
  }
  return upgrades;
}

export interface UpgradeValueSummary {
  modifier: number;
  override: number | null;
}

export function getTotalUpgradeValues(
  item: Document,
  dataPoint: keyof CprItemUpgradeSystem["modifiers"],
  docs: readonly Document[],
): UpgradeValueSummary {
  const upgrades = getInstalledUpgrades(item, docs);
  let modifier = 0;
  let override: number | null = null;

  for (const upg of upgrades) {
    if (dataPoint === "secondaryWeapon") continue;
    const mod = upg.system.modifiers?.[dataPoint] as CprUpgradeModifier | undefined;
    if (!mod || typeof mod.value !== "number") continue;
    if (mod.type === "override") {
      if (override === null || mod.value > override) {
        override = mod.value;
      }
    } else {
      modifier += mod.value;
    }
  }

  return { modifier, override };
}

export function applyUpgradeValue(
  baseValue: number,
  summary: UpgradeValueSummary,
): number {
  if (summary.override !== null) return summary.override;
  return baseValue + summary.modifier;
}

export function getEffectiveInstallSlots(
  container: Document,
  docs: readonly Document[],
): number {
  const installed = getInstalledItemsData(container);
  const baseSlots = installed?.slots ?? 0;
  const summary = getTotalUpgradeValues(container, "slots", docs);
  return Math.max(0, applyUpgradeValue(baseSlots, summary));
}

export function getUsedInstallSlots(
  container: Document,
  docs: readonly Document[],
): number {
  const installed = getInstalledItemsData(container);
  if (!installed) return 0;
  const byId = new Map(docs.map((d) => [d.id, d]));
  let used = 0;
  for (const childId of installed.list) {
    const child = byId.get(childId);
    if (!child) continue;
    const size = (child.system as { size?: unknown } | undefined)?.size;
    used += typeof size === "number" ? Math.max(0, size) : 1;
  }
  return used;
}

export function getAvailableInstallSlots(
  container: Document,
  docs: readonly Document[],
): number {
  return Math.max(
    0,
    getEffectiveInstallSlots(container, docs) - getUsedInstallSlots(container, docs),
  );
}

export function canInstall(
  container: Document,
  item: Document,
  docs: readonly Document[],
): { ok: true } | { ok: false; reason: string } {
  if (container.id === item.id) {
    return { ok: false, reason: "Cannot install an item into itself." };
  }
  const installed = getInstalledItemsData(container);
  if (!installed || !installed.allowed) {
    return { ok: false, reason: `${container.name} cannot hold installed items.` };
  }

  const allowedKey = toAllowedItemTypeKey(item.type);
  if (!installed.allowedTypes.includes(allowedKey)) {
    return {
      ok: false,
      reason: `${container.name} does not allow ${item.type} items.`,
    };
  }

  if (item.type === "cpr-item-upgrade") {
    const upgType = (item.system as Partial<CprItemUpgradeSystem>).type;
    const containerKey = toAllowedItemTypeKey(container.type);
    if (upgType && upgType !== containerKey) {
      return {
        ok: false,
        reason: `Upgrade type "${upgType}" does not match "${containerKey}".`,
      };
    }
  }

  const itemSize = Math.max(
    0,
    typeof (item.system as { size?: unknown } | undefined)?.size === "number"
      ? (item.system as { size: number }).size
      : 1,
  );
  const available = getAvailableInstallSlots(container, docs);
  if (itemSize > available) {
    return {
      ok: false,
      reason: `Not enough slots on ${container.name} (${available} available, ${itemSize} required).`,
    };
  }

  return { ok: true };
}

export function getLoadedAmmo(
  weapon: Document,
  docs: readonly Document[],
): Document<CprAmmoSystem> | null {
  const installed = getInstalledItemsData(weapon);
  if (!installed) return null;
  const byId = new Map(docs.map((d) => [d.id, d]));
  for (const childId of installed.list) {
    const child = byId.get(childId);
    if (child && child.type === "cpr-ammo") {
      return child as Document<CprAmmoSystem>;
    }
  }
  return null;
}

export function getMagazineCapacity(
  weapon: Document,
  docs: readonly Document[],
): number {
  const sys = weapon.system as Partial<CprWeaponSystem>;
  const baseMax = Math.max(0, sys.magazine?.max ?? 0);
  const summary = getTotalUpgradeValues(weapon, "magazine", docs);
  return Math.max(0, applyUpgradeValue(baseMax, summary));
}

export interface EffectiveWeaponStats {
  attackmod: number;
  damage: string;
  rof: number;
  magazineMax: number;
  handsReq: number;
  damageCrit: {
    threshold: number;
    count: number;
    bonus: number;
  };
  loadedAmmo: Document<CprAmmoSystem> | null;
}

export function getEffectiveWeaponStats(
  weapon: Document,
  docs: readonly Document[],
): EffectiveWeaponStats {
  const sys = weapon.system as Partial<CprWeaponSystem>;
  const attackSummary = getTotalUpgradeValues(weapon, "attackmod", docs);
  const rofSummary = getTotalUpgradeValues(weapon, "rof", docs);
  const dmgSummary = getTotalUpgradeValues(weapon, "damage", docs);

  const attackmod = applyUpgradeValue(sys.attackmod ?? 0, attackSummary);
  const rof = Math.max(1, applyUpgradeValue(sys.rof ?? 1, rofSummary));
  const magazineMax = getMagazineCapacity(weapon, docs);
  const handsReq = Math.max(0, sys.handsReq ?? 1);

  let damage = sys.damage ?? "1d6";
  if (dmgSummary.override !== null) {
    damage = String(dmgSummary.override);
  } else if (dmgSummary.modifier !== 0) {
    damage = dmgSummary.modifier > 0 ? `${damage} + ${dmgSummary.modifier}` : `${damage} - ${Math.abs(dmgSummary.modifier)}`;
  }

  let damageCrit = {
    threshold: sys.damageCrit?.threshold ?? 0,
    count: sys.damageCrit?.count ?? 2,
    bonus: sys.damageCrit?.bonus ?? 5,
  };

  const loadedAmmo = getLoadedAmmo(weapon, docs);
  if (loadedAmmo) {
    const dmgOverride = loadedAmmo.system.overrides?.damage;
    if (dmgOverride && dmgOverride.mode === "set" && dmgOverride.value) {
      damage = dmgOverride.value;
    } else if (dmgOverride && dmgOverride.mode === "modify" && dmgOverride.value) {
      const baseMatch = damage.trim().match(/^(\d+)d6$/i);
      const modMatch = dmgOverride.value.trim().match(/^([+-]?\d+)d6$/i);
      if (baseMatch && modMatch) {
        const baseDice = Number.parseInt(baseMatch[1] ?? "0", 10);
        const modDice = Number.parseInt(modMatch[1] ?? "0", 10);
        const minMatch = (dmgOverride.minimum ?? "").trim().match(/^(\d+)d6$/i);
        const minDice = minMatch ? Number.parseInt(minMatch[1] ?? "1", 10) : 1;
        const resultDice = Math.max(minDice, baseDice + modDice);
        damage = `${resultDice}d6`;
      } else {
        const trimmedMod = dmgOverride.value.trim();
        damage = trimmedMod.startsWith("-") ? `${damage} ${trimmedMod}` : `${damage} + ${trimmedMod}`;
      }
    }
    const critOverride = loadedAmmo.system.overrides?.crit;
    if (critOverride?.override) {
      damageCrit = {
        threshold: critOverride.threshold,
        count: critOverride.count,
        bonus: critOverride.bonus,
      };
    }
  }

  return {
    attackmod,
    damage,
    rof,
    magazineMax,
    handsReq,
    damageCrit,
    loadedAmmo,
  };
}

export function getTrackedArmorId(
  actor: Document<CprActorCommonSystem>,
  location: "head" | "body" | "shield",
): string {
  const ext = actor.system.externalData;
  if (location === "head") return ext.currentArmorHead?.id ?? "";
  if (location === "body") return ext.currentArmorBody?.id ?? "";
  return ext.currentArmorShield?.id ?? "";
}

export function isArmorTracked(
  armor: Document<CprArmorSystem>,
  actor: Document<CprActorCommonSystem>,
): boolean {
  const ext = actor.system.externalData;
  return (
    (armor.system.isHeadLocation && ext.currentArmorHead?.id === armor.id) ||
    (armor.system.isBodyLocation && ext.currentArmorBody?.id === armor.id) ||
    (armor.system.isShield && ext.currentArmorShield?.id === armor.id)
  );
}

export interface EffectiveArmorStats {
  headSp: number;
  headCurrent: number;
  bodySp: number;
  bodyCurrent: number;
  shieldMax: number;
  shieldCurrent: number;
  penalty: number;
}

export function getEffectiveArmorStats(
  armor: Document<CprArmorSystem>,
  docs: readonly Document[],
): EffectiveArmorStats {
  const headSp = Math.max(
    0,
    applyUpgradeValue(
      armor.system.headLocation?.sp ?? 0,
      getTotalUpgradeValues(armor, "headSp", docs),
    ),
  );
  const bodySp = Math.max(
    0,
    applyUpgradeValue(
      armor.system.bodyLocation?.sp ?? 0,
      getTotalUpgradeValues(armor, "bodySp", docs),
    ),
  );
  const shieldMax = Math.max(
    0,
    applyUpgradeValue(
      armor.system.shieldHitPoints?.max ?? 0,
      getTotalUpgradeValues(armor, "shieldHp", docs),
    ),
  );
  const headAblation = Math.max(0, armor.system.headLocation?.ablation ?? 0);
  const bodyAblation = Math.max(0, armor.system.bodyLocation?.ablation ?? 0);

  return {
    headSp,
    headCurrent: Math.max(0, headSp - headAblation),
    bodySp,
    bodyCurrent: Math.max(0, bodySp - bodyAblation),
    shieldMax,
    shieldCurrent: Math.max(
      0,
      Math.min(shieldMax, armor.system.shieldHitPoints?.value ?? 0),
    ),
    penalty: Math.max(0, armor.system.penalty ?? 0),
  };
}

export function getEquippedHandsUsed(
  ownedItems: readonly Document[],
  excludeItemId?: string,
): number {
  let hands = 0;
  for (const doc of ownedItems) {
    if (doc.id === excludeItemId || doc.type !== "cpr-weapon") continue;
    const sys = doc.system as Partial<CprWeaponSystem>;
    if (sys.equipped === "equipped") {
      hands += Math.max(0, sys.handsReq ?? 1);
    }
  }
  return hands;
}
