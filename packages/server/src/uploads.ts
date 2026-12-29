import express, { Router, type Request, type Response, type NextFunction } from "express";
import { existsSync, mkdirSync, readdirSync, statSync, unlinkSync, writeFileSync } from "node:fs";
import { join, extname } from "node:path";
import { createHash } from "node:crypto";
import { requireAuth, requireGm } from "./auth/middleware";

const IMAGE_TYPES = new Set(["png", "jpg", "jpeg", "gif", "webp"]);
const AUDIO_TYPES = new Set(["mp3", "ogg", "wav", "webm"]);
const GM_MAX_SIZE = 25 * 1024 * 1024; // 25 MB for GM maps and audio
const PLAYER_MAX_SIZE = 2 * 1024 * 1024; // 2 MB for player portraits
const MAX_JSON_SIZE = 10 * 1024 * 1024;
// base64 inflates 4/3, plus a little slack for the JSON envelope around the data URL.
const MAX_JSON_REQUEST_BYTES = Math.ceil((MAX_JSON_SIZE * 4) / 3) + 1024;
const MAX_RAW_REQUEST_BYTES = GM_MAX_SIZE + 1024;

const MIME_TO_EXT: Record<string, string> = {
  "image/png": "png",
  "image/jpeg": "jpg",
  "image/jpg": "jpg",
  "image/gif": "gif",
  "image/webp": "webp",
  "audio/mpeg": "mp3",
  "audio/mp3": "mp3",
  "audio/ogg": "ogg",
  "audio/wav": "wav",
  "audio/wave": "wav",
  "audio/x-wav": "wav",
  "audio/webm": "webm",
};

const ASSET_FILENAME_RE = /^[a-f0-9]{32}\.(png|jpg|gif|webp|mp3|ogg|wav|webm)$/;

// Real content sniff. The declared MIME is client-controlled, so bytes decide:
// a mismatch is a 400, never a silent re-label (a .html body must not become a .png).
export function matchesMagic(buf: Buffer, ext: string): boolean {
  switch (ext) {
    case "png":
      return (
        buf.length >= 8 &&
        buf[0] === 0x89 && buf[1] === 0x50 && buf[2] === 0x4e && buf[3] === 0x47 &&
        buf[4] === 0x0d && buf[5] === 0x0a && buf[6] === 0x1a && buf[7] === 0x0a
      );
    case "jpg":
      return buf.length >= 3 && buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff;
    case "gif":
      return (
        buf.length >= 6 &&
        (buf.toString("latin1", 0, 6) === "GIF87a" || buf.toString("latin1", 0, 6) === "GIF89a")
      );
    case "webp":
      return (
        buf.length >= 12 &&
        buf.toString("latin1", 0, 4) === "RIFF" &&
        buf.toString("latin1", 8, 12) === "WEBP"
      );
    case "mp3":
      return (
        (buf.length >= 3 && buf[0] === 0x49 && buf[1] === 0x44 && buf[2] === 0x33) || // ID3
        (buf.length >= 2 && buf[0] === 0xff && (buf[1]! & 0xe0) === 0xe0) // MPEG frame sync
      );
    case "ogg":
      return buf.length >= 4 && buf.toString("latin1", 0, 4) === "OggS";
    case "wav":
      return (
        buf.length >= 12 &&
        buf.toString("latin1", 0, 4) === "RIFF" &&
        buf.toString("latin1", 8, 12) === "WAVE"
      );
    case "webm":
      return (
        buf.length >= 4 &&
        buf[0] === 0x1a && buf[1] === 0x45 && buf[2] === 0xdf && buf[3] === 0xa3
      );
    default:
      return false;
  }
}

// Reject oversized uploads on Content-Length, BEFORE express.json / express.raw buffers the body.
export function rejectOversizedUpload(req: Request, res: Response, next: NextFunction): void {
  const len = req.headers["content-length"];
  const ct = String(req.headers["content-type"] ?? "").toLowerCase();
  const limit = ct.includes("application/json") ? MAX_JSON_REQUEST_BYTES : MAX_RAW_REQUEST_BYTES;
  if (len !== undefined) {
    const bytes = Number(len);
    if (Number.isFinite(bytes) && bytes > limit) {
      res.status(413).json({ error: "too-large" });
      return;
    }
  }
  next();
}

export interface UploadsOpts {
  // absolute or cwd-relative dir; we don't resolve to keep server cwd-agnostic.
  dir: string;
}

export function ensureUploadsDir(dir: string): void {
  if (!existsSync(dir)) mkdirSync(dir, { recursive: true });
}

function normalizeExt(raw: string): string {
  const lower = raw.toLowerCase().replace(/^\./, "");
  return lower === "jpeg" ? "jpg" : lower;
}

function resolveRawExt(req: Request): string | null {
  const ct = String(req.headers["content-type"] ?? "").split(";")[0]!.trim().toLowerCase();
  if (ct && MIME_TO_EXT[ct]) return MIME_TO_EXT[ct]!;
  const headerName = req.headers["x-file-name"];
  if (typeof headerName === "string" && headerName.length > 0) {
    const ext = normalizeExt(extname(headerName));
    if (IMAGE_TYPES.has(ext) || AUDIO_TYPES.has(ext)) return ext;
  }
  return null;
}

export function createUploadsRouter(opts: UploadsOpts): Router {
  ensureUploadsDir(opts.dir);
  const router = Router();
  const rawParser = express.raw({
    type: ["image/*", "audio/*", "application/octet-stream"],
    limit: GM_MAX_SIZE,
  });

  // Accepts either:
  // 1) raw binary body (Content-Type: image/* or audio/*, optional X-File-Name)
  // 2) JSON { data: "data:image/png;base64,...", name?: "map.png" }
  router.post("/", requireAuth, rawParser, (req: Request, res: Response) => {
    const isGm = req.user?.role === "GM";
    const maxSize = isGm ? GM_MAX_SIZE : PLAYER_MAX_SIZE;

    let buf: Buffer;
    let ext: string;

    if (Buffer.isBuffer(req.body)) {
      const detected = resolveRawExt(req);
      if (!detected) {
        res.status(400).json({ error: "unsupported-type" });
        return;
      }
      ext = detected;
      buf = req.body;
    } else {
      const body = (req.body ?? {}) as { data?: unknown; name?: unknown };
      if (
        typeof body.data !== "string" ||
        (!body.data.startsWith("data:image/") && !body.data.startsWith("data:audio/"))
      ) {
        res.status(400).json({ error: "bad-format" });
        return;
      }
      const match = /^data:(?:image|audio)\/([a-z0-9.+-]+);base64,(.+)$/.exec(body.data);
      if (!match) {
        res.status(400).json({ error: "bad-format" });
        return;
      }
      ext = normalizeExt(match[1]!);
      buf = Buffer.from(match[2]!, "base64");
    }

    const isImage = IMAGE_TYPES.has(ext);
    const isAudio = AUDIO_TYPES.has(ext);
    if (!isImage && !isAudio) {
      res.status(400).json({ error: "unsupported-type" });
      return;
    }
    if (isAudio && !isGm) {
      res.status(403).json({ error: "forbidden" });
      return;
    }
    if (buf.length === 0) {
      res.status(400).json({ error: "empty-file" });
      return;
    }
    if (buf.length > maxSize) {
      res.status(413).json({ error: "too-large" });
      return;
    }
    if (!matchesMagic(buf, ext)) {
      res.status(400).json({ error: "content-mismatch" });
      return;
    }
    const hash = createHash("sha256").update(buf).digest("hex").slice(0, 32);
    const filename = `${hash}.${ext}`;
    const dest = join(opts.dir, filename);
    const deduplicated = existsSync(dest);
    if (!deduplicated) {
      writeFileSync(dest, buf);
    }
    res.json({
      url: `/uploads/${filename}`,
      kind: isAudio ? "audio" : "image",
      size: buf.length,
      ...(deduplicated ? { deduplicated: true } : {}),
    });
  });

  return router;
}

export interface AssetInfo {
  filename: string;
  url: string;
  kind: "image" | "audio";
  size: number;
  mtimeMs: number;
}

export function createAssetsRouter(opts: UploadsOpts): Router {
  ensureUploadsDir(opts.dir);
  const router = Router();

  router.get("/", requireAuth, requireGm, (_req: Request, res: Response) => {
    const files = readdirSync(opts.dir);
    const assets: AssetInfo[] = [];
    for (const filename of files) {
      const m = ASSET_FILENAME_RE.exec(filename);
      if (!m) continue;
      const ext = m[1]!;
      const st = statSync(join(opts.dir, filename));
      if (!st.isFile()) continue;
      assets.push({
        filename,
        url: `/uploads/${filename}`,
        kind: AUDIO_TYPES.has(ext) ? "audio" : "image",
        size: st.size,
        mtimeMs: st.mtimeMs,
      });
    }
    assets.sort((a, b) => b.mtimeMs - a.mtimeMs);
    res.json({ assets });
  });

  router.delete("/:filename", requireAuth, requireGm, (req: Request, res: Response) => {
    const filename = String(req.params.filename ?? "");
    if (!ASSET_FILENAME_RE.test(filename)) {
      res.status(400).json({ error: "bad-filename" });
      return;
    }
    const target = join(opts.dir, filename);
    if (!existsSync(target)) {
      res.status(404).json({ error: "not-found" });
      return;
    }
    unlinkSync(target);
    res.json({ ok: true });
  });

  return router;
}
