import type { Document } from "@rollforge/protocol";
import type {
  CprActorCommonSystem,
  CprArmorSystem,
  CprCriticalInjurySystem,
  CprCyberwareSystem,
  CprDerivedStats,
  CprExternalResource,
  CprPhysicalMixin,
} from "./datamodels";
import type { CprStatKey } from "./coreDefaults";

export type CprEffectMode = "ADD" | "MULTIPLY" | "OVERRIDE" | "UPGRADE" | "DOWNGRADE";

export interface CprEffectChange {
  key: string;
  mode: CprEffectMode;
  value: number | string | boolean;
}

export interface CprActiveEffect {
  id: string;
  name: string;
  disabled?: boolean;
  sourceItemId?: string;
  changes: CprEffectChange[];
}

export interface CprActorBonuses {
  maxHp: number;
  maxHumanity: number;
  walk: number;
  run: number;
  deathSavePenalty: number;
  hasPainSuppression: number;
  universalAttack: number;
  universalDamage: number;
  universalDamageReduction: number;
  allActions: number;
  initiative: number;
  hands: number;
  aimedShot: number;
  melee: number;
  ranged: number;
  autofire: number;
  suppressive: number;
  singleShot: number;
  speed: number;
  attack: number;
  defense: number;
  rez: number;
  perception_net: number;
  brainDamageReduction: number;
}

export interface CprArmorSlotSummary {
  itemId: string;
  name: string;
  value: number;
  max: number;
  penalty: number;
}

export interface CprCriticalInjurySummary {
  id: string;
  name: string;
  location: "body" | "head";
  deathSaveIncrease: boolean;
}

export interface CprDerivedComputation {
  effectiveStats: Record<CprStatKey, number> & { empMax: number; luckMax: number };
  bonuses: CprActorBonuses;
  maxHp: number;
  hpValue: number;
  seriouslyWounded: number;
  currentWoundState: CprDerivedStats["currentWoundState"];
  woundStateMod: number;
  deathSave: {
    basePenalty: number;
    penalty: number;
    value: number;
  };
  walk: number;
  run: number;
  humanity: {
    value: number;
    max: number;
    cyberwarePenalty: number;
  };
  armor: {
    head: CprArmorSlotSummary | null;
    body: CprArmorSlotSummary | null;
    shield: CprArmorSlotSummary | null;
    totalPenalty: number;
  };
  encumbrance: {
    totalWeight: number;
  };
  criticalInjuries: CprCriticalInjurySummary[];
  skillBonuses: Record<string, number>;
}

export function createDefaultBonuses(): CprActorBonuses {
  return {
    maxHp: 0,
    maxHumanity: 0,
    walk: 0,
    run: 0,
    deathSavePenalty: 0,
    hasPainSuppression: 0,
    universalAttack: 0,
    universalDamage: 0,
    universalDamageReduction: 0,
    allActions: 0,
    initiative: 0,
    hands: 0,
    aimedShot: 0,
    melee: 0,
    ranged: 0,
    autofire: 0,
    suppressive: 0,
    singleShot: 0,
    speed: 0,
    attack: 0,
    defense: 0,
    rez: 0,
    perception_net: 0,
    brainDamageReduction: 0,
  };
}

function toNumeric(val: number | string | boolean): number | null {
  if (typeof val === "number") return Number.isFinite(val) ? val : null;
  if (typeof val === "boolean") return val ? 1 : 0;
  const parsed = Number(val);
  return Number.isFinite(parsed) ? parsed : null;
}

function applyNumericChange(current: number, mode: CprEffectMode, rawVal: number | string | boolean): number {
  const num = toNumeric(rawVal);
  if (num === null) return current;
  switch (mode) {
    case "ADD":
      return current + num;
    case "MULTIPLY":
      return current * num;
    case "OVERRIDE":
      return num;
    case "UPGRADE":
      return Math.max(current, num);
    case "DOWNGRADE":
      return Math.min(current, num);
  }
}

function isItemEffectActive(item: Document): boolean {
  const sys = item.system as Record<string, unknown>;
  if (item.type === "cpr-critical-injury") return true;
  if (item.type === "cpr-cyberware") {
    return sys.isInstalled === true || (Array.isArray(sys.installedIn) && sys.installedIn.length > 0);
  }
  if (item.type === "cpr-program") {
    return sys.isRezzed === true;
  }
  if (typeof sys.equipped === "string") {
    return sys.equipped === "equipped";
  }
  return true;
}

function readEffectsFromFlags(doc: Document): CprActiveEffect[] {
  const cprFlags = doc.flags?.cpr as { effects?: unknown } | undefined;
  if (!cprFlags || !Array.isArray(cprFlags.effects)) return [];
  return cprFlags.effects.filter(
    (ef): ef is CprActiveEffect =>
      Boolean(ef) &&
      typeof ef === "object" &&
      Array.isArray((ef as CprActiveEffect).changes) &&
      (ef as CprActiveEffect).disabled !== true,
  );
}

export function extractActiveEffects(actor: Document, ownedItems: readonly Document[]): CprActiveEffect[] {
  const effects: CprActiveEffect[] = [...readEffectsFromFlags(actor)];
  for (const item of ownedItems) {
    if (!isItemEffectActive(item)) continue;
    for (const ef of readEffectsFromFlags(item)) {
      effects.push({ ...ef, sourceItemId: ef.sourceItemId ?? item.id });
    }
  }
  return effects;
}

function selectBestArmor(
  armors: ReadonlyArray<Document<CprArmorSystem>>,
  location: "head" | "body" | "shield",
  preferredId: string,
): CprArmorSlotSummary | null {
  const candidates = armors.filter((doc) => {
    if (doc.system.equipped !== "equipped") return false;
    if (location === "head") return doc.system.isHeadLocation;
    if (location === "body") return doc.system.isBodyLocation;
    return doc.system.isShield;
  });
  if (candidates.length === 0) return null;

  const toSummary = (doc: Document<CprArmorSystem>): CprArmorSlotSummary => {
    if (location === "shield") {
      const value = Math.max(0, doc.system.shieldHitPoints?.value ?? 0);
      const max = Math.max(0, doc.system.shieldHitPoints?.max ?? 0);
      return { itemId: doc.id, name: doc.name, value, max, penalty: doc.system.penalty ?? 0 };
    }
    const max = Math.max(0, doc.system.headLocation?.sp ?? doc.system.bodyLocation?.sp ?? 0);
    const loc = location === "head" ? doc.system.headLocation : doc.system.bodyLocation;
    const sp = Math.max(0, loc?.sp ?? 0);
    const ablation = Math.max(0, loc?.ablation ?? 0);
    return {
      itemId: doc.id,
      name: doc.name,
      value: Math.max(0, sp - ablation),
      max: sp,
      penalty: doc.system.penalty ?? 0,
    };
  };

  if (preferredId) {
    const preferred = candidates.find((c) => c.id === preferredId);
    if (preferred) return toSummary(preferred);
  }

  let best = toSummary(candidates[0]!);
  for (let i = 1; i < candidates.length; i += 1) {
    const summary = toSummary(candidates[i]!);
    if (summary.value > best.value) {
      best = summary;
    }
  }
  return best;
}

export function computeWoundState(
  hpValue: number,
  hpMax: number,
  seriouslyWounded: number,
): CprDerivedStats["currentWoundState"] {
  if (hpValue < 1) return "mortallyWounded";
  if (hpValue < seriouslyWounded) return "seriouslyWounded";
  if (hpValue < hpMax) return "lightlyWounded";
  return "notWounded";
}

export function computeWoundStateMod(
  woundState: CprDerivedStats["currentWoundState"],
  hasPainSuppression: number,
): number {
  if (woundState === "mortallyWounded") return -4;
  if (woundState === "seriouslyWounded" && hasPainSuppression <= 0) return -2;
  return 0;
}

export function computeDerivedActorData(
  actor: Document<CprActorCommonSystem>,
  ownedItems: readonly Document[],
): CprDerivedComputation {
  const sys = actor.system;
  const bonuses = createDefaultBonuses();
  const skillBonuses: Record<string, number> = {};

  const effectiveStats: CprDerivedComputation["effectiveStats"] = {
    int: sys.stats.int.value,
    ref: sys.stats.ref.value,
    dex: sys.stats.dex.value,
    tech: sys.stats.tech.value,
    cool: sys.stats.cool.value,
    will: sys.stats.will.value,
    luck: sys.stats.luck.value,
    luckMax: sys.stats.luck.max,
    move: sys.stats.move.value,
    body: sys.stats.body.value,
    emp: sys.stats.emp.value,
    empMax: sys.stats.emp.max,
  };

  // Apply active effects deterministically
  const effects = extractActiveEffects(actor, ownedItems);
  for (const effect of effects) {
    for (const change of effect.changes) {
      if (change.key.startsWith("bonuses.")) {
        const bonusKey = change.key.slice("bonuses.".length) as keyof CprActorBonuses;
        if (bonusKey in bonuses) {
          bonuses[bonusKey] = applyNumericChange(bonuses[bonusKey], change.mode, change.value);
        }
      } else if (change.key.startsWith("system.stats.")) {
        const parts = change.key.split(".");
        const statKey = parts[2] as CprStatKey | undefined;
        const field = parts[3] ?? "value";
        if (statKey && statKey in effectiveStats) {
          if (field === "max" && statKey === "emp") {
            effectiveStats.empMax = applyNumericChange(effectiveStats.empMax, change.mode, change.value);
          } else if (field === "max" && statKey === "luck") {
            effectiveStats.luckMax = applyNumericChange(effectiveStats.luckMax, change.mode, change.value);
          } else if (field === "value") {
            effectiveStats[statKey] = applyNumericChange(effectiveStats[statKey], change.mode, change.value);
          }
        }
      } else if (change.key.startsWith("skills.")) {
        const skillName = change.key.slice("skills.".length);
        if (skillName) {
          skillBonuses[skillName] = applyNumericChange(skillBonuses[skillName] ?? 0, change.mode, change.value);
        }
      }
    }
  }

  // Armor summary and penalty (applied to REF, DEX, MOVE)
  const armorDocs = ownedItems.filter((d): d is Document<CprArmorSystem> => d.type === "cpr-armor");
  const headArmor = selectBestArmor(armorDocs, "head", sys.externalData.currentArmorHead?.id ?? "");
  const bodyArmor = selectBestArmor(armorDocs, "body", sys.externalData.currentArmorBody?.id ?? "");
  const shieldArmor = selectBestArmor(armorDocs, "shield", sys.externalData.currentArmorShield?.id ?? "");

  // In CPR, equipped body/head armor penalty applies once per distinct item (usually body & head are separate or same)
  const penalizedArmorIds = new Set<string>();
  let totalArmorPenalty = 0;
  for (const slot of [headArmor, bodyArmor]) {
    if (slot && slot.penalty > 0 && !penalizedArmorIds.has(slot.itemId)) {
      penalizedArmorIds.add(slot.itemId);
      totalArmorPenalty += slot.penalty;
    }
  }
  if (totalArmorPenalty > 0) {
    effectiveStats.ref = Math.max(0, effectiveStats.ref - totalArmorPenalty);
    effectiveStats.dex = Math.max(0, effectiveStats.dex - totalArmorPenalty);
    effectiveStats.move = Math.max(0, effectiveStats.move - totalArmorPenalty);
  }

  // Cyberware humanity penalty: installed directly in actor
  const cyberwareDocs = ownedItems.filter((d): d is Document<CprCyberwareSystem> => d.type === "cpr-cyberware");
  const actorInstalledIds = new Set(sys.installedItems?.list ?? []);
  let cyberwarePenalty = 0;
  for (const cw of cyberwareDocs) {
    const installedInActor =
      actorInstalledIds.has(cw.id) ||
      (Array.isArray(cw.system.installedIn) && cw.system.installedIn.includes(actor.id));
    if (!installedInActor) continue;
    if (cw.system.type === "borgware") {
      cyberwarePenalty += 4;
    } else if ((cw.system.humanityLoss?.static ?? 0) > 0) {
      cyberwarePenalty += 2;
    }
  }

  const maxHumanity = Math.max(0, 10 * effectiveStats.empMax - cyberwarePenalty + bonuses.maxHumanity);
  const humanityValue = Math.max(0, Math.min(sys.derivedStats.humanity.value, maxHumanity));
  effectiveStats.emp = Math.max(0, Math.floor(humanityValue / 10));

  // HP & Wound state
  const maxHp = Math.max(
    1,
    10 + 5 * Math.ceil((effectiveStats.will + effectiveStats.body) / 2) + bonuses.maxHp,
  );
  const hpValue = Math.max(0, Math.min(sys.derivedStats.hp.value, maxHp));
  const seriouslyWounded = Math.ceil(maxHp / 2);
  const currentWoundState = computeWoundState(hpValue, maxHp, seriouslyWounded);
  const woundStateMod = computeWoundStateMod(currentWoundState, bonuses.hasPainSuppression);

  // Critical injuries & Death Save
  const criticalInjuries: CprCriticalInjurySummary[] = ownedItems
    .filter((d): d is Document<CprCriticalInjurySystem> => d.type === "cpr-critical-injury")
    .map((ci) => ({
      id: ci.id,
      name: ci.name,
      location: ci.system.location === "head" ? "head" : "body",
      deathSaveIncrease: Boolean(ci.system.deathSaveIncrease),
    }));

  const critDeathSavePenalty = criticalInjuries.reduce(
    (sum, ci) => sum + (ci.deathSaveIncrease ? 1 : 0),
    0,
  );
  const basePenalty = critDeathSavePenalty + bonuses.deathSavePenalty;
  const penalty = sys.derivedStats.deathSave?.penalty ?? 0;

  // Walk & Run (pg 127)
  const walk = Math.max(0, effectiveStats.move * 2 + bonuses.walk);
  const run = Math.max(0, effectiveStats.move * 4 + bonuses.run);

  // Encumbrance (total weight of physical items owned by actor)
  let totalWeight = 0;
  for (const item of ownedItems) {
    const p = item.system as Partial<CprPhysicalMixin> & { amount?: number };
    if (typeof p.weight === "number" && Number.isFinite(p.weight)) {
      const qty = typeof p.amount === "number" && Number.isFinite(p.amount) ? Math.max(0, p.amount) : 1;
      totalWeight += p.weight * qty;
    }
  }

  return {
    effectiveStats,
    bonuses,
    maxHp,
    hpValue,
    seriouslyWounded,
    currentWoundState,
    woundStateMod,
    deathSave: {
      basePenalty,
      penalty,
      value: penalty + basePenalty,
    },
    walk,
    run,
    humanity: {
      value: humanityValue,
      max: maxHumanity,
      cyberwarePenalty,
    },
    armor: {
      head: headArmor,
      body: bodyArmor,
      shield: shieldArmor,
      totalPenalty: totalArmorPenalty,
    },
    encumbrance: {
      totalWeight: Math.round(totalWeight * 100) / 100,
    },
    criticalInjuries,
    skillBonuses,
  };
}

function toExternalResource(summary: CprArmorSlotSummary | null): CprExternalResource {
  if (!summary) return { id: "", value: 0, max: 0 };
  return { id: summary.itemId, value: summary.value, max: summary.max };
}

export function applyDerivedToActorSystem<T extends CprActorCommonSystem>(
  system: T,
  derived: CprDerivedComputation,
): T {
  return {
    ...system,
    stats: {
      ...system.stats,
      emp: {
        ...system.stats.emp,
        value: derived.effectiveStats.emp,
      },
    },
    externalData: {
      ...system.externalData,
      currentArmorHead: toExternalResource(derived.armor.head),
      currentArmorBody: toExternalResource(derived.armor.body),
      currentArmorShield: toExternalResource(derived.armor.shield),
    },
    derivedStats: {
      ...system.derivedStats,
      currentWoundState: derived.currentWoundState,
      deathSave: { ...derived.deathSave },
      hp: {
        ...system.derivedStats.hp,
        max: derived.maxHp,
        value: derived.hpValue,
      },
      humanity: {
        ...system.derivedStats.humanity,
        max: derived.humanity.max,
        value: derived.humanity.value,
      },
      run: { value: derived.run },
      seriouslyWounded: derived.seriouslyWounded,
      walk: { value: derived.walk },
    },
  };
}
