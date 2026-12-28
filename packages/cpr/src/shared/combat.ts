import type { Document } from "@rollforge/protocol";
import type {
  CprActorCommonSystem,
  CprAttackableMixin,
  CprLoadableMixin,
  CprRoleSystem,
  CprStatKey,
} from "./datamodels";
import { computeDerivedActorData } from "./derived";
import { getEffectiveWeaponStats } from "./items";
import { type CprFireMode, getFireModeModifier } from "./rolls";

const STAT_KEYS: readonly CprStatKey[] = [
  "int",
  "ref",
  "dex",
  "tech",
  "cool",
  "will",
  "luck",
  "move",
  "body",
  "emp",
];

function isStatKey(value: string): value is CprStatKey {
  return (STAT_KEYS as readonly string[]).includes(value);
}

export interface ComputedAttack {
  skillName: string;
  skillLevel: number;
  statKey: "ref" | "dex";
  statValue: number;
  attackMod: number;
  woundPenalty: number;
  effectMod: number;
  fireModeMod: number;
  /**
   * Modifier excluding `fireModeMod`, because `RollDialog` and `cpr:rollCheck`
   * apply `getFireModeModifier(fireMode)` dynamically.
   */
  baseMod: number;
  totalMod: number;
  fireMode: CprFireMode;
  allowedFireModes: CprFireMode[];
  ammoCost: number;
  hasMagazine: boolean;
  magazineValue: number;
  damageFormula: string;
  damageCrit: {
    threshold: number;
    count: number;
    bonus: number;
  };
}

export interface ComputedRoleRoll {
  title: string;
  rank: number;
  statKey: CprStatKey | null;
  statValue: number;
  skillName: string;
  skillValue: number;
  woundPenalty: number;
  effectMod: number;
  baseMod: number;
}

export function getAllowedFireModes(weapon: Document): CprFireMode[] {
  const sys = weapon.system as Partial<CprAttackableMixin>;
  const modes: CprFireMode[] = ["single", "aimed"];
  if (sys.isRanged) {
    if ((sys.fireModes?.autoFire ?? 0) > 0) {
      modes.push("autofire");
    }
    if (sys.fireModes?.suppressiveFire) {
      modes.push("suppressive");
    }
  }
  return modes;
}

export function getSavedFireMode(
  actor: Document<CprActorCommonSystem>,
  weapon: Document,
): CprFireMode {
  const allowed = getAllowedFireModes(weapon);
  const cprFlags = actor.flags?.["cpr"] as { fireModes?: Record<string, unknown> } | undefined;
  const saved = cprFlags?.fireModes?.[weapon.id];
  if (typeof saved === "string" && (allowed as readonly string[]).includes(saved)) {
    return saved as CprFireMode;
  }
  return "single";
}

export function getFireModeAmmoCost(fireMode: CprFireMode, isRanged: boolean): number {
  if (!isRanged) return 0;
  if (fireMode === "autofire" || fireMode === "suppressive") return 10;
  return 1;
}

export function getWeaponDvTable(weapon: Document, fireMode: CprFireMode): string {
  const dvTable = ((weapon.system as { dvTable?: string }).dvTable ?? "").trim();
  if (!dvTable) return "";
  if (fireMode === "autofire" && !dvTable.endsWith(" (Autofire)")) {
    return `${dvTable} (Autofire)`;
  }
  return dvTable;
}

function getActorSkillLevel(
  skillName: string,
  items: readonly Document[],
  skillBonuses: Record<string, number>,
): number {
  const trimmed = skillName.trim();
  if (!trimmed) return 0;
  const lower = trimmed.toLowerCase();
  const skillDoc = items.find(
    (d) => d.type === "cpr-skill" && d.name.trim().toLowerCase() === lower,
  );
  const rawLevel = skillDoc ? ((skillDoc.system as { level?: number }).level ?? 0) : 0;
  const bonus =
    skillBonuses[trimmed] ??
    Object.entries(skillBonuses).find(([k]) => k.toLowerCase() === lower)?.[1] ??
    0;
  return rawLevel + bonus;
}

export function computeAttack(
  actor: Document<CprActorCommonSystem>,
  weapon: Document,
  items: readonly Document[],
  fireModeOverride?: CprFireMode,
): ComputedAttack {
  const derived = computeDerivedActorData(actor, items);
  const sys = weapon.system as Partial<CprAttackableMixin & CprLoadableMixin>;
  const allowedFireModes = getAllowedFireModes(weapon);
  const fireMode =
    fireModeOverride && allowedFireModes.includes(fireModeOverride)
      ? fireModeOverride
      : getSavedFireMode(actor, weapon);

  const isAutoOrSupp = fireMode === "autofire" || fireMode === "suppressive";
  const skillName = isAutoOrSupp ? "Autofire" : (sys.weaponSkill ?? "");
  const skillLevel = getActorSkillLevel(skillName, items, derived.skillBonuses);

  const statKey: "ref" | "dex" =
    sys.isRanged && sys.weaponType !== "thrownWeapon" ? "ref" : "dex";
  const statValue = derived.effectiveStats[statKey];

  const effWeapon = weapon.type === "cpr-weapon" ? getEffectiveWeaponStats(weapon, items) : null;
  const attackMod = effWeapon ? effWeapon.attackmod : (sys.attackmod ?? 0);
  const woundPenalty = derived.woundStateMod;

  let fireModeBonus = 0;
  if (fireMode === "aimed") fireModeBonus = derived.bonuses.aimedShot;
  else if (fireMode === "autofire") fireModeBonus = derived.bonuses.autofire;
  else if (fireMode === "suppressive") fireModeBonus = derived.bonuses.suppressive;
  else fireModeBonus = derived.bonuses.singleShot;

  const effectMod =
    derived.bonuses.universalAttack +
    derived.bonuses.allActions +
    (sys.isRanged ? derived.bonuses.ranged : derived.bonuses.melee) +
    fireModeBonus;

  const fireModeMod = getFireModeModifier(fireMode);
  const baseMod = statValue + skillLevel + attackMod + woundPenalty + effectMod;
  const totalMod = baseMod + fireModeMod;

  const isRanged = Boolean(sys.isRanged);
  const ammoCost = getFireModeAmmoCost(fireMode, isRanged);
  const hasMagazine = Boolean(
    isRanged &&
      weapon.type === "cpr-weapon" &&
      ((sys.magazine?.max ?? 0) > 0 ||
        (effWeapon?.magazineMax ?? 0) > 0 ||
        Boolean(sys.magazine?.ammoData)),
  );
  const magazineValue = sys.magazine?.value ?? 0;

  const damageFormula = effWeapon ? effWeapon.damage : (sys.damage ?? "1d6");
  const damageCrit = effWeapon
    ? effWeapon.damageCrit
    : (sys.damageCrit ?? { threshold: 0, count: 2, bonus: 5 });

  return {
    skillName,
    skillLevel,
    statKey,
    statValue,
    attackMod,
    woundPenalty,
    effectMod,
    fireModeMod,
    baseMod,
    totalMod,
    fireMode,
    allowedFireModes,
    ammoCost,
    hasMagazine,
    magazineValue,
    damageFormula,
    damageCrit,
  };
}

export function computeRoleRoll(
  actor: Document<CprActorCommonSystem>,
  role: Document<CprRoleSystem>,
  abilityIndex: number | null,
  items: readonly Document[],
): ComputedRoleRoll {
  const derived = computeDerivedActorData(actor, items);
  const ability =
    abilityIndex !== null && abilityIndex >= 0 ? role.system.abilities[abilityIndex] : undefined;

  const title = ability
    ? ability.name
    : role.system.mainRoleAbility || role.name;
  const rank = ability ? (ability.rank ?? 0) : (role.system.rank ?? 0);
  const rawStat = (ability ? ability.stat : role.system.stat)?.trim().toLowerCase() ?? "";
  const statKey = isStatKey(rawStat) ? rawStat : null;
  const statValue = statKey ? derived.effectiveStats[statKey] : 0;

  const skillName = (ability ? ability.skill : role.system.skill)?.trim() ?? "";
  const skillValue = getActorSkillLevel(skillName, items, derived.skillBonuses);
  const woundPenalty = derived.woundStateMod;
  const effectMod = derived.bonuses.allActions;
  const baseMod = rank + statValue + skillValue + woundPenalty + effectMod;

  return {
    title,
    rank,
    statKey,
    statValue,
    skillName,
    skillValue,
    woundPenalty,
    effectMod,
    baseMod,
  };
}
