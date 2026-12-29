import { describe, it, expect } from "vitest";
import { readdirSync, readFileSync, statSync } from "node:fs";
import { join, relative, resolve } from "node:path";
import express from "express";
import { createServer } from "node:http";
import { Server as SocketIOServer } from "socket.io";
import { openWorldDb } from "../db/connection";
import { DocumentStore } from "../db/documentStore";
import { createDocumentRouter } from "../db/documentRoutes";

const SRC_ROOT = resolve(__dirname, "..");
const REDACTION_FILE = resolve(SRC_ROOT, "security/redaction.ts");
const SOCKET_FILE = resolve(SRC_ROOT, "sync/socket.ts");

function walkTsFiles(dir: string): string[] {
  const out: string[] = [];
  for (const entry of readdirSync(dir)) {
    const full = join(dir, entry);
    const st = statSync(full);
    if (st.isDirectory()) {
      out.push(...walkTsFiles(full));
    } else if (entry.endsWith(".ts") && !entry.endsWith(".test.ts")) {
      out.push(full);
    }
  }
  return out;
}

describe("socket redaction architectural invariants", () => {
  it("invariant 1: forbids direct tokenCreated and TokenUpdated emits outside redaction.ts", () => {
    const files = walkTsFiles(SRC_ROOT);
    const violations: string[] = [];

    for (const file of files) {
      if (file === REDACTION_FILE) continue;
      const src = readFileSync(file, "utf8");
      const rel = relative(SRC_ROOT, file).replace(/\\/g, "/");

      if (/\.emit\(\s*["']tokenCreated["']/.test(src)) {
        violations.push(`${rel}: direct emit("tokenCreated")`);
      }
      if (/\.emit\(\s*["']event["']\s*,\s*\{[\s\S]{0,120}type:\s*["']TokenUpdated["']/.test(src)) {
        violations.push(`${rel}: direct emit("event", { type: "TokenUpdated" })`);
      }
      // Handshake and SetActiveScene in socket.ts emit redacted SceneCreated/FolderCreated directly per recipient
      if (file !== SOCKET_FILE) {
        if (/\.emit\(\s*["']event["'][\s\S]{0,120}type:\s*["'](SceneCreated|SceneUpdated|FolderCreated|FolderUpdated|FolderDeleted)["']/.test(src)) {
          violations.push(`${rel}: direct scene/folder event emit`);
        }
      }
    }

    expect(violations).toEqual([]);
  });

  it("invariant 2: blocks HTTP access to internal scene document types for non-GM users", async () => {
    const db = openWorldDb(":memory:");
    const store = new DocumentStore(db);
    store.save({ id: "tok-secret", type: "Token", name: "Secret Token", system: {}, flags: {}, ownership: { default: "OBSERVER" } });
    store.save({ id: "sc-secret", type: "Scene", name: "Secret Scene", system: {}, flags: {}, ownership: { default: "OBSERVER" } });
    store.save({ id: "fld-secret", type: "Folder", name: "Secret Folder", system: {}, flags: {}, ownership: { default: "OBSERVER" } });
    store.save({ id: "set-secret", type: "Setting", name: "Secret Setting", system: {}, flags: {}, ownership: { default: "OBSERVER" } });

    const app = express();
    app.use(express.json());
    const http = createServer(app);
    const io = new SocketIOServer(http);

    // Inject authenticated user from header for test isolation
    app.use((req, _res, next) => {
      const role = req.headers["x-test-role"] === "GM" ? "GM" : "Player";
      req.user = { sub: role === "GM" ? "gm" : "player", role };
      next();
    });
    app.use("/api/documents", createDocumentRouter({ store, io, gateSceneActive: true }));

    await new Promise<void>((r) => http.listen(0, r));
    const addr = http.address();
    const port = typeof addr === "object" && addr ? addr.port : 0;
    const base = `http://127.0.0.1:${port}`;

    try {
      for (const [type, id] of [
        ["Token", "tok-secret"],
        ["Scene", "sc-secret"],
        ["Folder", "fld-secret"],
        ["Setting", "set-secret"],
      ] as const) {
        const listPlayer = await fetch(`${base}/api/documents?type=${type}`, {
          headers: { "x-test-role": "Player" },
        });
        expect(listPlayer.status).toBe(403);

        const getPlayer = await fetch(`${base}/api/documents/${id}`, {
          headers: { "x-test-role": "Player" },
        });
        expect(getPlayer.status).toBe(403);

        const listGm = await fetch(`${base}/api/documents?type=${type}`, {
          headers: { "x-test-role": "GM" },
        });
        expect(listGm.status).toBe(200);
      }
    } finally {
      io.close();
      http.close();
      db.close();
    }
  });
});
