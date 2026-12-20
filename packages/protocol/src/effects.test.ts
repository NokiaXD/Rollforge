import { describe, it, expect } from "vitest";
import { applyActiveEffects, tickEffectDuration, type ActiveEffect } from "./effects";

function makeEffect(id: string, system: ActiveEffect["system"]): ActiveEffect {
  return {
    id,
    type: "ActiveEffect",
    name: id,
    system,
    flags: {},
    ownership: { default: "OWNER" },
    schemaVersion: 1,
    migrationStatus: "ok",
    _rev: 1,
  };
}

describe("applyActiveEffects", () => {
  it("applies add, multiply, override, min, max in priority order without mutating input", () => {
    const base = { stats: { str: 10, ac: 12 }, name: "Hero" };
    const effects: ActiveEffect[] = [
      makeEffect("e1", {
        disabled: false,
        changes: [
          { key: "stats.str", mode: "add", value: 4, priority: 1 },
          { key: "stats.str", mode: "multiply", value: 2, priority: 2 },
          { key: "stats.ac", mode: "override", value: 18, priority: 1 },
          { key: "stats.ac", mode: "min", value: 16, priority: 2 },
          { key: "stats.dex", mode: "max", value: 5, priority: 1 },
        ],
      }),
      makeEffect("disabled-one", {
        disabled: true,
        changes: [{ key: "stats.str", mode: "override", value: 999, priority: 10 }],
      }),
    ];

    const out = applyActiveEffects(base, effects);
    expect(out.stats.str).toBe(28);
    expect(out.stats.ac).toBe(16);
    expect((out.stats as Record<string, unknown>).dex).toBe(5);
    expect(base.stats.str).toBe(10);
    expect(base.stats.ac).toBe(12);
  });
});

describe("tickEffectDuration", () => {
  it("decrements remainingRounds and disables effect at zero", () => {
    const eff = makeEffect("buff", {
      disabled: false,
      changes: [],
      duration: { rounds: 2, remainingRounds: 2 },
    });

    const first = tickEffectDuration(eff, "round");
    expect(first).not.toBeNull();
    expect(first!.expired).toBe(false);
    expect(first!.effect.system.duration?.remainingRounds).toBe(1);
    expect(first!.effect.system.disabled).toBe(false);

    const second = tickEffectDuration(first!.effect, "round");
    expect(second).not.toBeNull();
    expect(second!.expired).toBe(true);
    expect(second!.effect.system.duration?.remainingRounds).toBe(0);
    expect(second!.effect.system.disabled).toBe(true);
  });

  it("ignores disabled effects or effects without matching unit", () => {
    const noTurn = makeEffect("r", {
      disabled: false,
      changes: [],
      duration: { rounds: 3 },
    });
    expect(tickEffectDuration(noTurn, "turn")).toBeNull();
    expect(tickEffectDuration({ ...noTurn, system: { ...noTurn.system, disabled: true } }, "round")).toBeNull();
  });
});
