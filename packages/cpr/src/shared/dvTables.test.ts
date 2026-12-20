import { describe, expect, it } from "vitest";
import { CPR_DV_TABLES, getDvBandIndex, getDvTable, lookupDv } from "./dvTables";

describe("dvTables", () => {
  it("contains all 12 official CPR weapon DV tables with 8 range bands each", () => {
    expect(CPR_DV_TABLES).toHaveLength(12);
    for (const table of CPR_DV_TABLES) {
      expect(table.values).toHaveLength(8);
    }
  });

  it("maps distances to the correct CPR range band index", () => {
    expect(getDvBandIndex(0)).toBe(0);
    expect(getDvBandIndex(6)).toBe(0);
    expect(getDvBandIndex(7)).toBe(1);
    expect(getDvBandIndex(25)).toBe(2);
    expect(getDvBandIndex(50)).toBe(3);
    expect(getDvBandIndex(100)).toBe(4);
    expect(getDvBandIndex(200)).toBe(5);
    expect(getDvBandIndex(400)).toBe(6);
    expect(getDvBandIndex(800)).toBe(7);
    expect(getDvBandIndex(801)).toBe(-1);
    expect(getDvBandIndex(-1)).toBe(-1);
  });

  it("looks up DV accurately for Pistol and Assault Rifle", () => {
    expect(lookupDv("DV Pistol", 5)?.dv).toBe(13);
    expect(lookupDv("DV Pistol", 15)?.dv).toBe(20);
    expect(lookupDv("DV Pistol", 250)?.dv).toBeNull();
    expect(lookupDv("DV Assault Rifle", 40)?.dv).toBe(13);
    expect(lookupDv("DV Assault Rifle", 600)?.dv).toBe(30);
    expect(getDvTable("Unknown")).toBeNull();
    expect(lookupDv("Unknown", 10)).toBeNull();
  });
});
