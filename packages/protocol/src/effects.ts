import type { Document } from "./documents";

export type ActiveEffectChangeMode = "add" | "multiply" | "override" | "min" | "max";

export interface ActiveEffectChange {
  key: string;
  mode: ActiveEffectChangeMode;
  value: number | string | boolean;
  priority?: number;
}

export interface ActiveEffectDuration {
  rounds?: number;
  turns?: number;
  remainingRounds?: number;
  remainingTurns?: number;
  startRound?: number;
  startTurn?: number;
  combatId?: string;
}

export interface ActiveEffectSystem {
  label?: string;
  icon?: string;
  color?: string;
  description?: string;
  disabled: boolean;
  transfer?: boolean;
  origin?: string;
  changes: ActiveEffectChange[];
  duration?: ActiveEffectDuration;
}

export type ActiveEffect = Document<ActiveEffectSystem>;

function getAtPath(obj: Record<string, unknown>, path: string): unknown {
  const parts = path.split(".");
  let cur: unknown = obj;
  for (const part of parts) {
    if (cur === null || typeof cur !== "object") return undefined;
    cur = (cur as Record<string, unknown>)[part];
  }
  return cur;
}

function setAtPath(target: Record<string, unknown>, path: string, value: unknown): void {
  const parts = path.split(".");
  let cur: Record<string, unknown> = target;
  for (let i = 0; i < parts.length - 1; i++) {
    const key = parts[i]!;
    const existing = cur[key];
    if (existing === null || typeof existing !== "object" || Array.isArray(existing)) {
      const next: Record<string, unknown> = {};
      cur[key] = next;
      cur = next;
    } else {
      cur = existing as Record<string, unknown>;
    }
  }
  const last = parts[parts.length - 1];
  if (last !== undefined) {
    cur[last] = value;
  }
}

function cloneJson<T>(value: T): T {
  if (value === null || typeof value !== "object") return value;
  if (Array.isArray(value)) return value.map((item) => cloneJson(item)) as unknown as T;
  const out: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(value as Record<string, unknown>)) {
    out[k] = cloneJson(v);
  }
  return out as T;
}

function toNumber(v: unknown): number | null {
  if (typeof v === "number" && Number.isFinite(v)) return v;
  if (typeof v === "string" && v.trim() !== "") {
    const n = Number(v);
    if (Number.isFinite(n)) return n;
  }
  return null;
}

export function applySingleEffectChange(
  current: unknown,
  change: ActiveEffectChange,
): unknown {
  if (change.mode === "override") {
    return change.value;
  }
  const curNum = toNumber(current) ?? 0;
  const valNum = toNumber(change.value);
  if (valNum === null) {
    return change.mode === "add" ? `${String(current ?? "")}${String(change.value)}` : current;
  }
  switch (change.mode) {
    case "add":
      return curNum + valNum;
    case "multiply":
      return curNum * valNum;
    case "min":
      return Math.min(curNum, valNum);
    case "max":
      return Math.max(curNum, valNum);
    default:
      return current;
  }
}

/**
 * Applies active (non-disabled) effects to a shallow-cloned copy of `doc.system`.
 * Never mutates the input document.
 */
export function applyActiveEffects<TSystem extends Record<string, unknown>>(
  system: TSystem,
  effects: readonly ActiveEffect[],
): TSystem {
  const result = cloneJson(system) as Record<string, unknown>;
  const pending: Array<{ change: ActiveEffectChange; order: number }> = [];
  let seq = 0;

  for (const effect of effects) {
    if (effect.system?.disabled) continue;
    for (const change of effect.system?.changes ?? []) {
      if (!change.key || !change.key.trim()) continue;
      pending.push({ change, order: seq++ });
    }
  }

  pending.sort((a, b) => {
    const pa = a.change.priority ?? 0;
    const pb = b.change.priority ?? 0;
    if (pa !== pb) return pa - pb;
    return a.order - b.order;
  });

  for (const { change } of pending) {
    const current = getAtPath(result, change.key);
    const next = applySingleEffectChange(current, change);
    setAtPath(result, change.key, next);
  }

  return result as TSystem;
}

export interface TickEffectResult {
  effect: ActiveEffect;
  expired: boolean;
}

/**
 * Advances remaining duration of an active effect by one turn or one round.
 * Returns the updated effect copy and whether it reached zero.
 */
export function tickEffectDuration(
  effect: ActiveEffect,
  unit: "turn" | "round",
): TickEffectResult | null {
  const dur = effect.system?.duration;
  if (!dur || effect.system.disabled) return null;

  if (unit === "turn") {
    const current = dur.remainingTurns ?? dur.turns;
    if (typeof current !== "number") return null;
    const next = Math.max(0, current - 1);
    const expired = next === 0;
    return {
      expired,
      effect: {
        ...effect,
        system: {
          ...effect.system,
          disabled: expired ? true : effect.system.disabled,
          duration: {
            ...dur,
            remainingTurns: next,
          },
        },
      },
    };
  }

  const current = dur.remainingRounds ?? dur.rounds;
  if (typeof current !== "number") return null;
  const next = Math.max(0, current - 1);
  const expired = next === 0;
  return {
    expired,
    effect: {
      ...effect,
      system: {
        ...effect.system,
        disabled: expired ? true : effect.system.disabled,
        duration: {
          ...dur,
          remainingRounds: next,
        },
      },
    },
  };
}
