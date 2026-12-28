export type CprRollKind =
  | "stat"
  | "skill"
  | "attack"
  | "damage"
  | "deathSave"
  | "facedown"
  | "initiative"
  | "role"
  | "criticalInjury"
  | "generic";

export type CprFireMode = "single" | "aimed" | "autofire" | "suppressive";

export type CprHitLocation = "body" | "head" | "shield";

export interface CprRollModifierEntry {
  label: string;
  value: number;
}

export interface CprD10Evaluation {
  initialDie: number;
  followUpDie: number | null;
  dieTotal: number;
  isCritSuccess: boolean;
  isCritFailure: boolean;
}

export interface CprChatRollCardData {
  kind: "cpr-roll";
  rollKind: CprRollKind;
  title: string;
  subtitle?: string;
  actorId: string;
  actorName: string;
  formula: string;
  total: number;
  isD10: boolean;
  diceValues: number[];
  initialDie?: number;
  followUpDie?: number | null;
  isCritSuccess: boolean;
  isCritFailure: boolean;
  modifiers: CprRollModifierEntry[];
  luckSpent: number;
  fireMode?: CprFireMode;
  targetNumber?: number;
  success?: boolean;
  criticalInjury?: boolean;
  damageFormula?: string;
  sourceName?: string;
}

export interface CprChatDamageCardData {
  kind: "cpr-damage-applied";
  targetActorId: string;
  targetActorName: string;
  sourceName: string;
  location: CprHitLocation;
  rawDamage: number;
  armorSpBefore: number;
  effectiveSp: number;
  spAblated: number;
  armorSpAfter: number;
  hpDamage: number;
  hpBefore: number;
  hpAfter: number;
  halfSp: boolean;
  ignoreArmor: boolean;
  criticalInjury: boolean;
}

export interface CprDamageInput {
  damage: number;
  location: CprHitLocation;
  armorSp: number;
  halfSp?: boolean;
  ignoreArmor?: boolean;
  ablationAmount?: number;
  headshotMultiplier?: number;
}

export interface CprDamageResult {
  rawDamage: number;
  location: CprHitLocation;
  armorSpBefore: number;
  effectiveSp: number;
  penetrated: number;
  hpDamage: number;
  spAblated: number;
  armorSpAfter: number;
}

export function getFireModeModifier(fireMode: CprFireMode | undefined): number {
  if (fireMode === "aimed") return -8;
  return 0;
}

export function getFireModeLabel(fireMode: CprFireMode): string {
  switch (fireMode) {
    case "single":
      return "Single Shot";
    case "aimed":
      return "Aimed Shot (-8)";
    case "autofire":
      return "Autofire";
    case "suppressive":
      return "Suppressive Fire";
  }
}

/**
 * Official Cyberpunk RED exploding 1d10 rule:
 * - Rolling 10 adds a follow-up 1d10.
 * - Rolling 1 subtracts a follow-up 1d10.
 */
export function evaluateCprD10Roll(
  initialDie: number,
  followUpDie: number | null = null,
): CprD10Evaluation {
  if (initialDie === 10) {
    const extra = followUpDie ?? 0;
    return {
      initialDie,
      followUpDie,
      dieTotal: initialDie + extra,
      isCritSuccess: true,
      isCritFailure: false,
    };
  }
  if (initialDie === 1) {
    const penalty = followUpDie ?? 0;
    return {
      initialDie,
      followUpDie,
      dieTotal: initialDie - penalty,
      isCritSuccess: false,
      isCritFailure: true,
    };
  }
  return {
    initialDie,
    followUpDie: null,
    dieTotal: initialDie,
    isCritSuccess: false,
    isCritFailure: false,
  };
}

/**
 * Counts how many 6s appeared in a set of damage dice rolls.
 * In Cyberpunk RED, 2 or more 6s on a damage roll inflict a Critical Injury.
 */
export function countDamageSixes(diceValues: readonly number[]): number {
  let count = 0;
  for (const val of diceValues) {
    if (val === 6) count += 1;
  }
  return count;
}

export function isCriticalInjuryRoll(diceValues: readonly number[]): boolean {
  return countDamageSixes(diceValues) >= 2;
}

/**
 * Extracts flat die values from a DiceResult shape returned by `@rollforge/server`.
 */
export function extractDiceValues(result: unknown): number[] {
  if (!result || typeof result !== "object") return [];
  const res = result as {
    dice?: Array<{ values?: number[]; rolls?: Array<{ value?: number }> }>;
    rolls?: Array<{ value?: number }>;
  };
  const values: number[] = [];

  if (Array.isArray(res.dice)) {
    for (const group of res.dice) {
      if (Array.isArray(group.values)) {
        for (const v of group.values) {
          if (typeof v === "number") values.push(v);
        }
      } else if (Array.isArray(group.rolls)) {
        for (const r of group.rolls) {
          if (typeof r.value === "number") values.push(r.value);
        }
      }
    }
  } else if (Array.isArray(res.rolls)) {
    for (const r of res.rolls) {
      if (typeof r.value === "number") values.push(r.value);
    }
  }

  return values;
}

/**
 * Calculates damage application according to Cyberpunk RED core rules:
 * - Half SP applies when `halfSp` is true (melee / AP rounds).
 * - Ignore armor sets effective SP to 0 (e.g. brain/direct damage).
 * - Damage above effective SP penetrates armor and ablates SP by `ablationAmount` (default 1).
 * - Headshots multiply penetrating damage by 2.
 */
export function calculateDamageApplication(input: CprDamageInput): CprDamageResult {
  const rawDamage = Math.max(0, Math.floor(input.damage));
  const armorSpBefore = Math.max(0, Math.floor(input.armorSp));
  const ignoreArmor = Boolean(input.ignoreArmor);
  const halfSp = Boolean(input.halfSp);

  // In Cyberpunk RED, shields have HP rather than SP: they absorb damage directly
  // until broken (0 HP); only overflow passes through to the defender's HP.
  if (input.location === "shield" && !ignoreArmor) {
    const spAblated = Math.min(armorSpBefore, rawDamage);
    const armorSpAfter = armorSpBefore - spAblated;
    const penetrated = Math.max(0, rawDamage - armorSpBefore);
    return {
      rawDamage,
      location: input.location,
      armorSpBefore,
      effectiveSp: armorSpBefore,
      penetrated,
      hpDamage: penetrated,
      spAblated,
      armorSpAfter,
    };
  }

  const effectiveSp = ignoreArmor
    ? 0
    : halfSp
      ? Math.floor(armorSpBefore / 2)
      : armorSpBefore;

  const penetrated = Math.max(0, rawDamage - effectiveSp);
  const headshotMultiplier =
    typeof input.headshotMultiplier === "number" && Number.isFinite(input.headshotMultiplier)
      ? Math.max(1, input.headshotMultiplier)
      : 2;
  const hpDamage =
    input.location === "head" ? Math.floor(penetrated * headshotMultiplier) : penetrated;
  const ablationAmount = Math.max(0, Math.floor(input.ablationAmount ?? 1));
  const spAblated = penetrated > 0 && !ignoreArmor ? Math.min(armorSpBefore, ablationAmount) : 0;
  const armorSpAfter = Math.max(0, armorSpBefore - spAblated);

  return {
    rawDamage,
    location: input.location,
    armorSpBefore,
    effectiveSp,
    penetrated,
    hpDamage,
    spAblated,
    armorSpAfter,
  };
}

/**
 * Infers a roll kind and numeric base modifier from legacy preview strings like
 * `"1d10 + 7"`, `"2d6"`, `"1d10 + 3 + 2"`, or `"Death Save (vs BODY 6)"`.
 */
export function parsePreviewRoll(
  title: string,
  formula: string,
): { rollKind: CprRollKind; baseMod: number; damageFormula?: string; targetNumber?: number } {
  const lowerTitle = title.toLowerCase();
  const trimmed = formula.trim();

  if (lowerTitle.includes("death save")) {
    const bodyMatch = trimmed.match(/body\s*(\d+)/i) ?? title.match(/body\s*(\d+)/i);
    const parsedTarget = bodyMatch
      ? Number.parseInt(bodyMatch[1] ?? "0", 10)
      : /^\d+$/.test(trimmed)
        ? Number.parseInt(trimmed, 10)
        : undefined;
    const nums = /^1d10/i.test(trimmed)
      ? (trimmed.replace(/^1d10/i, "").match(/[+-]\s*\d+/g) ?? [])
      : [];
    const baseMod = nums.reduce(
      (acc, n) => acc + Number.parseInt(n.replace(/\s+/g, ""), 10),
      0,
    );
    return {
      rollKind: "deathSave",
      baseMod,
      ...(parsedTarget !== undefined ? { targetNumber: parsedTarget } : {}),
    };
  }
  if (lowerTitle.includes("critical injury")) {
    return { rollKind: "criticalInjury", baseMod: 0, damageFormula: trimmed || "2d6" };
  }
  if (lowerTitle.startsWith("damage:")) {
    return { rollKind: "damage", baseMod: 0, damageFormula: trimmed || "2d6" };
  }
  if (lowerTitle.startsWith("attack:")) {
    const nums = trimmed.replace(/^1d10/i, "").match(/[+-]\s*\d+/g) ?? [];
    const baseMod = nums.reduce((acc, n) => acc + Number.parseInt(n.replace(/\s+/g, ""), 10), 0);
    return { rollKind: "attack", baseMod };
  }
  if (lowerTitle.includes("facedown")) {
    const nums = trimmed.replace(/^1d10/i, "").match(/[+-]\s*\d+/g) ?? [];
    const baseMod = nums.reduce((acc, n) => acc + Number.parseInt(n.replace(/\s+/g, ""), 10), 0);
    return { rollKind: "facedown", baseMod };
  }

  if (/^1d10/i.test(trimmed)) {
    const nums = trimmed.replace(/^1d10/i, "").match(/[+-]\s*\d+/g) ?? [];
    const baseMod = nums.reduce((acc, n) => acc + Number.parseInt(n.replace(/\s+/g, ""), 10), 0);
    return { rollKind: lowerTitle.includes("interface") ? "role" : "skill", baseMod };
  }

  return { rollKind: "damage", baseMod: 0, damageFormula: trimmed };
}
