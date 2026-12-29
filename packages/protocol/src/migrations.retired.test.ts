import { describe, it, expect } from "vitest";
import { archiveRetiredFields } from "./migrations";

describe("archiveRetiredFields", () => {
  it("returns the same flags object when no keys were dropped", () => {
    const flags = { custom: 1 };
    const next = archiveRetiredFields({ hp: 10 }, { hp: 10, mp: 5 }, flags, "1->2");
    expect(next).toBe(flags);
  });

  it("archives removed top-level fields under flags['core.retired'][stepKey]", () => {
    const flags = { keep: true };
    const next = archiveRetiredFields(
      { hp: 10, legacyArmor: 4, oldTag: "x" },
      { hp: 10, armor: 4 },
      flags,
      "1->2",
    );
    expect(next).toEqual({
      keep: true,
      "core.retired": {
        "1->2": { legacyArmor: 4, oldTag: "x" },
      },
    });
  });

  it("preserves prior retired vault entries across multiple steps", () => {
    const after1 = archiveRetiredFields({ a: 1, b: 2 }, { b: 2 }, {}, "0->1");
    const after2 = archiveRetiredFields({ b: 2 }, {}, after1, "1->2");
    expect(after2).toEqual({
      "core.retired": {
        "0->1": { a: 1 },
        "1->2": { b: 2 },
      },
    });
  });
});
