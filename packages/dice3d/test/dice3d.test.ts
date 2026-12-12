import { describe, it, expect } from "vitest";
import { extractThrowRequests } from "../src/client.js";
import { DiceShapeLibrary } from "../src/shapeLibrary.js";
import { COLORSETS, TEXTURELIST } from "../src/diceColors.js";
import { matchSfxCondition } from "../src/sfxManager.js";

describe("@rollforge/dice3d", () => {
  it("extracts throw requests including d100 tens/units split and fudge dice", () => {
    const reqs = extractThrowRequests({
      total: 47,
      notation: "1d100 + 2d6kh1 + 1dF",
      terms: [
        { roll: { count: 1, sides: 100, fudge: false }, rolls: [47], kept: [47], subtotal: 47 },
        { roll: { count: 2, sides: 6, fudge: false, keep: { kind: "kh", count: 1 } }, rolls: [2, 5], kept: [5], subtotal: 5 },
        { roll: { count: 1, sides: 0, fudge: true }, rolls: [-1], kept: [-1], subtotal: -1 },
      ],
    });

    expect(reqs).toEqual([
      { type: "d100", forcedResult: 40, kept: true },
      { type: "d10", forcedResult: 7, kept: true },
      { type: "d6", forcedResult: 2, kept: false },
      { type: "d6", forcedResult: 5, kept: true },
      { type: "df", forcedResult: -1, kept: true },
    ]);
  });

  it("registers all Dice So Nice shapes with rotationCombinations", () => {
    for (const shape of ["d2", "d4", "d6", "d8", "d10", "d12", "d20"]) {
      const def = DiceShapeLibrary.get(shape);
      expect(def).toBeTruthy();
      expect(def?.rotationCombinations).toBeTruthy();
    }
  });

  it("includes Dice So Nice colorsets and textures", () => {
    expect(Object.keys(COLORSETS).length).toBeGreaterThan(20);
    expect(Object.keys(TEXTURELIST).length).toBeGreaterThan(10);
    expect(COLORSETS["radiant"]).toBeTruthy();
  });

  it("matches SFX conditions accurately", () => {
    expect(matchSfxCondition(20, "20")).toBe(true);
    expect(matchSfxCondition(19, ">=19")).toBe(true);
    expect(matchSfxCondition(18, ">=19")).toBe(false);
    expect(matchSfxCondition(1, "<=1")).toBe(true);
  });
});
