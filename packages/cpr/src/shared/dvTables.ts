// Cyberpunk RED ranged attack DV tables ported 1:1 from
// fvtt-cyberpunk-red-core/src/packs/internal/dv-tables/ (Core Rulebook p. 173).

export interface DvRangeBand {
  readonly min: number;
  readonly max: number;
  readonly label: string;
}

export interface DvTable {
  readonly name: string;
  readonly values: readonly (number | null)[];
}

export const CPR_DV_RANGE_BANDS: readonly DvRangeBand[] = [
  { min: 0, max: 6, label: "0–6m" },
  { min: 7, max: 12, label: "7–12m" },
  { min: 13, max: 25, label: "13–25m" },
  { min: 26, max: 50, label: "26–50m" },
  { min: 51, max: 100, label: "51–100m" },
  { min: 101, max: 200, label: "101–200m" },
  { min: 201, max: 400, label: "201–400m" },
  { min: 401, max: 800, label: "401–800m" },
] as const;

export const CPR_DV_TABLES: readonly DvTable[] = [
  { name: "DV Pistol", values: [13, 15, 20, 25, 30, 30, null, null] },
  { name: "DV Long-Barrel Pistol", values: [14, 13, 14, 20, 25, 28, 30, null] },
  { name: "DV SMG", values: [15, 13, 15, 20, 25, 25, 30, null] },
  { name: "DV SMG (Autofire)", values: [20, 17, 20, 25, 30, null, null, null] },
  { name: "DV Shotgun (Slug)", values: [13, 15, 20, 25, 30, 35, null, null] },
  { name: "DV Assault Rifle", values: [17, 16, 15, 13, 15, 20, 25, 30] },
  { name: "DV Assault Rifle (Autofire)", values: [22, 20, 17, 20, 25, null, null, null] },
  { name: "DV Sniper Rifle", values: [30, 25, 25, 15, 16, 17, 20, 20] },
  { name: "DV Bows & Crossbows", values: [15, 13, 15, 17, 20, 22, null, null] },
  { name: "DV Grenade Launcher", values: [16, 15, 15, 17, 20, 22, 25, null] },
  { name: "DV Rocket Launcher", values: [17, 16, 15, 15, 20, 20, 25, 30] },
  { name: "DV Thrown Weapon", values: [16, 15, 15, null, null, null, null, null] },
] as const;

export function getDvTable(name: string | undefined | null): DvTable | null {
  if (!name) return null;
  return CPR_DV_TABLES.find((t) => t.name === name) ?? null;
}

export function getDvBandIndex(distanceMeters: number): number {
  if (!Number.isFinite(distanceMeters) || distanceMeters < 0) return -1;
  return CPR_DV_RANGE_BANDS.findIndex((b) => distanceMeters >= b.min && distanceMeters <= b.max);
}

export function lookupDv(
  tableName: string | undefined | null,
  distanceMeters: number,
): { bandIndex: number; band: DvRangeBand; dv: number | null } | null {
  const table = getDvTable(tableName);
  if (!table) return null;
  const bandIndex = getDvBandIndex(distanceMeters);
  const band = CPR_DV_RANGE_BANDS[bandIndex];
  if (bandIndex < 0 || !band) return null;
  return {
    bandIndex,
    band,
    dv: table.values[bandIndex] ?? null,
  };
}
