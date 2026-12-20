export const GRID_COLOR_PRESETS = [
  "#2c313a",
  "#475569",
  "#94a3b8",
  "#ffffff",
  "#000000",
  "#4f8cff",
  "#ef4444",
  "#f59e0b",
  "#10b981",
] as const;

export const BG_COLOR_PRESETS = [
  "#0f1115",
  "#181a1f",
  "#000000",
  "#1e293b",
  "#292524",
  "#14532d",
  "#1e3a5f",
  "#3b1d2a",
] as const;

export const SCALE_PRESETS: ReadonlyArray<{ label: string; length: number; units: "ft" | "m" }> = [
  { label: "5 ft", length: 5, units: "ft" },
  { label: "10 ft", length: 10, units: "ft" },
  { label: "1.5 m", length: 1.5, units: "m" },
  { label: "2 m", length: 2, units: "m" },
];

const SCENE_ID_RE = /^[a-zA-Z0-9_-]{1,128}$/;
const HEX_COLOR_RE = /^#[0-9a-fA-F]{6}$/;

/**
 * Returns true if `value` points to an image URL (absolute http/https,
 * root-relative such as `/uploads/...`, or an image data URL).
 */
export function isImageUrl(value: string): boolean {
  const v = value.trim();
  if (!v) return false;
  return (
    /^https?:\/\//i.test(v) ||
    v.startsWith("/") ||
    /^data:image\//i.test(v)
  );
}

/**
 * Returns true if `value` is a strict 6-digit hex color (`#rrggbb`).
 */
export function isHexColor(value: string): boolean {
  return HEX_COLOR_RE.test(value.trim());
}

/**
 * Returns true if `id` satisfies the DocumentStore ID rules.
 */
export function isValidSceneId(id: string): boolean {
  return SCENE_ID_RE.test(id);
}

/**
 * Builds a valid, unique scene ID from a human-readable name.
 */
export function slugifySceneId(name: string, existingIds: ReadonlySet<string>): string {
  const normalized = name
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 64);

  const base = normalized || "escena";
  if (!existingIds.has(base)) return base;

  let n = 2;
  while (existingIds.has(`${base}-${n}`)) {
    n += 1;
  }
  return `${base}-${n}`;
}

/**
 * Computes tile dimensions that fit an image of `imgWidth × imgHeight` px
 * using the given `gridSize` in px per tile.
 */
export function tilesForImageSize(
  imgWidth: number,
  imgHeight: number,
  gridSize: number,
): { width: number; height: number } {
  const safeGrid = gridSize > 0 && Number.isFinite(gridSize) ? gridSize : 50;
  return {
    width: Math.max(1, Math.round(imgWidth / safeGrid)),
    height: Math.max(1, Math.round(imgHeight / safeGrid)),
  };
}
