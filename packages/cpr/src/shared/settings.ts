export interface CprWorldSettings {
  currencyLabel: string;
  autoAblation: boolean;
  defaultAblationAmount: number;
  headshotMultiplier: number;
  enableCriticalInjuries: boolean;
  woundPenaltyEnabled: boolean;
}

export const DEFAULT_CPR_WORLD_SETTINGS: Readonly<CprWorldSettings> = Object.freeze({
  currencyLabel: "eb",
  autoAblation: true,
  defaultAblationAmount: 1,
  headshotMultiplier: 2,
  enableCriticalInjuries: true,
  woundPenaltyEnabled: true,
});

export const CPR_WORLD_SETTINGS_KEYS = [
  "currencyLabel",
  "autoAblation",
  "defaultAblationAmount",
  "headshotMultiplier",
  "enableCriticalInjuries",
  "woundPenaltyEnabled",
] as const satisfies readonly (keyof CprWorldSettings)[];

function clampInt(raw: unknown, fallback: number, min: number, max: number): number {
  if (typeof raw !== "number" || !Number.isFinite(raw)) return fallback;
  return Math.min(max, Math.max(min, Math.floor(raw)));
}

export function normalizeCprWorldSettings(
  raw?: Record<string, unknown> | null,
): CprWorldSettings {
  const src = raw ?? {};
  const rawCurrency = typeof src["currencyLabel"] === "string" ? src["currencyLabel"].trim() : "";
  return {
    currencyLabel: rawCurrency.length > 0 ? rawCurrency.slice(0, 16) : DEFAULT_CPR_WORLD_SETTINGS.currencyLabel,
    autoAblation:
      typeof src["autoAblation"] === "boolean"
        ? src["autoAblation"]
        : DEFAULT_CPR_WORLD_SETTINGS.autoAblation,
    defaultAblationAmount: clampInt(
      src["defaultAblationAmount"],
      DEFAULT_CPR_WORLD_SETTINGS.defaultAblationAmount,
      0,
      10,
    ),
    headshotMultiplier: clampInt(
      src["headshotMultiplier"],
      DEFAULT_CPR_WORLD_SETTINGS.headshotMultiplier,
      1,
      4,
    ),
    enableCriticalInjuries:
      typeof src["enableCriticalInjuries"] === "boolean"
        ? src["enableCriticalInjuries"]
        : DEFAULT_CPR_WORLD_SETTINGS.enableCriticalInjuries,
    woundPenaltyEnabled:
      typeof src["woundPenaltyEnabled"] === "boolean"
        ? src["woundPenaltyEnabled"]
        : DEFAULT_CPR_WORLD_SETTINGS.woundPenaltyEnabled,
  };
}
