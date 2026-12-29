import { describe, it, expect } from "vitest";
import { tryRebasePatch } from "./rebasePatch";

describe("tryRebasePatch", () => {
  it("rebases orthogonal leaf-path edits cleanly", () => {
    const base = { name: "Aria", system: { hp: 10, mp: 5 } };
    const fresh = { name: "Aria", system: { hp: 10, mp: 8 } };
    const res = tryRebasePatch(base, fresh, { "system.hp": 7 });
    expect(res).toEqual({ ok: true, patch: { "system.hp": 7 } });
  });

  it("reports conflicts when the same path changed concurrently", () => {
    const base = { name: "Aria", system: { hp: 10, mp: 5 } };
    const fresh = { name: "Aria", system: { hp: 4, mp: 5 } };
    const res = tryRebasePatch(base, fresh, { "system.hp": 7, "system.mp": 3 });
    expect(res).toEqual({ ok: false, conflicts: ["system.hp"] });
  });

  it("treats deeply equal nested values as non-conflicting", () => {
    const base = { system: { tags: ["pc", "netrunner"] } };
    const fresh = { system: { tags: ["pc", "netrunner"] } };
    const res = tryRebasePatch(base, fresh, { "system.tags": ["pc"] });
    expect(res).toEqual({ ok: true, patch: { "system.tags": ["pc"] } });
  });
});
