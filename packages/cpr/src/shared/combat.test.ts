import type { Document } from "@rollforge/protocol";
import { describe, expect, it } from "vitest";
import { computeAttack, computeRoleRoll, getWeaponDvTable } from "./combat";
import {
  createDefaultActorSystem,
  createDefaultItemSystem,
  type CprActorCommonSystem,
  type CprAmmoSystem,
  type CprItemUpgradeSystem,
  type CprRoleSystem,
  type CprSkillSystem,
  type CprWeaponSystem,
} from "./datamodels";

function makeActor(id = "actor-1"): Document<CprActorCommonSystem> {
  const sys = createDefaultActorSystem("cpr-character");
  sys.stats.ref.value = 7;
  sys.stats.dex.value = 6;
  sys.stats.cool.value = 5;
  sys.derivedStats.hp.value = 40;
  sys.derivedStats.hp.max = 40;
  return {
    id,
    type: "cpr-character",
    name: "Solo",
    parentId: null,
    system: sys,
    flags: {},
    ownership: { default: "OWNER" },
    schemaVersion: 1,
    migrationStatus: "ok",
  };
}

function makeSkill(id: string, name: string, level: number): Document<CprSkillSystem> {
  const sys = createDefaultItemSystem("cpr-skill") as CprSkillSystem;
  sys.level = level;
  return {
    id,
    type: "cpr-skill",
    name,
    parentId: "actor-1",
    system: sys,
    flags: {},
    ownership: { default: "OWNER" },
    schemaVersion: 1,
    migrationStatus: "ok",
  };
}

function makeWeapon(
  id: string,
  name: string,
  overrides: Partial<CprWeaponSystem> = {},
): Document<CprWeaponSystem> {
  const sys = {
    ...(createDefaultItemSystem("cpr-weapon") as CprWeaponSystem),
    equipped: "equipped" as const,
    ...overrides,
  };
  return {
    id,
    type: "cpr-weapon",
    name,
    parentId: "actor-1",
    system: sys,
    flags: {},
    ownership: { default: "OWNER" },
    schemaVersion: 1,
    migrationStatus: "ok",
  };
}

describe("combat helpers", () => {
  it("computes ranged attack with REF, skill, attackmod, wound penalty, and fire mode", () => {
    const actor = makeActor();
    actor.system.derivedStats.hp.value = 15; // seriously wounded (-2)
    actor.flags = { cpr: { fireModes: { "wpn-1": "aimed" } } };

    const handgun = makeSkill("sk-hg", "Handgun", 6);
    const autofire = makeSkill("sk-af", "Autofire", 4);
    const weapon = makeWeapon("wpn-1", "Heavy Pistol", {
      isRanged: true,
      weaponType: "heavyPistol",
      weaponSkill: "Handgun",
      attackmod: 1,
      damage: "3d6",
      fireModes: { autoFire: 3, suppressiveFire: true },
      magazine: {
        value: 8,
        max: 8,
        ammoData: null,
      },
      dvTable: "Handgun",
    });

    const aimed = computeAttack(actor, weapon, [handgun, autofire, weapon]);
    expect(aimed.statKey).toBe("ref");
    expect(aimed.statValue).toBe(7);
    expect(aimed.skillName).toBe("Handgun");
    expect(aimed.skillLevel).toBe(6);
    expect(aimed.attackMod).toBe(1);
    expect(aimed.woundPenalty).toBe(-2);
    expect(aimed.fireMode).toBe("aimed");
    expect(aimed.fireModeMod).toBe(-8);
    expect(aimed.baseMod).toBe(7 + 6 + 1 - 2); // 12 (excludes fireModeMod)
    expect(aimed.totalMod).toBe(4);
    expect(aimed.ammoCost).toBe(1);
    expect(aimed.allowedFireModes).toEqual(["single", "aimed", "autofire", "suppressive"]);

    const auto = computeAttack(actor, weapon, [handgun, autofire, weapon], "autofire");
    expect(auto.skillName).toBe("Autofire");
    expect(auto.skillLevel).toBe(4);
    expect(auto.ammoCost).toBe(10);
    expect(auto.baseMod).toBe(7 + 4 + 1 - 2);
  });

  it("uses DEX for melee and thrown weapons, and applies ammo/upgrade overrides", () => {
    const actor = makeActor();
    const meleeSkill = makeSkill("sk-melee", "Melee Weapon", 5);
    const athletics = makeSkill("sk-ath", "Athletics", 3);

    const sword = makeWeapon("wpn-sword", "Mono-Katana", {
      isRanged: false,
      weaponType: "heavyMelee",
      weaponSkill: "Melee Weapon",
      damage: "3d6",
      installedItems: {
        allowed: true,
        allowedTypes: ["itemUpgrade"],
        list: ["upg-dmg"],
        slots: 2,
        usedSlots: 1,
      },
    });
    const upgrade: Document<CprItemUpgradeSystem> = {
      id: "upg-dmg",
      type: "cpr-item-upgrade",
      name: "Mono Edge",
      parentId: "actor-1",
      system: {
        ...(createDefaultItemSystem("cpr-item-upgrade") as CprItemUpgradeSystem),
        isInstalled: true,
        installedIn: ["wpn-sword"],
        modifiers: {
          ...((createDefaultItemSystem("cpr-item-upgrade") as CprItemUpgradeSystem).modifiers),
          damage: { type: "modifier", value: 1, isSituational: false, onByDefault: true },
        },
      },
      flags: {},
      ownership: { default: "OWNER" },
      schemaVersion: 1,
      migrationStatus: "ok",
    };

    const meleeAtk = computeAttack(actor, sword, [meleeSkill, sword, upgrade]);
    expect(meleeAtk.statKey).toBe("dex");
    expect(meleeAtk.ammoCost).toBe(0);
    expect(meleeAtk.damageFormula).toBe("3d6 + 1");

    const grenade = makeWeapon("wpn-thrown", "Grenade", {
      isRanged: true,
      weaponType: "thrownWeapon",
      weaponSkill: "Athletics",
      damage: "6d6",
    });
    const thrownAtk = computeAttack(actor, grenade, [athletics, grenade]);
    expect(thrownAtk.statKey).toBe("dex");

    const ammo: Document<CprAmmoSystem> = {
      id: "ammo-inc",
      type: "cpr-ammo",
      name: "Incendiary Rifle",
      parentId: "actor-1",
      system: {
        ...(createDefaultItemSystem("cpr-ammo") as CprAmmoSystem),
        overrides: {
          autofire: { minimum: 3, mode: "none", value: -1 },
          damage: { minimum: "1d6", mode: "set", value: "5d6" },
          crit: { override: true, threshold: 6, count: 2, bonus: 8 },
        },
      },
      flags: {},
      ownership: { default: "OWNER" },
      schemaVersion: 1,
      migrationStatus: "ok",
    };
    const rifle = makeWeapon("wpn-rifle", "Assault Rifle", {
      isRanged: true,
      weaponType: "assaultRifle",
      weaponSkill: "Shoulder Arms",
      damage: "4d6",
      dvTable: "Assault Rifle",
      installedItems: {
        allowed: true,
        allowedTypes: ["cpr-ammo", "cpr-itemUpgrade"],
        list: ["ammo-inc"],
        slots: 3,
        usedSlots: 0,
      },
      magazine: {
        value: 25,
        max: 25,
        ammoData: { id: "ammo-inc", name: "Incendiary Rifle" },
      },
    });
    const rifleAtk = computeAttack(actor, rifle, [rifle, ammo]);
    expect(rifleAtk.damageFormula).toBe("5d6");
    expect(rifleAtk.damageCrit).toEqual({ threshold: 6, count: 2, bonus: 8 });
    expect(getWeaponDvTable(rifle, "single")).toBe("Assault Rifle");
    expect(getWeaponDvTable(rifle, "autofire")).toBe("Assault Rifle (Autofire)");
  });

  it("computes role and subability rolls using rank + stat + skill + bonuses", () => {
    const actor = makeActor();
    actor.flags = {
      cpr: {
        effects: [
          {
            id: "eff-all",
            name: "Synthcoke",
            disabled: false,
            usage: "always",
            changes: [{ key: "bonuses.allActions", mode: "ADD", value: 1 }],
          },
        ],
      },
    };
    const roleSys = createDefaultItemSystem("cpr-role") as CprRoleSystem;
    roleSys.mainRoleAbility = "Charismatic Impact";
    roleSys.rank = 4;
    roleSys.stat = "cool";
    roleSys.abilities = [
      {
        name: "Backup",
        rank: 3,
        multiplier: 1,
        hasRoll: true,
        stat: "cool",
        skill: "",
        bonuses: [],
        universalBonuses: [],
        description: "",
      },
    ];
    const role: Document<CprRoleSystem> = {
      id: "role-1",
      type: "cpr-role",
      name: "Rockerboy",
      parentId: "actor-1",
      system: roleSys,
      flags: {},
      ownership: { default: "OWNER" },
      schemaVersion: 1,
      migrationStatus: "ok",
    };

    const mainRoll = computeRoleRoll(actor, role, null, [role]);
    expect(mainRoll.title).toBe("Charismatic Impact");
    expect(mainRoll.baseMod).toBe(4 + 5 + 1); // rank + cool + allActions

    const subRoll = computeRoleRoll(actor, role, 0, [role]);
    expect(subRoll.title).toBe("Backup");
    expect(subRoll.baseMod).toBe(3 + 5 + 1);
  });
});
