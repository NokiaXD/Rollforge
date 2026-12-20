import { describe, expect, it } from "vitest";
import type { Document } from "@rollforge/protocol";
import { resolveTokenBars, tokenBarColor } from "./tokenBars";

function makeActor(system: Record<string, unknown>): Document {
  return {
    id: "actor-1",
    type: "Actor",
    name: "Solo",
    system,
    flags: {},
    ownership: { default: "OWNER" },
    schemaVersion: 1,
    migrationStatus: "ok",
    _rev: 1,
  };
}

describe("tokenBarColor", () => {
  it("shifts primary bar from green to amber to red", () => {
    expect(tokenBarColor(0, 0.8)).toBe(0x22c55e);
    expect(tokenBarColor(0, 0.4)).toBe(0xf59e0b);
    expect(tokenBarColor(0, 0.1)).toBe(0xef4444);
  });

  it("assigns distinct colors to secondary slots", () => {
    expect(tokenBarColor(1, 0.5)).toBe(0x38bdf8);
    expect(tokenBarColor(2, 0.5)).toBe(0xa855f7);
    expect(tokenBarColor(3, 0.5)).toBe(0xf97316);
  });
});

describe("resolveTokenBars", () => {
  it("resolves manual bars and clamps ratio to [0, 1]", () => {
    const resolved = resolveTokenBars(
      [
        { value: 15, max: 20 },
        { value: 30, max: 20 },
        { value: -5, max: 10 },
      ],
      null,
    );
    expect(resolved).toHaveLength(3);
    expect(resolved[0]?.ratio).toBe(0.75);
    expect(resolved[0]?.label).toBe("15/20");
    expect(resolved[1]?.ratio).toBe(1);
    expect(resolved[2]?.ratio).toBe(0);
  });

  it("resolves linked bars pointing at { value, max } objects", () => {
    const actor = makeActor({ hp: { value: 12, max: 40 } });
    const resolved = resolveTokenBars([{ attribute: "system.hp" }], actor);
    expect(resolved).toHaveLength(1);
    expect(resolved[0]?.value).toBe(12);
    expect(resolved[0]?.max).toBe(40);
    expect(resolved[0]?.ratio).toBe(0.3);
    expect(resolved[0]?.label).toBe("12/40");
  });

  it("resolves linked bars with explicit maxAttribute", () => {
    const actor = makeActor({ stats: { hp: 8, hpMax: 16 } });
    const resolved = resolveTokenBars(
      [{ attribute: "system.stats.hp", maxAttribute: "system.stats.hpMax" }],
      actor,
    );
    expect(resolved).toHaveLength(1);
    expect(resolved[0]?.ratio).toBe(0.5);
    expect(resolved[0]?.label).toBe("8/16");
  });

  it("skips linked bars when actor is missing or attribute is non-numeric", () => {
    expect(resolveTokenBars([{ attribute: "system.hp" }], null)).toEqual([]);
    expect(
      resolveTokenBars([{ attribute: "system.title" }], makeActor({ title: "Fixer" })),
    ).toEqual([]);
  });
});
