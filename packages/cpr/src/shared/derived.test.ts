import { describe, expect, it } from "vitest";
import type { Document } from "@rollforge/protocol";
import {
  createDefaultActorSystem,
  createDefaultItemSystem,
  type CprCharacterSystem,
} from "./datamodels";
import {
  applyDerivedToActorSystem,
  collectSituationalEffects,
  computeDerivedActorData,
} from "./derived";

function makeActor(
  id = "actor-1",
  overrides?: Partial<CprCharacterSystem>,
): Document<CprCharacterSystem> {
  const base = createDefaultActorSystem("cpr-character");
  return {
    id,
    type: "cpr-character",
    name: "V",
    system: { ...base, ...overrides },
    flags: {},
    ownership: { default: "OWNER" },
    schemaVersion: 1,
    migrationStatus: "ok",
    _rev: 1,
  };
}

function makeItem<T extends Record<string, unknown>>(
  id: string,
  type: Parameters<typeof createDefaultItemSystem>[0],
  name: string,
  systemOverrides: Partial<T> = {},
  flags: Record<string, Record<string, unknown>> = {},
): Document<T> {
  const base = createDefaultItemSystem(type) as unknown as Record<string, unknown>;
  return {
    id,
    type,
    name,
    parentId: "actor-1",
    system: { ...base, ...systemOverrides } as T,
    flags,
    ownership: { default: "OWNER" },
    schemaVersion: 1,
    migrationStatus: "ok",
    _rev: 1,
  };
}

describe("computeDerivedActorData", () => {
  it("computes HP, seriouslyWounded, walk/run and wound states accurately", () => {
    const actor = makeActor();
    // Default WILL=6, BODY=6 -> 10 + 5 * ceil(12/2) = 40
    actor.system.stats.will.value = 7;
    actor.system.stats.body.value = 6; // ceil(13/2) = 7 -> 10 + 35 = 45
    actor.system.stats.move.value = 6;
    actor.system.derivedStats.hp.value = 45;

    const full = computeDerivedActorData(actor, []);
    expect(full.maxHp).toBe(45);
    expect(full.seriouslyWounded).toBe(23);
    expect(full.currentWoundState).toBe("notWounded");
    expect(full.woundStateMod).toBe(0);
    expect(full.walk).toBe(12);
    expect(full.run).toBe(24);

    actor.system.derivedStats.hp.value = 30;
    expect(computeDerivedActorData(actor, []).currentWoundState).toBe("lightlyWounded");

    actor.system.derivedStats.hp.value = 22;
    const sw = computeDerivedActorData(actor, []);
    expect(sw.currentWoundState).toBe("seriouslyWounded");
    expect(sw.woundStateMod).toBe(-2);

    actor.system.derivedStats.hp.value = 0;
    const mw = computeDerivedActorData(actor, []);
    expect(mw.currentWoundState).toBe("mortallyWounded");
    expect(mw.woundStateMod).toBe(-4);
  });

  it("ignores seriouslyWounded penalty when pain suppression effect is active", () => {
    const actor = makeActor();
    actor.system.derivedStats.hp.value = 10;
    actor.flags = {
      cpr: {
        effects: [
          {
            id: "ef-pain",
            name: "Pain Editor",
            changes: [{ key: "bonuses.hasPainSuppression", mode: "ADD", value: 1 }],
          },
        ],
      },
    };
    const derived = computeDerivedActorData(actor, []);
    expect(derived.currentWoundState).toBe("seriouslyWounded");
    expect(derived.woundStateMod).toBe(0);
  });

  it("computes humanity loss max penalty from installed cyberware and borgware (including nested)", () => {
    const actor = makeActor();
    actor.system.stats.emp.max = 6;
    actor.system.derivedStats.humanity.value = 46;
    actor.system.installedItems.list = ["cw-1", "cw-2", "cw-core"];

    const cw1 = makeItem("cw-1", "cpr-cyberware", "Neural Link", {
      type: "neuralWare",
      installedItems: {
        allowed: true,
        allowedTypes: ["cyberware"],
        list: ["cw-nested"],
        slots: 5,
        usedSlots: 1,
      },
      humanityLoss: { static: 7, roll: "2d6" },
    });
    const cwNested = makeItem("cw-nested", "cpr-cyberware", "Kerenzikov", {
      type: "neuralWare",
      humanityLoss: { static: 14, roll: "4d6" },
    });
    const cw2 = makeItem("cw-2", "cpr-cyberware", "Linear Frame Sigma", {
      type: "borgware",
      humanityLoss: { static: 14, roll: "4d6" },
    });
    const cwCore = makeItem("cw-core", "cpr-cyberware", "External (7 Option Slots)", {
      type: "cyberwareExternal",
      humanityLoss: { static: 0, roll: "0" },
    });

    const derived = computeDerivedActorData(actor, [cw1, cwNested, cw2, cwCore]);
    // 60 - (2 (cw1) + 2 (cwNested) + 4 (cw2) + 0 (cwCore)) = 52
    expect(derived.humanity.cyberwarePenalty).toBe(8);
    expect(derived.humanity.max).toBe(52);
    expect(derived.humanity.value).toBe(46);
    expect(derived.effectiveStats.emp).toBe(4);
  });

  it("computes armor SP, shield, armor penalties, critical injuries, and encumbrance", () => {
    const actor = makeActor();
    actor.system.stats.ref.value = 8;
    actor.system.stats.dex.value = 7;
    actor.system.stats.move.value = 6;

    const bodyArmor = makeItem("arm-1", "cpr-armor", "Heavy Armorjack", {
      equipped: "equipped",
      isBodyLocation: true,
      bodyLocation: { sp: 13, ablation: 2 },
      penalty: 2,
      weight: 8,
    });
    const headArmor = makeItem("arm-2", "cpr-armor", "Light Armorjack Helmet", {
      equipped: "equipped",
      isHeadLocation: true,
      headLocation: { sp: 11, ablation: 1 },
      penalty: 0,
      weight: 2,
    });
    const shield = makeItem("arm-3", "cpr-armor", "Bulletproof Shield", {
      equipped: "equipped",
      isShield: true,
      shieldHitPoints: { value: 7, max: 10 },
      weight: 5,
    });
    const ammo = makeItem("ammo-1", "cpr-ammo", "Medium Pistol Ammo", {
      amount: 20,
      weight: 0.1,
    });
    const crit = makeItem("crit-1", "cpr-critical-injury", "Broken Leg", {
      location: "body",
      deathSaveIncrease: true,
    });

    const derived = computeDerivedActorData(actor, [bodyArmor, headArmor, shield, ammo, crit]);
    expect(derived.armor.body?.value).toBe(11);
    expect(derived.armor.body?.max).toBe(13);
    expect(derived.armor.head?.value).toBe(10);
    expect(derived.armor.shield?.value).toBe(7);
    expect(derived.effectiveStats.ref).toBe(6);
    expect(derived.effectiveStats.dex).toBe(5);
    expect(derived.effectiveStats.move).toBe(4);
    expect(derived.walk).toBe(8);
    expect(derived.deathSave.basePenalty).toBe(1);
    expect(derived.deathSave.value).toBe(1);
    expect(derived.encumbrance.totalWeight).toBe(17);

    const updatedSystem = applyDerivedToActorSystem(actor.system, derived);
    expect(updatedSystem.externalData.currentArmorBody.value).toBe(11);
    expect(updatedSystem.externalData.currentArmorHead.id).toBe("arm-2");
    expect(updatedSystem.derivedStats.walk.value).toBe(8);
  });

  it("applies active effects from equipped items only and skips disabled effects", () => {
    const actor = makeActor();
    actor.system.stats.int.value = 6;
    const equippedGear = makeItem(
      "gear-1",
      "cpr-gear",
      "Smart Glasses",
      { equipped: "equipped", usage: "equipped" },
      {
        cpr: {
          effects: [
            {
              id: "ef-1",
              name: "Targeting",
              changes: [
                { key: "skills.Handgun", mode: "ADD", value: 1 },
                { key: "bonuses.maxHp", mode: "ADD", value: 5 },
              ],
            },
            {
              id: "ef-disabled",
              name: "Disabled",
              disabled: true,
              changes: [{ key: "system.stats.int.value", mode: "OVERRIDE", value: 10 }],
            },
          ],
        },
      },
    );
    const unequippedGear = makeItem(
      "gear-2",
      "cpr-gear",
      "Spare Deck",
      { equipped: "owned", usage: "equipped" },
      {
        cpr: {
          effects: [
            {
              id: "ef-2",
              name: "Unused",
              changes: [{ key: "skills.Handgun", mode: "ADD", value: 3 }],
            },
          ],
        },
      },
    );

    const derived = computeDerivedActorData(actor, [equippedGear, unequippedGear]);
    expect(derived.skillBonuses.Handgun).toBe(1);
    expect(derived.maxHp).toBe(45);
    expect(derived.effectiveStats.int).toBe(6);
  });

  it("applies armor SP upgrades and stacks armor penalty across multiple equipped armors", () => {
    const actor = makeActor();
    actor.system.stats.ref.value = 8;
    actor.system.stats.dex.value = 8;
    actor.system.stats.move.value = 8;

    const upgSp = makeItem("upg-sp", "cpr-item-upgrade", "SP Reinforcement", {
      type: "armor",
      modifiers: {
        bodySp: { type: "addition", value: 2, isSituational: false, onByDefault: false },
      },
    });
    const bodyArmor = makeItem("arm-b", "cpr-armor", "Flak", {
      equipped: "equipped",
      isBodyLocation: true,
      bodyLocation: { sp: 15, ablation: 1 },
      penalty: 2,
      installedItems: {
        allowed: true,
        allowedTypes: ["itemUpgrade"],
        list: ["upg-sp"],
        slots: 1,
        usedSlots: 1,
      },
    });
    const headArmor = makeItem("arm-h", "cpr-armor", "Flak Helmet", {
      equipped: "equipped",
      isHeadLocation: true,
      headLocation: { sp: 15, ablation: 0 },
      penalty: 2,
    });

    const derived = computeDerivedActorData(actor, [bodyArmor, headArmor, upgSp]);
    expect(derived.armor.body?.value).toBe(16);
    expect(derived.armor.body?.max).toBe(17);
    expect(derived.armor.totalPenalty).toBe(4);
    expect(derived.effectiveStats.ref).toBe(4);
    expect(derived.effectiveStats.dex).toBe(4);
    expect(derived.effectiveStats.move).toBe(4);
  });

  it("suppresses item effects according to usage (equipped, carried, installed, rezzed, snorted) and supports actor toggles and skills.*", () => {
    const actor = makeActor("actor-1");
    actor.flags = {
      cpr: {
        effects: [
          {
            id: "actor-ef-1",
            name: "Enabled Skill Bonus",
            disabled: false,
            changes: [{ key: "skills.Handgun", mode: "ADD", value: 2 }],
          },
          {
            id: "actor-ef-2",
            name: "Disabled Bonus",
            disabled: true,
            changes: [{ key: "bonuses.initiative", mode: "ADD", value: 5 }],
          },
        ],
      },
    };

    const gearEquipped = makeItem(
      "gear-eq",
      "cpr-gear",
      "Smart Glasses",
      { equipped: "equipped", usage: "equipped" },
      {
        cpr: {
          effects: [
            {
              id: "ef-eq",
              name: "Attack +1",
              changes: [{ key: "bonuses.universalAttack", mode: "ADD", value: 1 }],
            },
          ],
        },
      },
    );

    const gearCarried = makeItem(
      "gear-car",
      "cpr-gear",
      "Lucky Charm",
      { equipped: "carried", usage: "carried" },
      {
        cpr: {
          effects: [
            {
              id: "ef-car",
              name: "Luck +1",
              changes: [{ key: "system.stats.luck.max", mode: "ADD", value: 1 }],
            },
          ],
        },
      },
    );

    const cwUninstalled = makeItem(
      "cw-out",
      "cpr-cyberware",
      "Reflex Booster",
      { usage: "installed" },
      {
        cpr: {
          effects: [
            {
              id: "ef-cw",
              name: "REF +2",
              changes: [{ key: "system.stats.ref.value", mode: "ADD", value: 2 }],
            },
          ],
        },
      },
    );

    const progDerez = makeItem(
      "prog-1",
      "cpr-program",
      "Speedy Gonzalvez",
      { isRezzed: false, usage: "rezzed" },
      {
        cpr: {
          effects: [
            {
              id: "ef-prog",
              name: "Speed +2",
              changes: [{ key: "bonuses.speed", mode: "ADD", value: 2 }],
            },
          ],
        },
      },
    );

    const drugActive = makeItem(
      "drug-1",
      "cpr-drug",
      "Synthcoke",
      { usage: "snorted" },
      {
        cpr: {
          effects: [
            {
              id: "ef-drug",
              name: "REF +1",
              changes: [{ key: "system.stats.ref.value", mode: "ADD", value: 1 }],
            },
          ],
        },
      },
    );

    const items: Document[] = [gearEquipped, gearCarried, cwUninstalled, progDerez, drugActive];
    const derived1 = computeDerivedActorData(actor, items);
    expect(derived1.skillBonuses.Handgun).toBe(2);
    expect(derived1.bonuses.initiative).toBe(0);
    expect(derived1.bonuses.universalAttack).toBe(1);
    expect(derived1.effectiveStats.luckMax).toBe(actor.system.stats.luck.max + 1);
    expect(derived1.effectiveStats.ref).toBe(actor.system.stats.ref.value + 1); // only drug, not cwUninstalled
    expect(derived1.bonuses.speed).toBe(0);

    // Move gearEquipped -> carried (equipped usage should turn off) and gearCarried -> owned (carried usage should turn off)
    (gearEquipped.system as any).equipped = "carried";
    (gearCarried.system as any).equipped = "owned";
    (progDerez.system as any).isRezzed = true;
    (actor.system as any).installedItems = {
      allowed: true,
      allowedTypes: ["cyberware"],
      list: ["cw-out"],
      slots: 0,
      usedSlots: 0,
    };

    const derived2 = computeDerivedActorData(actor, items);
    expect(derived2.bonuses.universalAttack).toBe(0);
    expect(derived2.effectiveStats.luckMax).toBe(actor.system.stats.luck.max);
    expect(derived2.effectiveStats.ref).toBe(actor.system.stats.ref.value + 3); // cw (2) + drug (1)
    expect(derived2.bonuses.speed).toBe(2);
  });

  it("maps Foundry bonuses.<skillSlug> keys to skillBonuses without double-counting CprActorBonuses or off-by-default situational changes", () => {
    const actor = makeActor("actor-1");
    const techscanner = makeItem(
      "gear-ts",
      "cpr-gear",
      "Techscanner",
      { equipped: "equipped", usage: "equipped" },
      {
        cpr: {
          effects: [
            {
              id: "ef-ts",
              name: "Techscanner",
              changes: [
                { key: "bonuses.basicTech", mode: "ADD", value: 2 },
                { key: "bonuses.electronicsAndSecurityTech", mode: "ADD", value: 2 },
                { key: "bonuses.resistTortureOrDrugs", mode: "ADD", value: 1 },
                { key: "bonuses.wardrobeAndStyle", mode: "ADD", value: 2, isSituational: true, onByDefault: false },
                { key: "bonuses.perceptionSight", mode: "ADD", value: -2, isSituational: true, onByDefault: true },
                { key: "bonuses.playInstrument(Singing)", mode: "ADD", value: 2 },
                { key: "bonuses.autofire", mode: "ADD", value: 1 },
              ],
            },
          ],
        },
      },
    );

    const derived = computeDerivedActorData(actor, [techscanner]);
    expect(derived.skillBonuses["Basic Tech"]).toBe(2);
    expect(derived.skillBonuses["Electronics/Security Tech"]).toBe(2);
    expect(derived.skillBonuses["Resist Torture/Drugs"]).toBe(1);
    expect(derived.skillBonuses["Wardrobe & Style"]).toBeUndefined();
    expect(derived.skillBonuses["Perception"]).toBe(-2);
    expect(derived.skillBonuses["Play Instrument (Singing)"]).toBe(2);
    expect(derived.bonuses.autofire).toBe(1);
    expect(derived.skillBonuses["Autofire"]).toBeUndefined();
  });

  it("collects situational active effects from actor and active items", () => {
    const actor = makeActor();
    const visor = makeItem(
      "cw-visor",
      "cpr-cyberware",
      "Low Light Visor",
      {
        type: "cyberOptic",
        isFoundational: false,
        core: false,
        size: 1,
        installedItems: { allowed: false, allowedTypes: [], list: [], slots: 0, usedSlots: 0 },
      },
      {
        cpr: {
          effects: [
            {
              id: "ef-sit",
              name: "Compensación nocturna",
              disabled: false,
              changes: [
                {
                  key: "bonuses.perception",
                  mode: "ADD",
                  value: 2,
                  isSituational: true,
                  onByDefault: false,
                },
              ],
            },
          ],
        },
      },
    );
    const cyberEye = makeItem("cw-eye", "cpr-cyberware", "Cybereye", {
      type: "cyberOptic",
      isFoundational: true,
      core: false,
      size: 0,
      installedItems: { allowed: true, allowedTypes: ["cyberware"], list: ["cw-visor"], slots: 3, usedSlots: 1 },
    });

    const list = collectSituationalEffects(actor, [cyberEye, visor]);
    expect(list).toHaveLength(1);
    expect(list[0]?.name).toBe("Compensación nocturna");
    expect(list[0]?.value).toBe(2);
    expect(list[0]?.onByDefault).toBe(false);
  });
});
