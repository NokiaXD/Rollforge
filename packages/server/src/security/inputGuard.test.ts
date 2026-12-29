import { describe, it, expect, beforeEach, afterEach } from "vitest";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { request as httpRequest } from "node:http";
import { findDangerousPayloadIssue } from "./inputGuard";
import { setInPath } from "../db/documentRoutes";
import { createRollforgeServer, listen, type RollforgeServer } from "../server";

function rawJsonRequest(port: number, method: string, path: string, rawBody: string, cookie?: string) {
  return new Promise<{ status: number; body: string }>((resolve, reject) => {
    const headers: Record<string, string> = {
      "content-type": "application/json",
      "content-length": Buffer.byteLength(rawBody).toString(),
    };
    if (cookie) headers.cookie = cookie;
    const req = httpRequest({ host: "127.0.0.1", port, path, method, headers }, (res) => {
      const chunks: Buffer[] = [];
      res.on("data", (c) => chunks.push(c));
      res.on("end", () => resolve({ status: res.statusCode ?? 0, body: Buffer.concat(chunks).toString("utf8") }));
    });
    req.on("error", reject);
    req.write(rawBody);
    req.end();
  });
}

describe("inputGuard", () => {
  it("allows clean nested payloads", () => {
    expect(findDangerousPayloadIssue({ name: "Aria", stats: { hp: 10, tags: ["pc"] } })).toBeNull();
  });

  it("rejects strings containing NUL bytes", () => {
    expect(findDangerousPayloadIssue({ a: "hello\0world" })).toBe("nul-char");
    expect(findDangerousPayloadIssue(["ok", ["bad\0"]])).toBe("nul-char");
  });

  it("rejects __proto__, constructor and prototype keys (including JSON.parse own __proto__)", () => {
    const parsed = JSON.parse('{"__proto__":{"polluted":true}}') as unknown;
    expect(findDangerousPayloadIssue(parsed)).toBe("forbidden-key");
    expect(findDangerousPayloadIssue({ constructor: { x: 1 } })).toBe("forbidden-key");
    expect(findDangerousPayloadIssue({ nested: { prototype: {} } })).toBe("forbidden-key");
  });

  it("rejects excessively deep nesting", () => {
    let cur: Record<string, unknown> = { ok: true };
    for (let i = 0; i < 40; i++) {
      cur = { next: cur };
    }
    expect(findDangerousPayloadIssue(cur, 32)).toBe("too-deep");
  });

  it("setInPath ignores forbidden prototype-pollution segments", () => {
    const target: Record<string, unknown> = {};
    setInPath(target, "__proto__.polluted", true);
    setInPath(target, "a.constructor.prototype.bad", 1);
    expect(({} as Record<string, unknown>).polluted).toBeUndefined();
    expect(target.a).toBeUndefined();
  });

  describe("HTTP integration", () => {
    let server: RollforgeServer;
    let port: number;
    let dataDir: string;

    beforeEach(async () => {
      dataDir = mkdtempSync(join(tmpdir(), "rollforge-inputguard-"));
      server = createRollforgeServer({ dataDir, auth: { cookieSecure: false } });
      port = await listen(server, 0);
    });

    afterEach(async () => {
      await server.close();
      rmSync(dataDir, { recursive: true, force: true });
    });

    it("rejects HTTP JSON containing __proto__ or NUL char with 400", async () => {
      const r1 = await rawJsonRequest(
        port,
        "POST",
        "/api/auth/login",
        '{"username":"a","password":"b","__proto__":{"admin":true}}',
      );
      expect(r1.status).toBe(400);
      expect(JSON.parse(r1.body).error).toBe("forbidden-key");

      const r2 = await rawJsonRequest(
        port,
        "POST",
        "/api/auth/login",
        JSON.stringify({ username: "alice\0", password: "password123" }),
      );
      expect(r2.status).toBe(400);
      expect(JSON.parse(r2.body).error).toBe("nul-char");
    });

    it("enforces optional setupToken for first GM registration", async () => {
      await server.close();
      server = createRollforgeServer({
        dataDir,
        auth: { cookieSecure: false, setupToken: "secret-setup-123" },
      });
      port = await listen(server, 0);

      const bad = await rawJsonRequest(
        port,
        "POST",
        "/api/auth/register",
        JSON.stringify({ username: "alice", password: "password123" }),
      );
      expect(bad.status).toBe(403);
      expect(JSON.parse(bad.body).error).toBe("invalid-setup-token");

      const ok = await rawJsonRequest(
        port,
        "POST",
        "/api/auth/register",
        JSON.stringify({ username: "alice", password: "password123", setupToken: "secret-setup-123" }),
      );
      expect(ok.status).toBe(201);
      expect(JSON.parse(ok.body).role).toBe("GM");
    });
  });
});
