import { describe, it, expect, afterEach } from "vitest";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import {
  worldDbPath,
  ensureWorldDir,
  createWorld,
  listWorlds,
  updateWorld,
  deleteWorld,
  ensureWorldMetadata,
  readActiveWorldId,
  writeActiveWorldId,
} from "./worlds";

const tempDirs: string[] = [];

function makeTempDir(): string {
  const dir = mkdtempSync(join(tmpdir(), "rollforge-worlds-"));
  tempDirs.push(dir);
  return dir;
}

afterEach(() => {
  while (tempDirs.length > 0) {
    rmSync(tempDirs.pop()!, { recursive: true, force: true });
  }
});

describe("worlds", () => {
  it("worldDbPath joins dataDir/worlds/<id>/world.db", () => {
    expect(worldDbPath("/var/data", "campaign1")).toBe(
      join("/var/data", "worlds", "campaign1", "world.db"),
    );
  });

  it("ensureWorldDir creates the directory and returns the db path", () => {
    const dataDir = makeTempDir();
    const dbPath = ensureWorldDir(dataDir, "test-world");
    expect(dbPath).toBe(worldDbPath(dataDir, "test-world"));
    expect(() => ensureWorldDir(dataDir, "test-world")).not.toThrow();
  });

  it("creates, lists, updates, and deletes worlds with system and modules metadata", () => {
    const dataDir = makeTempDir();
    const created = createWorld(dataDir, {
      id: "night-city",
      title: "Night City",
      system: "cpr",
      modules: ["dice3d", "ruler"],
    });
    expect(created.system).toBe("cpr");
    expect(created.modules).toEqual(["dice3d", "ruler"]);

    const list = listWorlds(dataDir);
    expect(list.map((w) => w.id)).toEqual(["night-city"]);

    const updated = updateWorld(dataDir, "night-city", {
      modules: ["dice3d", "ruler", "item-piles"],
    });
    expect(updated.modules).toEqual(["dice3d", "ruler", "item-piles"]);

    deleteWorld(dataDir, "night-city");
    expect(listWorlds(dataDir)).toEqual([]);
  });

  it("persists active-world.json and ensures default metadata with system: null", () => {
    const dataDir = makeTempDir();
    expect(readActiveWorldId(dataDir)).toBeNull();
    writeActiveWorldId(dataDir, "default");
    expect(readActiveWorldId(dataDir)).toBe("default");

    const meta = ensureWorldMetadata(dataDir, "default", ["dice3d"]);
    expect(meta.system).toBeNull();
    expect(meta.modules).toEqual(["dice3d"]);
  });
});