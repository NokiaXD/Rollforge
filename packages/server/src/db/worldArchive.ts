import {
  existsSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  rmSync,
  statSync,
  writeFileSync,
} from "node:fs";
import { basename, join } from "node:path";
import { tmpdir } from "node:os";
import { randomBytes } from "node:crypto";
import { CORE_SCHEMA_VERSION } from "./connection";
import { VERSION } from "../version";
import { gunzipSync, gzipSync } from "node:zlib";
import type { Database as DB } from "better-sqlite3";

export interface TarEntry {
  name: string;
  data: Buffer;
}

const BLOCK = 512;
const SQLITE_MAGIC = "SQLite format 3\0";

function writeOctal(buf: Buffer, offset: number, length: number, value: number): void {
  const str = value.toString(8).padStart(length - 1, "0");
  buf.write(str, offset, length - 1, "ascii");
  buf[offset + length - 1] = 0;
}

export function encodeTar(entries: TarEntry[]): Buffer {
  const chunks: Buffer[] = [];
  const nowSec = Math.floor(Date.now() / 1000);

  for (const entry of entries) {
    const nameBytes = Buffer.byteLength(entry.name, "utf8");
    if (nameBytes === 0 || nameBytes > 99) {
      throw new Error(`Invalid tar entry name length: ${entry.name}`);
    }
    const header = Buffer.alloc(BLOCK, 0);
    header.write(entry.name, 0, Math.min(nameBytes, 100), "utf8");
    header.write("0000644\0", 100, 8, "ascii");
    header.write("0000000\0", 108, 8, "ascii");
    header.write("0000000\0", 116, 8, "ascii");
    writeOctal(header, 124, 12, entry.data.length);
    writeOctal(header, 136, 12, nowSec);
    header.fill(0x20, 148, 156); // checksum placeholder
    header.write("0", 156, 1, "ascii"); // regular file
    header.write("ustar\0", 257, 6, "ascii");
    header.write("00", 263, 2, "ascii");

    let sum = 0;
    for (let i = 0; i < BLOCK; i++) sum += header[i]!;
    const chk = sum.toString(8).padStart(6, "0");
    header.write(chk, 148, 6, "ascii");
    header[154] = 0;
    header[155] = 0x20;

    chunks.push(header);
    if (entry.data.length > 0) {
      chunks.push(entry.data);
      const rem = entry.data.length % BLOCK;
      if (rem !== 0) chunks.push(Buffer.alloc(BLOCK - rem, 0));
    }
  }

  chunks.push(Buffer.alloc(BLOCK * 2, 0));
  return Buffer.concat(chunks);
}

export function decodeTar(buf: Buffer): TarEntry[] {
  const entries: TarEntry[] = [];
  let offset = 0;

  while (offset + BLOCK <= buf.length) {
    const header = buf.subarray(offset, offset + BLOCK);
    offset += BLOCK;

    let allZero = true;
    for (let i = 0; i < BLOCK; i++) {
      if (header[i] !== 0) {
        allZero = false;
        break;
      }
    }
    if (allZero) break;

    const rawName = header.subarray(0, 100);
    const nullIdx = rawName.indexOf(0);
    const name = rawName.subarray(0, nullIdx >= 0 ? nullIdx : 100).toString("utf8");
    const sizeStr = header.subarray(124, 136).toString("ascii").replace(/\0.*$/, "").trim();
    const size = Number.parseInt(sizeStr || "0", 8);
    if (!Number.isFinite(size) || size < 0 || offset + size > buf.length) {
      throw new Error("corrupt-tar-entry");
    }

    const typeflag = String.fromCharCode(header[156] || 0x30);
    const data = Buffer.from(buf.subarray(offset, offset + size));
    const padded = Math.ceil(size / BLOCK) * BLOCK;
    offset += padded;

    if (typeflag === "0" || typeflag === "\0") {
      entries.push({ name, data });
    }
  }

  return entries;
}

export interface WorldArchiveManifest {
  coreVersion: string;
  coreSchemaVersion: number;
  exportedAt: number;
}

function isSafeArchivePath(name: string): boolean {
  if (name === "world.db" || name === "manifest.json") return true;
  if (!name.startsWith("assets/")) return false;
  const file = name.slice("assets/".length);
  return file.length > 0 && !file.includes("/") && !file.includes("\\") && file !== "." && file !== "..";
}

export async function packWorldArchive(db: DB, uploadsDir: string): Promise<Buffer> {
  const tmpFile = join(tmpdir(), `rollforge-export-${randomBytes(8).toString("hex")}.db`);
  try {
    await db.backup(tmpFile);
    const dbBytes = readFileSync(tmpFile);
    const manifest: WorldArchiveManifest = {
      coreVersion: VERSION,
      coreSchemaVersion: CORE_SCHEMA_VERSION,
      exportedAt: Date.now(),
    };
    const entries: TarEntry[] = [
      { name: "manifest.json", data: Buffer.from(JSON.stringify(manifest, null, 2), "utf8") },
      { name: "world.db", data: dbBytes },
    ];

    if (existsSync(uploadsDir)) {
      for (const file of readdirSync(uploadsDir)) {
        const full = join(uploadsDir, file);
        if (statSync(full).isFile()) {
          entries.push({ name: `assets/${basename(file)}`, data: readFileSync(full) });
        }
      }
    }

    return gzipSync(encodeTar(entries));
  } finally {
    if (existsSync(tmpFile)) rmSync(tmpFile, { force: true });
  }
}

export interface UnpackWorldResult {
  dbBytes: Buffer;
  assets: Array<{ filename: string; data: Buffer }>;
  manifest?: WorldArchiveManifest | undefined;
}

export function parseWorldArchive(archiveGz: Buffer): UnpackWorldResult {
  const tarBuf = gunzipSync(archiveGz);
  const entries = decodeTar(tarBuf);

  let dbBytes: Buffer | null = null;
  let manifest: WorldArchiveManifest | undefined;
  const assets: Array<{ filename: string; data: Buffer }> = [];

  for (const entry of entries) {
    if (!isSafeArchivePath(entry.name)) {
      throw new Error(`unsafe-archive-path:${entry.name}`);
    }
    if (entry.name === "manifest.json") {
      let parsed: unknown;
      try {
        parsed = JSON.parse(entry.data.toString("utf8"));
      } catch {
        throw new Error("invalid-manifest");
      }
      if (parsed && typeof parsed === "object") {
        const m = parsed as Partial<WorldArchiveManifest>;
        if (
          typeof m.coreSchemaVersion === "number" &&
          m.coreSchemaVersion > CORE_SCHEMA_VERSION
        ) {
          throw new Error(`schema-too-new:${m.coreSchemaVersion}`);
        }
        manifest = {
          coreVersion: typeof m.coreVersion === "string" ? m.coreVersion : "unknown",
          coreSchemaVersion:
            typeof m.coreSchemaVersion === "number" ? m.coreSchemaVersion : CORE_SCHEMA_VERSION,
          exportedAt: typeof m.exportedAt === "number" ? m.exportedAt : 0,
        };
      }
    } else if (entry.name === "world.db") {
      if (
        entry.data.length < SQLITE_MAGIC.length ||
        entry.data.subarray(0, SQLITE_MAGIC.length).toString("ascii") !== SQLITE_MAGIC
      ) {
        throw new Error("invalid-sqlite-db");
      }
      dbBytes = entry.data;
    } else if (entry.name.startsWith("assets/")) {
      assets.push({ filename: entry.name.slice("assets/".length), data: entry.data });
    }
  }

  if (!dbBytes) {
    throw new Error("missing-world-db");
  }

  return { dbBytes, assets, ...(manifest ? { manifest } : {}) };
}

export function writeUnpackedWorld(
  unpacked: UnpackWorldResult,
  dbPath: string,
  uploadsDir: string,
): void {
  mkdirSync(uploadsDir, { recursive: true });
  writeFileSync(dbPath, unpacked.dbBytes);
  // Remove stale WAL/SHM files if present so SQLite opens the imported snapshot cleanly
  for (const suffix of ["-wal", "-shm"]) {
    if (existsSync(`${dbPath}${suffix}`)) rmSync(`${dbPath}${suffix}`, { force: true });
  }
  for (const asset of unpacked.assets) {
    writeFileSync(join(uploadsDir, asset.filename), asset.data);
  }
}
