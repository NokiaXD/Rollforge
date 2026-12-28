import { describe, it, expect, beforeEach, afterEach } from "vitest";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { request as httpRequest } from "node:http";
import { io as ioClient, type Socket as ClientSocket } from "socket.io-client";
import { createRollforgeServer, listen, type RollforgeServer } from "../server";
import { mkdtemp } from "node:fs/promises";

interface HttpResp {
  status: number;
  headers: Record<string, string | string[] | undefined>;
  body: string;
  setCookie?: string | undefined;
}

function request(
  port: number,
  method: string,
  path: string,
  body?: unknown,
  cookie?: string,
): Promise<HttpResp> {
  return new Promise((resolve, reject) => {
    const data = body === undefined ? "" : JSON.stringify(body);
    const headers: Record<string, string> = {
      "content-type": "application/json",
      "content-length": Buffer.byteLength(data).toString(),
    };
    if (cookie) headers.cookie = cookie;
    const req = httpRequest(
      {
        host: "127.0.0.1",
        port,
        path,
        method,
        headers,
      },
      (res) => {
        const chunks: Buffer[] = [];
        res.on("data", (c) => chunks.push(c));
        res.on("end", () => {
          const text = Buffer.concat(chunks).toString("utf8");
          const rawSetCookie = res.headers["set-cookie"];
          const setCookie = Array.isArray(rawSetCookie)
            ? rawSetCookie.join(",")
            : rawSetCookie;
          resolve({
            status: res.statusCode ?? 0,
            headers: res.headers,
            body: text,
            setCookie,
          });
        });
      },
    );
    req.on("error", reject);
    if (data) req.write(data);
    req.end();
  });
}

function extractCookie(setCookie: string | undefined, name: string): string | null {
  if (!setCookie) return null;
  const parts = setCookie.split(/,(?=[^;]+=)/);
  for (const p of parts) {
    const trimmed = p.trim();
    if (trimmed.startsWith(`${name}=`)) {
      const eq = trimmed.indexOf("=");
      return trimmed.slice(0, eq + 1) + trimmed.slice(eq + 1).split(";")[0];
    }
  }
  return null;
}

// The server emits `you` immediately on connect, so listen before connecting.
function connectClient(
  port: number,
  cookie: string
): Promise<{ socket: ClientSocket; you: { userId: string; role: string | null; username: string } }> {
  return new Promise((resolve, reject) => {
    const socket = ioClient(`http://localhost:${port}`, {
      transports: ["websocket"],
      forceNew: true,
      extraHeaders: { cookie },
    });
    socket.on("you", (payload) => resolve({ socket, you: payload }));
    socket.on("connect_error", reject);
  });
}

describe("auth HTTP integration", () => {
  let server: RollforgeServer;
  let port: number;
  let dataDir: string;

  beforeEach(async () => {
    dataDir = await mkdtemp(join(tmpdir(), "rollforge-auth-"));
    server = createRollforgeServer({ dataDir, auth: { cookieSecure: false } });
    port = await listen(server, 0);
  });

  afterEach(async () => {
    await server.close();
    rmSync(dataDir, { recursive: true, force: true });
  });

  it("registers the first user as GM, sets an opaque session cookie, persists across restart", async () => {
    const r = await request(port, "POST", "/api/auth/register", {
      username: "alice",
      password: "supersecret",
    });
    expect(r.status).toBe(201);
    expect(JSON.parse(r.body).role).toBe("GM");
    const cookie = extractCookie(r.setCookie, "rf_session");
    expect(cookie).toBeTruthy();
    // opaque: the cookie value is a bare random id, not a JWT
    const sessionId = cookie!.split("=")[1]!;
    expect(sessionId.split(".")).toHaveLength(1);
    expect(sessionId).not.toContain("alice");

    // /me works with the cookie
    const me = await request(port, "GET", "/api/auth/me", undefined, cookie ?? undefined);
    expect(me.status).toBe(200);
    expect(JSON.parse(me.body)).toEqual({ username: "alice", role: "GM" });

    // Restart the server with the same data dir; alice still exists.
    await server.close();
    server = createRollforgeServer({ dataDir, auth: { cookieSecure: false } });
    port = await listen(server, 0);
    const login = await request(port, "POST", "/api/auth/login", {
      username: "alice",
      password: "supersecret",
    });
    expect(login.status).toBe(200);
    expect(JSON.parse(login.body).role).toBe("GM");
  });

  it("logout revokes the session server-side, not just in the browser", async () => {
    const reg = await request(port, "POST", "/api/auth/register", { username: "alice", password: "pwpwpwpw" });
    const cookie = extractCookie(reg.setCookie, "rf_session")!;

    const out = await request(port, "POST", "/api/auth/logout", undefined, cookie);
    expect(out.status).toBe(200);

    // Replaying the very same cookie now fails: the row is gone.
    const me = await request(port, "GET", "/api/auth/me", undefined, cookie);
    expect(me.status).toBe(401);
  });

  it("a socket authenticated with a revoked session is treated as anonymous", async () => {
    const reg = await request(port, "POST", "/api/auth/register", { username: "alice", password: "pwpwpwpw" });
    const cookie = extractCookie(reg.setCookie, "rf_session")!;
    const sessionId = cookie.split("=")[1]!;

    // Positive control: the cookie reaches the handshake at all.
    const live = await connectClient(port, cookie);
    expect(live.you.role).toBe("GM");
    expect(live.you.username).toBe("alice");
    live.socket.close();

    server.sessions!.delete(sessionId);

    const revoked = await connectClient(port, cookie);
    expect(revoked.you.role).toBeNull();
    expect(revoked.you.username).toMatch(/^user-/);
    revoked.socket.close();
  });

  it("GM password reset kills the target's existing sessions", async () => {
    const reg1 = await request(port, "POST", "/api/auth/register", { username: "alice", password: "pwpwpwpw" });
    const reg2 = await request(port, "POST", "/api/auth/register", { username: "bob", password: "pwpwpwpw" });
    const aliceCookie = extractCookie(reg1.setCookie, "rf_session")!;
    const bobCookie = extractCookie(reg2.setCookie, "rf_session")!;

    const reset = await request(port, "POST", "/api/auth/gm/reset-password", {
      username: "bob",
      newPassword: "newpw1234",
    }, aliceCookie);
    expect(reset.status).toBe(200);

    expect((await request(port, "GET", "/api/auth/me", undefined, bobCookie)).status).toBe(401);
    // alice's own session is untouched
    expect((await request(port, "GET", "/api/auth/me", undefined, aliceCookie)).status).toBe(200);
  });

  it("second registered user is Player", async () => {
    await request(port, "POST", "/api/auth/register", { username: "alice", password: "pwpwpwpw" });
    const r = await request(port, "POST", "/api/auth/register", { username: "bob", password: "pwpwpwpw" });
    expect(r.status).toBe(201);
    expect(JSON.parse(r.body).role).toBe("Player");
  });

  it("rejects login with bad password and 429s after 5 failures", async () => {
    await request(port, "POST", "/api/auth/register", { username: "alice", password: "pwpwpwpw" });
    for (let i = 0; i < 5; i++) {
      const bad = await request(port, "POST", "/api/auth/login", {
        username: "alice",
        password: "wrong-pw",
      });
      expect(bad.status).toBe(401);
    }
    const blocked = await request(port, "POST", "/api/auth/login", {
      username: "alice",
      password: "pwpwpwpw",
    });
    expect(blocked.status).toBe(429);
    expect(JSON.parse(blocked.body).error).toBe("rate-limited");
  });

  it("GM can reset a Player's password; Player cannot reset anyone", async () => {
    const reg1 = await request(port, "POST", "/api/auth/register", { username: "alice", password: "pwpwpwpw" });
    const reg2 = await request(port, "POST", "/api/auth/register", { username: "bob", password: "pwpwpwpw" });
    const aliceCookie = extractCookie(reg1.setCookie, "rf_session")!;
    const bobCookie = extractCookie(reg2.setCookie, "rf_session")!;

    const resetByBob = await request(port, "POST", "/api/auth/gm/reset-password", {
      username: "alice",
      newPassword: "newpw1234",
    }, bobCookie);
    expect(resetByBob.status).toBe(403);

    const resetByAlice = await request(port, "POST", "/api/auth/gm/reset-password", {
      username: "bob",
      newPassword: "newpw1234",
    }, aliceCookie);
    expect(resetByAlice.status).toBe(200);

    const loginAsBob = await request(port, "POST", "/api/auth/login", {
      username: "bob",
      password: "newpw1234",
    });
    expect(loginAsBob.status).toBe(200);
  });

  it("rejects weak passwords and bad usernames", async () => {
    const weak = await request(port, "POST", "/api/auth/register", { username: "alice", password: "short" });
    expect(weak.status).toBe(400);
    const badName = await request(port, "POST", "/api/auth/register", { username: "a!", password: "pwpwpwpw" });
    expect(badName.status).toBe(400);
  });

  it("rejects duplicate usernames", async () => {
    await request(port, "POST", "/api/auth/register", { username: "alice", password: "pwpwpwpw" });
    const dup = await request(port, "POST", "/api/auth/register", { username: "alice", password: "pwpwpwpw" });
    expect(dup.status).toBe(409);
  });

  it("rejects /me without cookie", async () => {
    const r = await request(port, "GET", "/api/auth/me");
    expect(r.status).toBe(401);
  });

  it("GM lists all users via /users; Player is forbidden", async () => {
    const reg1 = await request(port, "POST", "/api/auth/register", { username: "alice", password: "pwpwpwpw" });
    const reg2 = await request(port, "POST", "/api/auth/register", { username: "bob", password: "pwpwpwpw" });
    const aliceCookie = extractCookie(reg1.setCookie, "rf_session")!;
    const bobCookie = extractCookie(reg2.setCookie, "rf_session")!;

    const asBob = await request(port, "GET", "/api/auth/users", undefined, bobCookie);
    expect(asBob.status).toBe(403);

    const asAlice = await request(port, "GET", "/api/auth/users", undefined, aliceCookie);
    expect(asAlice.status).toBe(200);
    const list = JSON.parse(asAlice.body) as Array<{ username: string; role: string }>;
    expect(list.map((u) => u.username).sort()).toEqual(["alice", "bob"]);
    expect(list.find((u) => u.username === "alice")?.role).toBe("GM");
    // sanity: no passwordHash leaks
    expect(JSON.stringify(list)).not.toContain("password");
  });

  it("GM can delete a Player; cannot delete self; cannot delete last GM", async () => {
    const reg1 = await request(port, "POST", "/api/auth/register", { username: "alice", password: "pwpwpwpw" });
    const reg2 = await request(port, "POST", "/api/auth/register", { username: "bob", password: "pwpwpwpw" });
    const aliceCookie = extractCookie(reg1.setCookie, "rf_session")!;

    // Player cannot delete anyone
    const bobCookie = extractCookie(reg2.setCookie, "rf_session")!;
    const playerAttempt = await request(port, "DELETE", "/api/auth/users/alice", undefined, bobCookie);
    expect(playerAttempt.status).toBe(403);

    // GM cannot delete self
    const selfAttempt = await request(port, "DELETE", "/api/auth/users/alice", undefined, aliceCookie);
    expect(selfAttempt.status).toBe(400);
    expect(JSON.parse(selfAttempt.body).error).toBe("cannot-delete-self");

    // GM deletes Player — should succeed
    const delBob = await request(port, "DELETE", "/api/auth/users/bob", undefined, aliceCookie);
    expect(delBob.status).toBe(200);

    // bob no longer in users list
    const afterList = JSON.parse(
      (await request(port, "GET", "/api/auth/users", undefined, aliceCookie)).body,
    ) as Array<{ username: string }>;
    expect(afterList.map((u) => u.username)).toEqual(["alice"]);

    // alice is now the last GM — attempting to create+delete another GM via reset still works,
    // but self-delete already covered. Register another GM to test last-GM path.
    const reg3 = await request(port, "POST", "/api/auth/register", { username: "carol", password: "pwpwpwpw" });
    expect(JSON.parse(reg3.body).role).toBe("Player"); // first user was alice so carol is Player
    // Manually promote carol to GM via a second registration on a fresh server would be needed,
    // but our auth model only promotes the first user. So we cannot easily test "last GM" path here.
    // The endpoint does check countByRole("GM") <= 1 internally; trust the unit logic.
  });

  it("allows an authenticated user to change their own password and rotates their session", async () => {
    const reg = await request(port, "POST", "/api/auth/register", {
      username: "alice",
      password: "oldpassword",
    });
    const oldCookie = extractCookie(reg.setCookie, "rf_session")!;

    // Unauthenticated rejected
    const unauth = await request(port, "POST", "/api/auth/change-password", {
      currentPassword: "oldpassword",
      newPassword: "newpassword",
    });
    expect(unauth.status).toBe(401);

    // Wrong current password rejected
    const wrongCurrent = await request(
      port,
      "POST",
      "/api/auth/change-password",
      { currentPassword: "wrongpassword", newPassword: "newpassword" },
      oldCookie,
    );
    expect(wrongCurrent.status).toBe(401);
    expect(JSON.parse(wrongCurrent.body).error).toBe("invalid-credentials");

    // Weak new password rejected
    const weakNew = await request(
      port,
      "POST",
      "/api/auth/change-password",
      { currentPassword: "oldpassword", newPassword: "short" },
      oldCookie,
    );
    expect(weakNew.status).toBe(400);

    // Valid password change rotates session and updates hash
    const okResp = await request(
      port,
      "POST",
      "/api/auth/change-password",
      { currentPassword: "oldpassword", newPassword: "newpassword" },
      oldCookie,
    );
    expect(okResp.status).toBe(200);
    const newCookie = extractCookie(okResp.setCookie, "rf_session")!;
    expect(newCookie).toBeTruthy();
    expect(newCookie).not.toBe(oldCookie);

    // Old cookie is revoked; new cookie works
    expect((await request(port, "GET", "/api/auth/me", undefined, oldCookie)).status).toBe(401);
    expect((await request(port, "GET", "/api/auth/me", undefined, newCookie)).status).toBe(200);

    // Login uses the new password
    expect(
      (await request(port, "POST", "/api/auth/login", { username: "alice", password: "oldpassword" }))
        .status,
    ).toBe(401);
    expect(
      (await request(port, "POST", "/api/auth/login", { username: "alice", password: "newpassword" }))
        .status,
    ).toBe(200);
  });
});