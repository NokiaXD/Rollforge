import { describe, expect, it } from "vitest";
import { addDie, formatRollFormula, removeDie } from "../src/main.client.js";

describe("dice-tray formula helpers", () => {
  it("adds and removes dice immutably", () => {
    const s1 = addDie({}, 20);
    expect(s1).toEqual({ 20: 1 });

    const s2 = addDie(s1, 20);
    expect(s2).toEqual({ 20: 2 });
    expect(s1).toEqual({ 20: 1 });

    const s3 = removeDie(s2, 20);
    expect(s3).toEqual({ 20: 1 });

    const s4 = removeDie(s3, 20);
    expect(s4).toEqual({});

    expect(removeDie({}, 6)).toBeInstanceOf(Object);
  });

  it("formats /roll commands with multiple dice and modifiers", () => {
    expect(formatRollFormula({}, 3)).toBe("");
    expect(formatRollFormula({ 20: 1 }, 0)).toBe("/roll 1d20");
    expect(formatRollFormula({ 6: 2, 8: 1 }, 4)).toBe("/roll 2d6+1d8+4");
    expect(formatRollFormula({ 10: 1 }, -2)).toBe("/roll 1d10-2");
  });

  it("applies kh/kl only when a term has more than one die", () => {
    expect(formatRollFormula({ 20: 1 }, 0, "kh")).toBe("/roll 1d20");
    expect(formatRollFormula({ 20: 2 }, 5, "kh")).toBe("/roll 2d20kh+5");
    expect(formatRollFormula({ 20: 2 }, -1, "kl")).toBe("/roll 2d20kl-1");
  });
});
