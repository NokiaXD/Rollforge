import { describe, it, expect } from "vitest";
import { nextNpcTokenName } from "./tokenNaming";

describe("nextNpcTokenName", () => {
  it("uses the base name when unused", () => {
    expect(nextNpcTokenName("Goblin", [])).toBe("Goblin");
    expect(nextNpcTokenName("Goblin", ["Orc", "Goblin 2"])).toBe("Goblin");
  });

  it("appends 2 when only the base name exists", () => {
    expect(nextNpcTokenName("Goblin", ["Goblin"])).toBe("Goblin 2");
  });

  it("never renumbers gaps left by removed tokens", () => {
    expect(nextNpcTokenName("Goblin", ["Goblin", "Goblin 3"])).toBe("Goblin 4");
  });

  it("escapes regex metacharacters in actor names", () => {
    expect(nextNpcTokenName("Bot (v1.0)", ["Bot (v1.0)"])).toBe("Bot (v1.0) 2");
    expect(nextNpcTokenName("Bot (v1.0)", ["Bot xv100x"])).toBe("Bot (v1.0)");
  });
});
