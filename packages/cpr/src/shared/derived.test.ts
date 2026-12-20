import { describe, expect, it } from "vitest";
import type { Document } from "@rollforge/protocol";
import {
  createDefaultActorSystem,
  createDefaultItemSystem,
  type CprCharacterSystem,
} from "./datamodels";
import { applyDerivedToActorSystem, computeDerivedActorData } from "./derived";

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

  it("computes humanity loss max penalty from installed cyberware and borgware", () => {
    const actor = makeActor();
    actor.system.stats.emp.max = 6;
    actor.system.derivedStats.humanity.value = 46;
    actor.system.installedItems.list = ["cw-1", "cw-2", "cw-core"];

    const cw1 = makeItem("cw-1", "cpr-cyberware", "Kerenzikov", {
      type: "neuralWare",
      isInstalled: true,
      installedIn: ["actor-1"],
      humanityLoss: { static: 14, roll: "4d6" },
    });
    const cw2 = makeItem("cw-2", "cpr-cyberware", "Linear Frame Sigma", {
      type: "borgware",
      isInstalled: true,
      installedIn: ["actor-1"],
      humanityLoss: { static: 14, roll: "4d6" },
    });
    const cwCore = makeItem("cw-core", "cpr-cyberware", "External (7 Option Slots)", {
      type: "cyberwareExternal",
      isInstalled: true,
      installedIn: ["actor-1"],
      humanityLoss: { static: 0, roll: "0" },
    });

    const derived = computeDerivedActorData(actor, [cw1, cw2, cwCore]);
    // 60 - (2 + 4 + 0) = 54
    expect(derived.humanity.cyberwarePenalty).toBe(6);
    expect(derived.humanity.max).toBe(54);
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
      { equipped: "equipped" },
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
      { equipped: "owned" },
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
});
