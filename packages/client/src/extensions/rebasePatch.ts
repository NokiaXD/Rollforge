function getByPath(obj: unknown, path: string): unknown {
  const parts = path.split(".");
  let cur: unknown = obj;
  for (const key of parts) {
    if (cur === null || cur === undefined || typeof cur !== "object") return undefined;
    cur = (cur as Record<string, unknown>)[key];
  }
  return cur;
}

function deepEqual(a: unknown, b: unknown): boolean {
  if (Object.is(a, b)) return true;
  if (typeof a !== "object" || a === null || typeof b !== "object" || b === null) return false;
  if (Array.isArray(a) !== Array.isArray(b)) return false;
  if (Array.isArray(a) && Array.isArray(b)) {
    if (a.length !== b.length) return false;
    for (let i = 0; i < a.length; i++) {
      if (!deepEqual(a[i], b[i])) return false;
    }
    return true;
  }
  const aObj = a as Record<string, unknown>;
  const bObj = b as Record<string, unknown>;
  const aKeys = Object.keys(aObj);
  const bKeys = Object.keys(bObj);
  if (aKeys.length !== bKeys.length) return false;
  for (const key of aKeys) {
    if (!Object.prototype.hasOwnProperty.call(bObj, key)) return false;
    if (!deepEqual(aObj[key], bObj[key])) return false;
  }
  return true;
}

export type RebasePatchResult =
  | { ok: true; patch: Record<string, unknown> }
  | { ok: false; conflicts: string[] };

/**
 * Checks whether a dotted-path `patch` made against `baseDoc` can be cleanly
 * reapplied onto `freshDoc` without clobbering concurrent edits on the same
 * paths.
 */
export function tryRebasePatch(
  baseDoc: unknown,
  freshDoc: unknown,
  patch: Record<string, unknown>,
): RebasePatchResult {
  const conflicts: string[] = [];
  for (const path of Object.keys(patch)) {
    const baseVal = getByPath(baseDoc, path);
    const freshVal = getByPath(freshDoc, path);
    if (!deepEqual(baseVal, freshVal)) {
      conflicts.push(path);
    }
  }
  if (conflicts.length > 0) {
    return { ok: false, conflicts };
  }
  return { ok: true, patch: { ...patch } };
}
