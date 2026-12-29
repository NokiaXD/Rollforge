import { describe, expect, it } from "vitest";
import {
  addDie,
  formatRollFormula,
  normalizeModifier,
  removeDie,
  toggleKeepState,
} from "../src/main.client.js";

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

  it("normalizes modifier input values", () => {
    expect(normalizeModifier("")).toBe(0);
    expect(normalizeModifier("-")).toBe(0);
    expect(normalizeModifier("+")).toBe(0);
    expect(normalizeModifier("+5")).toBe(5);
    expect(normalizeModifier("-3")).toBe(-3);
    expect(normalizeModifier("2.9")).toBe(2);
    expect(normalizeModifier("abc")).toBe(0);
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

  it("promotes 1dX to 2dX on KH/KL toggle and restores on toggle off", () => {
    const on = toggleKeepState({ 20: 1 }, null, {}, "kh");
    expect(on).toEqual({ counts: { 20: 2 }, keep: "kh", promoted: { 20: true } });
    expect(formatRollFormula(on.counts, 0, on.keep)).toBe("/roll 2d20kh");

    const switched = toggleKeepState(on.counts, on.keep, on.promoted, "kl");
    expect(switched).toEqual({ counts: { 20: 2 }, keep: "kl", promoted: { 20: true } });
    expect(formatRollFormula(switched.counts, 0, switched.keep)).toBe("/roll 2d20kl");

    const off = toggleKeepState(switched.counts, switched.keep, switched.promoted, "kl");
    expect(off).toEqual({ counts: { 20: 1 }, keep: null, promoted: {} });
  });

  it("keeps counts > 1 untouched when toggling KH/KL", () => {
    const on = toggleKeepState({ 6: 3 }, null, {}, "kh");
    expect(on).toEqual({ counts: { 6: 3 }, keep: "kh", promoted: {} });

    const off = toggleKeepState(on.counts, on.keep, on.promoted, "kh");
    expect(off).toEqual({ counts: { 6: 3 }, keep: null, promoted: {} });
  });
});
