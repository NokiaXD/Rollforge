import type { Document, TokenBar } from "@rollforge/protocol";
import { getInPath } from "../state/documents";

export interface ResolvedTokenBar {
  value: number;
  max: number;
  ratio: number;
  color: number;
  label: string;
}

function toFiniteNumber(raw: unknown): number | null {
  if (typeof raw === "number" && Number.isFinite(raw)) return raw;
  if (typeof raw === "string" && raw.trim() !== "") {
    const parsed = Number(raw);
    if (Number.isFinite(parsed)) return parsed;
  }
  return null;
}

/**
 * Picks a bar fill color by slot index and fill ratio:
 * - Slot 0 (primary / HP): green -> amber -> red as ratio drops.
 * - Slot 1 (secondary / resource): sky blue.
 * - Slot 2: purple.
 * - Slot 3+: orange.
 */
export function tokenBarColor(index: number, ratio: number): number {
  if (index === 0) {
    if (ratio > 0.5) return 0x22c55e;
    if (ratio > 0.25) return 0xf59e0b;
    return 0xef4444;
  }
  if (index === 1) return 0x38bdf8;
  if (index === 2) return 0xa855f7;
  return 0xf97316;
}

/**
 * Resolves manual `{ value, max }` and actor-linked `{ attribute, maxAttribute }`
 * token bars into render-ready ratios, labels and colors.
 * Linked bars where the actor holds `{ value, max }` at `attribute` are also supported.
 */
export function resolveTokenBars(
  bars: TokenBar[] | undefined,
  actorDoc: Document | null | undefined,
): ResolvedTokenBar[] {
  if (!bars || bars.length === 0) return [];
  const resolved: ResolvedTokenBar[] = [];

  for (let i = 0; i < bars.length; i++) {
    const bar = bars[i]!;
    let value: number | null = null;
    let max: number | null = null;

    if ("value" in bar) {
      value = toFiniteNumber(bar.value);
      max = toFiniteNumber(bar.max);
    } else if (actorDoc) {
      const rawVal = getInPath(actorDoc, bar.attribute);
      if (rawVal && typeof rawVal === "object" && !Array.isArray(rawVal)) {
        const obj = rawVal as Record<string, unknown>;
        value = toFiniteNumber(obj.value);
        max = bar.maxAttribute
          ? toFiniteNumber(getInPath(actorDoc, bar.maxAttribute))
          : toFiniteNumber(obj.max);
      } else {
        value = toFiniteNumber(rawVal);
        if (bar.maxAttribute) {
          max = toFiniteNumber(getInPath(actorDoc, bar.maxAttribute));
        } else {
          // Common convention: sibling max or <attr>Max if unset
          const dotIdx = bar.attribute.lastIndexOf(".");
          if (dotIdx >= 0) {
            const parent = getInPath(actorDoc, bar.attribute.slice(0, dotIdx));
            if (parent && typeof parent === "object") {
              max = toFiniteNumber((parent as Record<string, unknown>).max);
            }
          }
        }
      }
    }

    if (value === null) continue;
    const safeMax = max !== null && max > 0 ? max : Math.max(value, 1);
    const ratio = Math.max(0, Math.min(1, value / safeMax));
    resolved.push({
      value,
      max: max !== null && max >= 0 ? max : safeMax,
      ratio,
      color: tokenBarColor(i, ratio),
      label: max !== null && max > 0 ? `${Math.round(value)}/${Math.round(max)}` : `${Math.round(value)}`,
    });
  }

  return resolved;
}
