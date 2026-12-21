import { describe, expect, it, beforeEach } from "vitest";
import {
  activeThemeId,
  allThemes,
  clearThemesForTesting,
  parseCssHexColor,
  registerTheme,
  setActiveTheme,
} from "./clientThemes";

describe("clientThemes", () => {
  beforeEach(() => {
    window.localStorage.clear();
    clearThemesForTesting();
  });

  it("exposes built-in M3 themes and defaults to m3-dark", () => {
    expect(activeThemeId.value).toBe("m3-dark");
    expect(document.documentElement.getAttribute("data-rf-theme")).toBe("m3-dark");
    const ids = allThemes.value.map((t) => t.theme.id);
    expect(ids).toContain("m3-dark");
    expect(ids).toContain("m3-light");
    expect(ids).toContain("arcane");
  });

  it("registers an extension theme, applies tokens/cssText, and cleans up on unregister", () => {
    const dispose = registerTheme("cpr", {
      id: "cpr",
      label: "Cyberpunk RED",
      colorScheme: "dark",
      tokens: {
        "--rf-primary": "#ff453a",
        "--rf-map-void": "#0a0708",
      },
      cssText: "html[data-rf-theme='cpr'] { --rf-r-md: 6px; }",
      defaultForSystem: true,
    });

    expect(activeThemeId.value).toBe("cpr");
    expect(document.documentElement.getAttribute("data-rf-theme")).toBe("cpr");
    expect(document.documentElement.style.getPropertyValue("--rf-primary")).toBe("#ff453a");
    expect(document.getElementById("rf-active-theme-style")?.textContent).toContain("--rf-r-md");

    dispose();
    expect(activeThemeId.value).toBe("m3-dark");
    expect(document.documentElement.style.getPropertyValue("--rf-primary")).toBe("");
    expect(document.getElementById("rf-active-theme-style")).toBeNull();
  });

  it("persists explicit user theme choice and ignores defaultForSystem override", () => {
    setActiveTheme("m3-light", true);
    expect(window.localStorage.getItem("rollforge.theme")).toBe("m3-light");

    registerTheme("cpr", {
      id: "cpr",
      label: "Cyberpunk RED",
      colorScheme: "dark",
      defaultForSystem: true,
    });

    expect(activeThemeId.value).toBe("m3-light");
  });

  it("parses short and full hex colors with fallback", () => {
    expect(parseCssHexColor("#abc", 0)).toBe(0xaabbcc);
    expect(parseCssHexColor(" #0d1016 ", 0)).toBe(0x0d1016);
    expect(parseCssHexColor("invalid", 0x123456)).toBe(0x123456);
    expect(parseCssHexColor(null, 0x123456)).toBe(0x123456);
  });
});
