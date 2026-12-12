import { describe, it, expect, beforeEach, afterEach } from "vitest";
import { mkdtempSync, rmSync, writeFileSync, existsSync, readFileSync, mkdirSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { gzipSync } from "node:zlib";
import { openWorldDb } from "./connection";
import { DocumentStore } from "./documentStore";
import { encodeTar, decodeTar, packWorldArchive, parseWorldArchive, writeUnpackedWorld } from "./worldArchive";

describe("worldArchive", () => {
  let dir: string;

  beforeEach(() => {
    dir = mkdtempSync(join(tmpdir(), "rf-world-archive-"));
  });

  afterEach(() => {
    rmSync(dir, { recursive: true, force: true });
  });

  it("encodes and decodes tar entries cleanly", () => {
    const tar = encodeTar([
      { name: "world.db", data: Buffer.from("hello") },
      { name: "assets/map.png", data: Buffer.from([1, 2, 3, 4]) },
    ]);
    const entries = decodeTar(tar);
    expect(entries).toHaveLength(2);
    expect(entries[0]!.name).toBe("world.db");
    expect(entries[0]!.data.toString("utf8")).toBe("hello");
    expect(entries[1]!.name).toBe("assets/map.png");
    expect([...entries[1]!.data]).toEqual([1, 2, 3, 4]);
  });

  it("packs and unpacks a full world database + assets", async () => {
    const srcDbPath = join(dir, "src.db");
    const srcAssets = join(dir, "src-assets");
    mkdirSync(srcAssets, { recursive: true });
    writeFileSync(join(srcAssets, "aabbcc.png"), Buffer.from([0x89, 0x50, 0x4e, 0x47]));

    const db = openWorldDb(srcDbPath);
    const store = new DocumentStore(db);
    store.save({
      id: "j1",
      type: "Journal",
      name: "Test Journal",
      system: { content: "Secret" },
      flags: {},
      ownership: { default: "NONE" },
    });

    const archive = await packWorldArchive(db, srcAssets);
    db.close();

    const unpacked = parseWorldArchive(archive);
    expect(unpacked.assets).toHaveLength(1);
    expect(unpacked.assets[0]!.filename).toBe("aabbcc.png");

    const dstDbPath = join(dir, "dst.db");
    const dstAssets = join(dir, "dst-assets");
    writeUnpackedWorld(unpacked, dstDbPath, dstAssets);

    expect(existsSync(join(dstAssets, "aabbcc.png"))).toBe(true);
    expect(readFileSync(join(dstAssets, "aabbcc.png"))[0]).toBe(0x89);

    const reopened = openWorldDb(dstDbPath);
    const reopenedStore = new DocumentStore(reopened);
    expect(reopenedStore.getById("j1")?.name).toBe("Test Journal");
    reopened.close();
  });

  it("rejects path traversal and invalid SQLite headers", () => {
    const badPath = gzipSync(encodeTar([{ name: "../evil.txt", data: Buffer.from("x") }]));
    expect(() => parseWorldArchive(badPath)).toThrow(/unsafe-archive-path/);

    const badSqlite = gzipSync(encodeTar([{ name: "world.db", data: Buffer.from("not-sqlite") }]));
    expect(() => parseWorldArchive(badSqlite)).toThrow(/invalid-sqlite-db/);
  });
});
