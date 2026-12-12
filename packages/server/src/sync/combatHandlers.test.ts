import { describe, it, expect, vi } from "vitest";
import { sortCombatants } from "./combatHandlers";

describe("combatHandlers", () => {
  it("sorts combatants by initiative descending with nulls last", () => {
    const sorted = sortCombatants([
      { id: "a", name: "A", initiative: null },
      { id: "b", name: "B", initiative: 12 },
      { id: "c", name: "C", initiative: 19 },
      { id: "d", name: "D", initiative: null },
      { id: "e", name: "E", initiative: 5 },
    ]);
    expect(sorted.map((c) => c.id)).toEqual(["c", "b", "e", "a", "d"]);
    vi.restoreAllMocks();
  });
});
