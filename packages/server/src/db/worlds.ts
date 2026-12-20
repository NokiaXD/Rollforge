import { existsSync, mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";

export const WORLD_ID_RE = /^[a-zA-Z0-9_-]{1,64}$/;

export interface WorldMetadata {
  id: string;
  title: string;
  system: string | null;
  modules: string[];
  createdAt: string;
  lastPlayedAt?: string;
}

export function worldDbPath(dataDir: string, worldId: string): string {
  return join(dataDir, "worlds", worldId, "world.db");
}

export function worldDirPath(dataDir: string, worldId: string): string {
  return join(dataDir, "worlds", worldId);
}

export function worldMetaPath(dataDir: string, worldId: string): string {
  return join(dataDir, "worlds", worldId, "world.json");
}

export function activeWorldFilePath(dataDir: string): string {
  return join(dataDir, "active-world.json");
}

export function ensureWorldDir(dataDir: string, worldId: string): string {
  mkdirSync(join(dataDir, "worlds", worldId), { recursive: true });
  return worldDbPath(dataDir, worldId);
}

export function assertValidWorldId(worldId: string): void {
  if (!WORLD_ID_RE.test(worldId)) {
    throw new Error(`Invalid world id "${worldId}": must match ${WORLD_ID_RE.source}`);
  }
}

export function readActiveWorldId(dataDir: string): string | null {
  const path = activeWorldFilePath(dataDir);
  if (!existsSync(path)) return null;
  try {
    const parsed = JSON.parse(readFileSync(path, "utf8")) as { worldId?: unknown };
    if (typeof parsed.worldId === "string" && WORLD_ID_RE.test(parsed.worldId)) {
      return parsed.worldId;
    }
  } catch {
    // ignore corrupt active-world.json
  }
  return null;
}

export function writeActiveWorldId(dataDir: string, worldId: string): void {
  assertValidWorldId(worldId);
  mkdirSync(dataDir, { recursive: true });
  writeFileSync(activeWorldFilePath(dataDir), JSON.stringify({ worldId }, null, 2), "utf8");
}

export function getWorld(dataDir: string, worldId: string): WorldMetadata | null {
  assertValidWorldId(worldId);
  const metaPath = worldMetaPath(dataDir, worldId);
  if (existsSync(metaPath)) {
    try {
      const parsed = JSON.parse(readFileSync(metaPath, "utf8")) as Partial<WorldMetadata>;
      return {
        id: worldId,
        title: typeof parsed.title === "string" && parsed.title.trim() ? parsed.title : worldId,
        system: typeof parsed.system === "string" ? parsed.system : null,
        modules: Array.isArray(parsed.modules)
          ? parsed.modules.filter((m): m is string => typeof m === "string")
          : [],
        createdAt: typeof parsed.createdAt === "string" ? parsed.createdAt : new Date().toISOString(),
        ...(typeof parsed.lastPlayedAt === "string" ? { lastPlayedAt: parsed.lastPlayedAt } : {}),
      };
    } catch {
      return null;
    }
  }
  if (existsSync(worldDbPath(dataDir, worldId))) {
    return {
      id: worldId,
      title: worldId === "default" ? "Default World" : worldId,
      system: null,
      modules: [],
      createdAt: new Date().toISOString(),
    };
  }
  return null;
}

export function ensureWorldMetadata(
  dataDir: string,
  worldId: string,
  defaultModules: string[] = [],
): WorldMetadata {
  assertValidWorldId(worldId);
  ensureWorldDir(dataDir, worldId);
  const existing = getWorld(dataDir, worldId);
  const metaPath = worldMetaPath(dataDir, worldId);
  if (existing && existsSync(metaPath)) {
    return existing;
  }
  const meta: WorldMetadata = {
    id: worldId,
    title: worldId === "default" ? "Default World" : worldId,
    system: null,
    modules: [...defaultModules],
    createdAt: existing?.createdAt ?? new Date().toISOString(),
  };
  writeFileSync(metaPath, JSON.stringify(meta, null, 2), "utf8");
  return meta;
}

export function listWorlds(dataDir: string): WorldMetadata[] {
  const worldsRoot = join(dataDir, "worlds");
  if (!existsSync(worldsRoot)) return [];
  const out: WorldMetadata[] = [];
  for (const entry of readdirSync(worldsRoot, { withFileTypes: true })) {
    if (!entry.isDirectory() || !WORLD_ID_RE.test(entry.name)) continue;
    const meta = getWorld(dataDir, entry.name);
    if (meta) out.push(meta);
  }
  out.sort((a, b) => a.title.localeCompare(b.title));
  return out;
}

export function createWorld(
  dataDir: string,
  input: { id: string; title: string; system: string | null; modules?: string[] },
): WorldMetadata {
  assertValidWorldId(input.id);
  const dir = worldDirPath(dataDir, input.id);
  if (existsSync(worldMetaPath(dataDir, input.id)) || existsSync(worldDbPath(dataDir, input.id))) {
    throw new Error(`World "${input.id}" already exists`);
  }
  mkdirSync(dir, { recursive: true });
  const meta: WorldMetadata = {
    id: input.id,
    title: input.title.trim() || input.id,
    system: input.system ?? null,
    modules: Array.isArray(input.modules) ? [...new Set(input.modules)] : [],
    createdAt: new Date().toISOString(),
  };
  writeFileSync(worldMetaPath(dataDir, input.id), JSON.stringify(meta, null, 2), "utf8");
  return meta;
}

export function updateWorld(
  dataDir: string,
  worldId: string,
  patch: { title?: string; system?: string | null; modules?: string[]; lastPlayedAt?: string },
): WorldMetadata {
  const existing = getWorld(dataDir, worldId);
  if (!existing) throw new Error(`World "${worldId}" not found`);
  const next: WorldMetadata = {
    ...existing,
    ...(patch.title !== undefined ? { title: patch.title.trim() || existing.id } : {}),
    ...(patch.system !== undefined ? { system: patch.system } : {}),
    ...(patch.modules !== undefined ? { modules: [...new Set(patch.modules)] } : {}),
    ...(patch.lastPlayedAt !== undefined ? { lastPlayedAt: patch.lastPlayedAt } : {}),
  };
  mkdirSync(worldDirPath(dataDir, worldId), { recursive: true });
  writeFileSync(worldMetaPath(dataDir, worldId), JSON.stringify(next, null, 2), "utf8");
  return next;
}

export function deleteWorld(dataDir: string, worldId: string): void {
  assertValidWorldId(worldId);
  const dir = worldDirPath(dataDir, worldId);
  if (!existsSync(dir)) {
    throw new Error(`World "${worldId}" not found`);
  }
  rmSync(dir, { recursive: true, force: true });
}
