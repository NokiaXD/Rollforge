import { describe, expect, it } from "vitest";
import {
  DEFAULT_CPR_WORLD_SETTINGS,
  normalizeCprWorldSettings,
} from "./settings";

describe("normalizeCprWorldSettings", () => {
  it("returns defaults when given null or empty object", () => {
    expect(normalizeCprWorldSettings(null)).toEqual(DEFAULT_CPR_WORLD_SETTINGS);
    expect(normalizeCprWorldSettings({})).toEqual(DEFAULT_CPR_WORLD_SETTINGS);
  });

  it("preserves valid custom values", () => {
    expect(
      normalizeCprWorldSettings({
        currencyLabel: "€$",
        autoAblation: false,
        defaultAblationAmount: 2,
        headshotMultiplier: 3,
        enableCriticalInjuries: false,
        woundPenaltyEnabled: false,
      }),
    ).toEqual({
      currencyLabel: "€$",
      autoAblation: false,
      defaultAblationAmount: 2,
      headshotMultiplier: 3,
      enableCriticalInjuries: false,
      woundPenaltyEnabled: false,
    });
  });

  it("clamps numeric values and rejects invalid types", () => {
    expect(
      normalizeCprWorldSettings({
        currencyLabel: "   ",
        autoAblation: "yes",
        defaultAblationAmount: 99,
        headshotMultiplier: 0,
        enableCriticalInjuries: 123,
        woundPenaltyEnabled: null,
      }),
    ).toEqual({
      currencyLabel: "eb",
      autoAblation: true,
      defaultAblationAmount: 10,
      headshotMultiplier: 1,
      enableCriticalInjuries: true,
      woundPenaltyEnabled: true,
    });

    expect(
      normalizeCprWorldSettings({
        currencyLabel: "abcdefghijklmnopqrstuvwxyz",
        defaultAblationAmount: -5,
        headshotMultiplier: 9,
      }),
    ).toMatchObject({
      currencyLabel: "abcdefghijklmnop",
      defaultAblationAmount: 0,
      headshotMultiplier: 4,
    });
  });
});
