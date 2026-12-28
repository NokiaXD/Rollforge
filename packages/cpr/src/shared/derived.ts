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
import { CORE_SKILLS } from "./coreDefaults";
import { getEffectiveArmorStats, getInstalledContainer, isInstalledInActor } from "./items";
import type { CprEffectsMixin } from "./datamodels";

export type CprEffectMode = "ADD" | "MULTIPLY" | "OVERRIDE" | "UPGRADE" | "DOWNGRADE";

export interface CprEffectChange {
  key: string;
  mode: CprEffectMode;
  value: number | string | boolean;
  isSituational?: boolean;
  onByDefault?: boolean;
}

export interface CprActiveEffect {
  id: string;
  name: string;
  img?: string;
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

const FOUNDRY_SKILL_SLUG_OVERRIDES: Record<string, string> = {
  concealOrRevealObject: "Conceal/Reveal Object",
  electronicsAndSecurityTech: "Electronics/Security Tech",
  paintOrDrawOrSculpt: "Paint/Draw/Sculpt",
  photographyAndFilm: "Photography/Film",
  resistTortureOrDrugs: "Resist Torture/Drugs",
  wardrobeAndStyle: "Wardrobe & Style",
  perceptionHearing: "Perception",
  perceptionSight: "Perception",
};

const PARAMETERIZED_SKILL_PREFIXES: Record<string, string> = {
  language: "Language",
  localexpert: "Local Expert",
  martialarts: "Martial Arts",
  playinstrument: "Play Instrument",
  science: "Science",
};

function normalizeSkillToken(raw: string): string {
  return raw.replace(/[^a-zA-Z0-9]/g, "").toLowerCase();
}

const CORE_SKILL_BY_NORMALIZED = new Map<string, string>(
  CORE_SKILLS.map((seed) => [normalizeSkillToken(seed.name), seed.name]),
);

function resolveSkillNameFromBonusKey(
  bonusSlug: string,
  ownedItems: readonly Document[],
): string | null {
  const trimmed = bonusSlug.trim();
  if (!trimmed) return null;
  const override = FOUNDRY_SKILL_SLUG_OVERRIDES[trimmed];
  if (override) return override;

  const normalized = normalizeSkillToken(trimmed);
  if (!normalized) return null;

  for (const item of ownedItems) {
    if (item.type !== "cpr-skill") continue;
    if (normalizeSkillToken(item.name) === normalized) {
      return item.name;
    }
  }

  const coreMatch = CORE_SKILL_BY_NORMALIZED.get(normalized);
  if (coreMatch) return coreMatch;

  const paramMatch = trimmed.match(/^([a-zA-Z]+)\((.+)\)$/);
  if (paramMatch) {
    const prefixKey = (paramMatch[1] ?? "").toLowerCase();
    const baseLabel = PARAMETERIZED_SKILL_PREFIXES[prefixKey];
    const innerRaw = (paramMatch[2] ?? "").trim();
    if (baseLabel && innerRaw) {
      const formattedInner = innerRaw.includes(" ")
        ? innerRaw
        : innerRaw.replace(/([a-z])([A-Z])/g, "$1 $2");
      return `${baseLabel} (${formattedInner})`;
    }
  }

  return null;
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

export function getAllowedUsage(itemType: string): Array<CprEffectsMixin["usage"]> {
  const base: Array<CprEffectsMixin["usage"]> = ["always", "toggled"];
  switch (itemType) {
    case "cpr-weapon":
    case "cpr-armor":
    case "cpr-clothing":
    case "cpr-gear":
    case "cpr-cyberdeck":
      return [...base, "carried", "equipped"];
    case "cpr-cyberware":
    case "cpr-item-upgrade":
      return [...base, "installed"];
    case "cpr-program":
      return [...base, "rezzed"];
    case "cpr-drug":
      return [...base, "snorted"];
    default:
      return base;
  }
}

export function areEffectActive(
  item: Document,
  effect: CprActiveEffect,
  context: { actorId: string; allDocs: readonly Document[] },
): boolean {
  if (effect.disabled === true) return false;
  const sys = item.system as Record<string, unknown>;
  const usage = typeof sys.usage === "string" ? sys.usage : undefined;

  if (usage === "always" || usage === "toggled" || usage === "snorted") {
    return true;
  }
  if (usage === "carried") {
    return typeof sys.equipped === "string" ? sys.equipped !== "owned" : true;
  }
  if (usage === "equipped") {
    return sys.equipped === "equipped";
  }
  if (usage === "installed") {
    if (!isInstalledInActor(item.id, context.actorId, context.allDocs)) {
      return false;
    }
    if (item.type === "cpr-item-upgrade") {
      let current: Document | undefined = item;
      const visited = new Set<string>([item.id]);
      while (current) {
        const parent = getInstalledContainer(current.id, context.allDocs);
        if (!parent || parent.id === context.actorId || visited.has(parent.id)) {
          break;
        }
        visited.add(parent.id);
        current = parent;
      }
      if (current && current.id !== item.id) {
        const rootSys = current.system as Record<string, unknown>;
        if (typeof rootSys.equipped === "string") {
          return rootSys.equipped === "equipped";
        }
      }
    }
    return true;
  }
  if (usage === "rezzed") {
    return sys.isRezzed === true;
  }

  if (item.type === "cpr-critical-injury") return true;
  if (item.type === "cpr-cyberware") {
    return isInstalledInActor(item.id, context.actorId, context.allDocs);
  }
  if (item.type === "cpr-program") {
    return sys.isRezzed === true;
  }
  if (typeof sys.equipped === "string") {
    return sys.equipped === "equipped";
  }
  return true;
}

export function readAllEffectsFromFlags(doc: Document): CprActiveEffect[] {
  const cprFlags = doc.flags?.cpr as { effects?: unknown } | undefined;
  if (!cprFlags || !Array.isArray(cprFlags.effects)) return [];
  return cprFlags.effects.filter(
    (ef): ef is CprActiveEffect =>
      Boolean(ef) &&
      typeof ef === "object" &&
      Array.isArray((ef as CprActiveEffect).changes),
  );
}

function readEffectsFromFlags(doc: Document): CprActiveEffect[] {
  return readAllEffectsFromFlags(doc).filter((ef) => ef.disabled !== true);
}

export function extractActiveEffects(actor: Document, ownedItems: readonly Document[]): CprActiveEffect[] {
  const allDocs: Document[] = [actor, ...ownedItems];
  const effects: CprActiveEffect[] = [...readEffectsFromFlags(actor)];
  for (const item of ownedItems) {
    for (const ef of readEffectsFromFlags(item)) {
      if (!areEffectActive(item, ef, { actorId: actor.id, allDocs })) continue;
      effects.push({ ...ef, sourceItemId: ef.sourceItemId ?? item.id });
    }
  }
  return effects;
}

function selectArmorSlot(
  armors: ReadonlyArray<Document<CprArmorSystem>>,
  ownedItems: readonly Document[],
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
    const eff = getEffectiveArmorStats(doc, ownedItems);
    if (location === "shield") {
      return {
        itemId: doc.id,
        name: doc.name,
        value: eff.shieldCurrent,
        max: eff.shieldMax,
        penalty: eff.penalty,
      };
    }
    if (location === "head") {
      return {
        itemId: doc.id,
        name: doc.name,
        value: eff.headCurrent,
        max: eff.headSp,
        penalty: eff.penalty,
      };
    }
    return {
      itemId: doc.id,
      name: doc.name,
      value: eff.bodyCurrent,
      max: eff.bodySp,
      penalty: eff.penalty,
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
      if (change.isSituational === true && change.onByDefault === false) {
        continue;
      }
      if (change.key.startsWith("bonuses.")) {
        const rawBonusKey = change.key.slice("bonuses.".length);
        const bonusKey = rawBonusKey as keyof CprActorBonuses;
        if (bonusKey in bonuses) {
          bonuses[bonusKey] = applyNumericChange(bonuses[bonusKey], change.mode, change.value);
        } else {
          const skillName = resolveSkillNameFromBonusKey(rawBonusKey, ownedItems);
          if (skillName) {
            skillBonuses[skillName] = applyNumericChange(
              skillBonuses[skillName] ?? 0,
              change.mode,
              change.value,
            );
          }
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
      } else if (change.key.startsWith("system.derivedStats.")) {
        const dsKey = change.key.slice("system.derivedStats.".length);
        if (dsKey === "hp.max" || dsKey === "maxHp") {
          bonuses.maxHp = applyNumericChange(bonuses.maxHp, change.mode, change.value);
        } else if (dsKey === "humanity.max" || dsKey === "maxHumanity") {
          bonuses.maxHumanity = applyNumericChange(bonuses.maxHumanity, change.mode, change.value);
        } else if (dsKey === "walk") {
          bonuses.walk = applyNumericChange(bonuses.walk, change.mode, change.value);
        } else if (dsKey === "run") {
          bonuses.run = applyNumericChange(bonuses.run, change.mode, change.value);
        }
      }
    }
  }

  // Armor summary and penalty (applied to REF, DEX, MOVE)
  const armorDocs = ownedItems.filter((d): d is Document<CprArmorSystem> => d.type === "cpr-armor");
  const headArmor = selectArmorSlot(armorDocs, ownedItems, "head", sys.externalData.currentArmorHead?.id ?? "");
  const bodyArmor = selectArmorSlot(armorDocs, ownedItems, "body", sys.externalData.currentArmorBody?.id ?? "");
  const shieldArmor = selectArmorSlot(armorDocs, ownedItems, "shield", sys.externalData.currentArmorShield?.id ?? "");

  // In CPR, equipped body/head armor penalty applies once per distinct equipped armor item
  const penalizedArmorIds = new Set<string>();
  let totalArmorPenalty = 0;
  for (const armor of armorDocs) {
    if (armor.system.equipped !== "equipped") continue;
    if (!armor.system.isHeadLocation && !armor.system.isBodyLocation) continue;
    if (armor.system.penalty > 0 && !penalizedArmorIds.has(armor.id)) {
      penalizedArmorIds.add(armor.id);
      totalArmorPenalty += armor.system.penalty;
    }
  }
  if (totalArmorPenalty > 0) {
    effectiveStats.ref = Math.max(0, effectiveStats.ref - totalArmorPenalty);
    effectiveStats.dex = Math.max(0, effectiveStats.dex - totalArmorPenalty);
    effectiveStats.move = Math.max(0, effectiveStats.move - totalArmorPenalty);
  }

  // Cyberware humanity penalty: any cyberware installed in actor (including nested options)
  const cyberwareDocs = ownedItems.filter((d): d is Document<CprCyberwareSystem> => d.type === "cpr-cyberware");
  const allDocs: Document[] = [actor, ...ownedItems];
  let cyberwarePenalty = 0;
  for (const cw of cyberwareDocs) {
    if (!isInstalledInActor(cw.id, actor.id, allDocs)) continue;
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

export interface CprSituationalModifierEntry {
  id: string;
  name: string;
  sourceName: string;
  key: string;
  value: number;
  onByDefault: boolean;
}

/**
 * Collects all situational active-effect changes (`isSituational === true`)
 * from the actor and its installed/equipped items so roll dialogs can present
 * them as toggleable checkboxes.
 */
export function collectSituationalEffects(
  actor: Document,
  ownedItems: readonly Document[],
): CprSituationalModifierEntry[] {
  const results: CprSituationalModifierEntry[] = [];
  const allDocs: Document[] = [actor, ...ownedItems];

  const pushFromDoc = (doc: Document, checkActive: boolean) => {
    const effects = readEffectsFromFlags(doc);
    for (const ef of effects) {
      if (checkActive && !areEffectActive(doc, ef, { actorId: actor.id, allDocs })) continue;
      ef.changes.forEach((ch, idx) => {
        if (ch.isSituational !== true) return;
        const numVal = typeof ch.value === "number" ? ch.value : Number(ch.value);
        if (!Number.isFinite(numVal) || numVal === 0) return;
        results.push({
          id: `${doc.id}:${ef.id}:${idx}`,
          name: ef.name,
          sourceName: doc.id === actor.id ? "Personaje" : doc.name,
          key: ch.key,
          value: numVal,
          onByDefault: Boolean(ch.onByDefault),
        });
      });
    }
  };

  pushFromDoc(actor, false);
  for (const item of ownedItems) {
    pushFromDoc(item, true);
  }

  return results;
}
