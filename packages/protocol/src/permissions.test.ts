import { describe, it, expect } from "vitest";
import {
  DEFAULT_WORLD_PERMISSIONS,
  isGmRole,
  normalizeWorldPermissions,
  roleAtLeast,
  roleHasPermission,
} from "./permissions";

describe("permissions", () => {
  it("orders roles from Player to GM", () => {
    expect(roleAtLeast("GM", "AssistantGM")).toBe(true);
    expect(roleAtLeast("AssistantGM", "TrustedPlayer")).toBe(true);
    expect(roleAtLeast("TrustedPlayer", "Player")).toBe(true);
    expect(roleAtLeast("Player", "TrustedPlayer")).toBe(false);
    expect(isGmRole("GM")).toBe(true);
    expect(isGmRole("AssistantGM")).toBe(true);
    expect(isGmRole("TrustedPlayer")).toBe(false);
  });

  it("normalizes invalid entries back to defaults", () => {
    const norm = normalizeWorldPermissions({
      useScriptMacros: "Player",
      createTokens: "BOGUS",
    });
    expect(norm.useScriptMacros).toBe("Player");
    expect(norm.createTokens).toBe(DEFAULT_WORLD_PERMISSIONS.createTokens);
  });

  it("evaluates role permissions with GM override", () => {
    const perms = normalizeWorldPermissions({ useScriptMacros: "TrustedPlayer" });
    expect(roleHasPermission("Player", "useScriptMacros", perms)).toBe(false);
    expect(roleHasPermission("TrustedPlayer", "useScriptMacros", perms)).toBe(true);
    expect(roleHasPermission("GM", "manageExtensions", perms)).toBe(true);
    expect(roleHasPermission("AssistantGM", "manageExtensions", perms)).toBe(false);
  });
});
