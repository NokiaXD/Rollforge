function escapeRegExp(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

/**
 * Generates stable numeric suffixes for duplicate NPC tokens on a scene.
 * Existing tokens are never renumbered when another token is removed.
 * Example: ["Goblin", "Goblin 2"] -> "Goblin 3"
 *          ["Goblin 2"]           -> "Goblin" (baseName unused)
 *          ["Goblin", "Goblin 3"] -> "Goblin 4"
 */
export function nextNpcTokenName(
  baseName: string,
  existingNames: Iterable<string>,
): string {
  const existing = new Set<string>();
  const re = new RegExp(`^${escapeRegExp(baseName)}(?: (\\d+))?$`);
  let maxSuffix = 0;

  for (const name of existingNames) {
    existing.add(name);
    const match = re.exec(name);
    if (!match) continue;
    const suffix = match[1] ? Number.parseInt(match[1], 10) : 1;
    if (Number.isFinite(suffix) && suffix > maxSuffix) {
      maxSuffix = suffix;
    }
  }

  if (!existing.has(baseName)) {
    return baseName;
  }
  return `${baseName} ${maxSuffix + 1}`;
}
