import { describe, expect, it } from "vitest";
import {
  calculateDamageApplication,
  countDamageSixes,
  evaluateCprD10Roll,
  getFireModeModifier,
  isCriticalInjuryRoll,
  parsePreviewRoll,
} from "./rolls";

describe("evaluateCprD10Roll", () => {
  it("returns normal die total for 2..9", () => {
    expect(evaluateCprD10Roll(7)).toEqual({
      initialDie: 7,
      followUpDie: null,
      dieTotal: 7,
      isCritSuccess: false,
      isCritFailure: false,
    });
  });

  it("adds follow-up die on natural 10 (critical success)", () => {
    expect(evaluateCprD10Roll(10, 6)).toEqual({
      initialDie: 10,
      followUpDie: 6,
      dieTotal: 16,
      isCritSuccess: true,
      isCritFailure: false,
    });
  });

  it("subtracts follow-up die on natural 1 (critical failure)", () => {
    expect(evaluateCprD10Roll(1, 5)).toEqual({
      initialDie: 1,
      followUpDie: 5,
      dieTotal: -4,
      isCritSuccess: false,
      isCritFailure: true,
    });
  });
});

describe("damage sixes / critical injury", () => {
  it("counts sixes accurately", () => {
    expect(countDamageSixes([1, 6, 3, 6, 5])).toBe(2);
    expect(countDamageSixes([1, 2, 3])).toBe(0);
  });

  it("flags critical injury when 2 or more sixes are rolled", () => {
    expect(isCriticalInjuryRoll([6, 6])).toBe(true);
    expect(isCriticalInjuryRoll([6, 4, 2, 6, 6])).toBe(true);
    expect(isCriticalInjuryRoll([6, 5, 4, 3])).toBe(false);
  });
});

describe("calculateDamageApplication", () => {
  it("blocks damage when SP >= rawDamage with no ablation", () => {
    expect(
      calculateDamageApplication({
        damage: 10,
        location: "body",
        armorSp: 11,
      }),
    ).toEqual({
      rawDamage: 10,
      location: "body",
      armorSpBefore: 11,
      effectiveSp: 11,
      penetrated: 0,
      hpDamage: 0,
      spAblated: 0,
      armorSpAfter: 11,
    });
  });

  it("applies penetrating damage and ablates SP by 1", () => {
    expect(
      calculateDamageApplication({
        damage: 15,
        location: "body",
        armorSp: 11,
      }),
    ).toEqual({
      rawDamage: 15,
      location: "body",
      armorSpBefore: 11,
      effectiveSp: 11,
      penetrated: 4,
      hpDamage: 4,
      spAblated: 1,
      armorSpAfter: 10,
    });
  });

  it("doubles penetrating damage on headshots", () => {
    expect(
      calculateDamageApplication({
        damage: 14,
        location: "head",
        armorSp: 11,
      }),
    ).toEqual({
      rawDamage: 14,
      location: "head",
      armorSpBefore: 11,
      effectiveSp: 11,
      penetrated: 3,
      hpDamage: 6,
      spAblated: 1,
      armorSpAfter: 10,
    });
  });

  it("halves SP when halfSp is true (melee / AP)", () => {
    expect(
      calculateDamageApplication({
        damage: 10,
        location: "body",
        armorSp: 11,
        halfSp: true,
      }),
    ).toEqual({
      rawDamage: 10,
      location: "body",
      armorSpBefore: 11,
      effectiveSp: 5,
      penetrated: 5,
      hpDamage: 5,
      spAblated: 1,
      armorSpAfter: 10,
    });
  });

  it("ignores armor completely when ignoreArmor is true", () => {
    expect(
      calculateDamageApplication({
        damage: 9,
        location: "body",
        armorSp: 15,
        ignoreArmor: true,
      }),
    ).toEqual({
      rawDamage: 9,
      location: "body",
      armorSpBefore: 15,
      effectiveSp: 0,
      penetrated: 9,
      hpDamage: 9,
      spAblated: 0,
      armorSpAfter: 15,
    });
  });

  it("absorbs damage into shield HP and only overflows excess to defender HP", () => {
    expect(
      calculateDamageApplication({
        damage: 7,
        location: "shield",
        armorSp: 10,
      }),
    ).toEqual({
      rawDamage: 7,
      location: "shield",
      armorSpBefore: 10,
      effectiveSp: 10,
      penetrated: 0,
      hpDamage: 0,
      spAblated: 7,
      armorSpAfter: 3,
    });

    expect(
      calculateDamageApplication({
        damage: 14,
        location: "shield",
        armorSp: 10,
      }),
    ).toEqual({
      rawDamage: 14,
      location: "shield",
      armorSpBefore: 10,
      effectiveSp: 10,
      penetrated: 4,
      hpDamage: 4,
      spAblated: 10,
      armorSpAfter: 0,
    });
  });

  it("honors custom headshotMultiplier", () => {
    expect(
      calculateDamageApplication({
        damage: 14,
        location: "head",
        armorSp: 11,
        headshotMultiplier: 3,
      }),
    ).toEqual({
      rawDamage: 14,
      location: "head",
      armorSpBefore: 11,
      effectiveSp: 11,
      penetrated: 3,
      hpDamage: 9,
      spAblated: 1,
      armorSpAfter: 10,
    });
  });
});

describe("getFireModeModifier", () => {
  it("applies -8 for aimed shots and 0 otherwise", () => {
    expect(getFireModeModifier("aimed")).toBe(-8);
    expect(getFireModeModifier("single")).toBe(0);
    expect(getFireModeModifier("autofire")).toBe(0);
    expect(getFireModeModifier("suppressive")).toBe(0);
  });
});

describe("parsePreviewRoll", () => {
  it("parses attack and damage previews", () => {
    expect(parsePreviewRoll("Attack: Heavy Pistol", "1d10 + 12")).toEqual({
      rollKind: "attack",
      baseMod: 12,
    });
    expect(parsePreviewRoll("Damage: Heavy Pistol", "3d6")).toEqual({
      rollKind: "damage",
      baseMod: 0,
      damageFormula: "3d6",
    });
  });

  it("parses death save target number and 1d10 penalty formula without mistaking 1d10 for BODY 1", () => {
    expect(parsePreviewRoll("Death Save", "BODY 6")).toEqual({
      rollKind: "deathSave",
      baseMod: 0,
      targetNumber: 6,
    });
    expect(parsePreviewRoll("Death Save", "1d10 + 2")).toEqual({
      rollKind: "deathSave",
      baseMod: 2,
    });
    expect(parsePreviewRoll("Death Save (vs BODY 8)", "1d10 + 3")).toEqual({
      rollKind: "deathSave",
      baseMod: 3,
      targetNumber: 8,
    });
  });
});
