import { describe, expect, it } from "vitest";
import type { Document } from "@rollforge/protocol";
import {
  createDefaultActorSystem,
  createDefaultItemSystem,
  type CprAmmoSystem,
  type CprCharacterSystem,
  type CprCyberwareSystem,
  type CprItemUpgradeSystem,
  type CprWeaponSystem,
} from "./datamodels";
import {
  canInstall,
  getAvailableInstallSlots,
  getEffectiveWeaponStats,
  getInstalledIn,
  getRecursiveInstalledIds,
  getTotalUpgradeValues,
  isInstalled,
  isInstalledInActor,
} from "./items";

function makeActor(id = "actor-1"): Document<CprCharacterSystem> {
  return {
    id,
    type: "cpr-character",
    name: "V",
    system: createDefaultActorSystem("cpr-character"),
    flags: {},
    ownership: { default: "OWNER" },
    schemaVersion: 1,
    migrationStatus: "ok",
    _rev: 1,
  };
}

function makeCyberware(
  id: string,
  name: string,
  overrides: Partial<CprCyberwareSystem> = {},
): Document<CprCyberwareSystem> {
  const base = createDefaultItemSystem("cpr-cyberware");
  return {
    id,
    type: "cpr-cyberware",
    name,
    parentId: "actor-1",
    system: { ...base, ...overrides },
    flags: {},
    ownership: { default: "OWNER" },
    schemaVersion: 1,
    migrationStatus: "ok",
    _rev: 1,
  };
}

describe("shared/items helpers", () => {
  it("tracks installed status and container chain through installedItems.list", () => {
    const actor = makeActor();
    actor.system.installedItems.list = ["cw-neural"];

    const neural = makeCyberware("cw-neural", "Neural Link", {
      type: "neuralWare",
      isFoundational: true,
      installedItems: {
        allowed: true,
        allowedTypes: ["cyberware", "itemUpgrade"],
        list: ["cw-socket"],
        slots: 5,
        usedSlots: 1,
      },
    });
    const socket = makeCyberware("cw-socket", "Chipware Socket", {
      type: "neuralWare",
      isFoundational: false,
      size: 1,
      installedItems: {
        allowed: true,
        allowedTypes: ["cyberware"],
        list: ["cw-chip"],
        slots: 1,
        usedSlots: 1,
      },
    });
    const chip = makeCyberware("cw-chip", "Tactile Boost", {
      type: "neuralWare",
      isFoundational: false,
      size: 1,
    });
    const loose = makeCyberware("cw-loose", "Kiroshi Optics", {
      type: "cyberEye",
      isFoundational: true,
    });

    const docs: Document[] = [actor, neural, socket, chip, loose];

    expect(isInstalled("cw-neural", docs)).toBe(true);
    expect(isInstalled("cw-socket", docs)).toBe(true);
    expect(isInstalled("cw-chip", docs)).toBe(true);
    expect(isInstalled("cw-loose", docs)).toBe(false);

    expect(getInstalledIn("cw-chip", docs)).toEqual(["cw-socket"]);
    expect(isInstalledInActor("cw-chip", actor.id, docs)).toBe(true);
    expect(isInstalledInActor("cw-loose", actor.id, docs)).toBe(false);
    expect(getRecursiveInstalledIds("cw-neural", docs)).toEqual(["cw-socket", "cw-chip"]);
  });

  it("calculates available install slots including slots upgrades and validates canInstall", () => {
    const baseWeapon = createDefaultItemSystem("cpr-weapon");
    const weapon: Document<CprWeaponSystem> = {
      id: "wpn-1",
      type: "cpr-weapon",
      name: "Medium Pistol",
      parentId: "actor-1",
      system: {
        ...baseWeapon,
        installedItems: {
          allowed: true,
          allowedTypes: ["itemUpgrade", "ammo"],
          list: ["upg-slots"],
          slots: 3,
          usedSlots: 1,
        },
      },
      flags: {},
      ownership: { default: "OWNER" },
      schemaVersion: 1,
      migrationStatus: "ok",
      _rev: 1,
    };

    const baseUpg = createDefaultItemSystem("cpr-item-upgrade");
    const upgSlots: Document<CprItemUpgradeSystem> = {
      id: "upg-slots",
      type: "cpr-item-upgrade",
      name: "Tech Upgrade (Slots)",
      parentId: "actor-1",
      system: {
        ...baseUpg,
        type: "weapon",
        size: 1,
        modifiers: {
          secondaryWeapon: { configured: false },
          slots: { type: "modifier", value: 1, isSituational: false, onByDefault: true },
        },
      },
      flags: {},
      ownership: { default: "OWNER" },
      schemaVersion: 1,
      migrationStatus: "ok",
      _rev: 1,
    };

    const bigUpg: Document<CprItemUpgradeSystem> = {
      id: "upg-big",
      type: "cpr-item-upgrade",
      name: "Underbarrel Grenade Launcher",
      parentId: "actor-1",
      system: {
        ...baseUpg,
        type: "weapon",
        size: 2,
      },
      flags: {},
      ownership: { default: "OWNER" },
      schemaVersion: 1,
      migrationStatus: "ok",
      _rev: 1,
    };

    const armorUpg: Document<CprItemUpgradeSystem> = {
      id: "upg-armor",
      type: "cpr-item-upgrade",
      name: "Armor Tech",
      parentId: "actor-1",
      system: {
        ...baseUpg,
        type: "armor",
        size: 1,
      },
      flags: {},
      ownership: { default: "OWNER" },
      schemaVersion: 1,
      migrationStatus: "ok",
      _rev: 1,
    };

    const docs: Document[] = [weapon, upgSlots, bigUpg, armorUpg];
    expect(getTotalUpgradeValues(weapon, "slots", docs)).toEqual({ modifier: 1, override: null });
    // base 3 + 1 upgrade - 1 used = 3 available
    expect(getAvailableInstallSlots(weapon, docs)).toBe(3);
    expect(canInstall(weapon, bigUpg, docs)).toEqual({ ok: true });
    expect(canInstall(weapon, armorUpg, docs).ok).toBe(false);
    expect(canInstall(weapon, weapon, docs).ok).toBe(false);
  });

  it("includes ammo in defaultWeaponSystem allowedTypes and merges modify damage overrides", () => {
    const baseWeapon = createDefaultItemSystem("cpr-weapon");
    expect(baseWeapon.installedItems.allowedTypes).toContain("ammo");

    const baseAmmo = createDefaultItemSystem("cpr-ammo");
    const ammo: Document<CprAmmoSystem> = {
      id: "ammo-rubber",
      type: "cpr-ammo",
      name: "Rubber Heavy Pistol Ammo",
      parentId: "actor-1",
      system: {
        ...baseAmmo,
        overrides: {
          ...baseAmmo.overrides,
          damage: { minimum: "2d6", mode: "modify", value: "-2d6" },
        },
      },
      flags: {},
      ownership: { default: "OWNER" },
      schemaVersion: 1,
      migrationStatus: "ok",
      _rev: 1,
    };
    const weapon: Document<CprWeaponSystem> = {
      id: "wpn-hp",
      type: "cpr-weapon",
      name: "Heavy Pistol",
      parentId: "actor-1",
      system: {
        ...baseWeapon,
        damage: "3d6",
        installedItems: {
          ...baseWeapon.installedItems,
          list: ["ammo-rubber"],
        },
      },
      flags: {},
      ownership: { default: "OWNER" },
      schemaVersion: 1,
      migrationStatus: "ok",
      _rev: 1,
    };

    const stats = getEffectiveWeaponStats(weapon, [weapon, ammo]);
    expect(stats.damage).toBe("2d6");
  });
});
