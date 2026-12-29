// Document migration contracts (§12). Steps run inside one SQLite transaction
// per step; the runner applies them in order from current `schemaVersion`
// up to the target declared by the extension's documentType contribution.
// Down-migrations are intentionally absent — see Paso 15 design doc.
export interface MigrationStep<TSystem = Record<string, unknown>> {
  from: number;
  to: number;
  up: (input: TSystem) => TSystem | Promise<TSystem>;
}

export type MigrationChain<TSystem = Record<string, unknown>> = Array<
  MigrationStep<TSystem>
>;

//  validation is a pure function so it lives next to the type.
// Returns the first issue it finds, or null when the chain is sound.
export function validateMigrationChain(
  chain: MigrationChain,
  targetVersion: number,
): string | null {
  if (chain.length === 0) {
    if (targetVersion === 0) return null;
    return `chain is empty but targetVersion is ${targetVersion}`;
  }
  let expected = chain[0]!.from;
  for (let i = 0; i < chain.length; i++) {
    const step = chain[i]!;
    if (step.from !== expected) {
      return `step ${i} starts at ${step.from}, expected ${expected}`;
    }
    if (step.to !== step.from + 1) {
      return `step ${i} (${step.from}→${step.to}) is not a single-version bump`;
    }
    if (step.from < 0 || step.to < 0) {
      return `step ${i} has negative version`;
    }
    expected = step.to;
  }
  const last = chain[chain.length - 1]!;
  if (last.to !== targetVersion) {
    return `chain ends at ${last.to} but targetVersion is ${targetVersion}`;
  }
  return null;
}

/**
 * Preserves top-level keys of `fromSystem` that disappeared in `toSystem`
 * inside `flags["core.retired"][stepKey]`, without altering the migrated
 * `TSystem` shape.
 */
export function archiveRetiredFields(
  fromSystem: unknown,
  toSystem: unknown,
  flags: Record<string, unknown>,
  stepKey: string,
): Record<string, unknown> {
  if (
    !fromSystem ||
    typeof fromSystem !== "object" ||
    Array.isArray(fromSystem) ||
    !toSystem ||
    typeof toSystem !== "object" ||
    Array.isArray(toSystem)
  ) {
    return flags;
  }
  const fromRec = fromSystem as Record<string, unknown>;
  const toRec = toSystem as Record<string, unknown>;
  const retired: Record<string, unknown> = {};
  let found = false;
  for (const key of Object.keys(fromRec)) {
    if (!(key in toRec) && fromRec[key] !== undefined) {
      retired[key] = fromRec[key];
      found = true;
    }
  }
  if (!found) return flags;
  const existingVault =
    flags["core.retired"] &&
    typeof flags["core.retired"] === "object" &&
    !Array.isArray(flags["core.retired"])
      ? (flags["core.retired"] as Record<string, unknown>)
      : {};
  return {
    ...flags,
    "core.retired": {
      ...existingVault,
      [stepKey]: retired,
    },
  };
}