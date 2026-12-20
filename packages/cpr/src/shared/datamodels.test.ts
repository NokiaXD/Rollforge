import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";
import {
  CPR_ACTOR_TYPES,
  CPR_DOCUMENT_TYPES,
  CPR_ITEM_TYPES,
  createDefaultActorSystem,
  createDefaultItemSystem,
} from "./datamodels";

describe("CPR DataModels & Manifest", () => {
  it("registers all 20 campaign documentTypes (5 actors + 15 items) and 15 compendium item types at schemaVersion 1 in extension.json", () => {
    const manifestPath = resolve(process.cwd(), "extension.json");
    const manifest = JSON.parse(readFileSync(manifestPath, "utf8")) as {
      contributes: {
        documentTypes: Array<{
          id: string;
          base: string;
          schemaVersion: number;
          scope?: string;
          importAs?: string;
        }>;
      };
    };

    const contributed = manifest.contributes.documentTypes;
    expect(contributed).toHaveLength(35);

    const campaign = contributed.filter((d) => d.scope !== "compendium");
    const compendium = contributed.filter((d) => d.scope === "compendium");

    expect(campaign).toHaveLength(20);
    expect(compendium).toHaveLength(15);

    const actorIds = campaign.filter((d) => d.base === "Actor").map((d) => d.id);
    const itemIds = campaign.filter((d) => d.base === "Item").map((d) => d.id);

    expect(actorIds).toEqual([...CPR_ACTOR_TYPES]);
    expect(itemIds).toEqual([...CPR_ITEM_TYPES]);

    for (const entry of campaign) {
      expect(entry.schemaVersion).toBe(1);
      expect(CPR_DOCUMENT_TYPES).toContain(entry.id);
    }

    const expectedCompendiumIds = CPR_ITEM_TYPES.map((t) =>
      t.replace(/^cpr-/, "cpr-compendium-"),
    );
    expect(compendium.map((d) => d.id)).toEqual(expectedCompendiumIds);
    for (const entry of compendium) {
      expect(entry.base).toBe("Item");
      expect(entry.schemaVersion).toBe(1);
      expect(entry.importAs).toBe(entry.id.replace(/^cpr-compendium-/, "cpr-"));
    }
  });

  it("creates independent default systems for all 5 actor types", () => {
    for (const type of CPR_ACTOR_TYPES) {
      const a = createDefaultActorSystem(type);
      const b = createDefaultActorSystem(type);
      expect(a).toEqual(b);
      expect(a).not.toBe(b);
    }

    const char = createDefaultActorSystem("cpr-character");
    expect(char.stats.int.value).toBe(6);
    expect(char.stats.emp.max).toBe(6);
    expect(char.derivedStats.hp.max).toBe(40);
    expect(char.derivedStats.humanity.value).toBe(60);
    expect(char.lifestyle.housing.description).toBe("Cargo Container");

    const ice = createDefaultActorSystem("cpr-black-ice");
    expect(ice.class).toBe("antipersonnel");
    expect(ice.stats.rez.max).toBe(10);

    const demon = createDefaultActorSystem("cpr-demon");
    expect(demon.stats.actions).toBe(2);
    expect(demon.stats.combatNumber).toBe(14);
  });

  it("creates independent default systems for all 15 item types", () => {
    for (const type of CPR_ITEM_TYPES) {
      const a = createDefaultItemSystem(type);
      const b = createDefaultItemSystem(type);
      expect(a).toEqual(b);
      expect(a).not.toBe(b);
    }

    const weapon = createDefaultItemSystem("cpr-weapon");
    expect(weapon.damage).toBe("1d6");
    expect(weapon.rof).toBe(1);
    expect(weapon.handsReq).toBe(1);

    const armor = createDefaultItemSystem("cpr-armor");
    expect(armor.bodyLocation.sp).toBe(7);
    expect(armor.isBodyLocation).toBe(true);

    const cyberdeck = createDefaultItemSystem("cpr-cyberdeck");
    expect(cyberdeck.installedItems.slots).toBe(7);
    expect(cyberdeck.installedItems.allowedTypes).toEqual(["itemUpgrade", "program"]);
  });
});
