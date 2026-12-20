import express from "express";
import Database from "better-sqlite3";
import { describe, it, expect, afterEach } from "vitest";
import { ExtensionSettingsStore } from "./extensionSettingsStore";
import { createExtensionSettingsRouter, createWorldSettingsRouter } from "./extensionSettingsRouter";

describe("extensionSettingsStore & router", () => {
  const servers: Array<{ close: () => void }> = [];
  const dbs: Array<Database.Database> = [];

  afterEach(() => {
    for (const s of servers.splice(0)) s.close();
    for (const d of dbs.splice(0)) d.close();
  });

  function setup() {
    const db = new Database(":memory:");
    dbs.push(db);
    const store = new ExtensionSettingsStore(db);
    const app = express();
    app.use(express.json());
    app.use((req, _res, next) => {
      const user = req.headers["x-test-user"] as string | undefined;
      const role = (req.headers["x-test-role"] as "GM" | "Player" | undefined) ?? "Player";
      if (user !== "none") {
        req.user = { sub: user ?? "user-1", role };
      }
      next();
    });
    app.use("/api/extension-settings", createExtensionSettingsRouter({ store }));
    app.use("/api/world-settings", createWorldSettingsRouter({ store }));
    const server = app.listen(0);
    servers.push(server);
    const addr = server.address() as { port: number };
    return { baseUrl: `http://127.0.0.1:${addr.port}`, store };
  }

  it("requires auth and isolates settings per user and extension", async () => {
    const { baseUrl } = setup();

    const unauth = await fetch(`${baseUrl}/api/extension-settings/dice3d`, {
      headers: { "x-test-user": "none" },
    });
    expect(unauth.status).toBe(401);

    const put1 = await fetch(`${baseUrl}/api/extension-settings/dice3d/config`, {
      method: "PUT",
      headers: { "Content-Type": "application/json", "x-test-user": "alice" },
      body: JSON.stringify({ value: { colorset: "fire", volume: 0.7 } }),
    });
    expect(put1.status).toBe(200);

    const put2 = await fetch(`${baseUrl}/api/extension-settings/dice3d/config`, {
      method: "PUT",
      headers: { "Content-Type": "application/json", "x-test-user": "bob" },
      body: JSON.stringify({ value: { colorset: "ice", volume: 0.2 } }),
    });
    expect(put2.status).toBe(200);

    const getAlice = await fetch(`${baseUrl}/api/extension-settings/dice3d`, {
      headers: { "x-test-user": "alice" },
    });
    expect(getAlice.status).toBe(200);
    expect(await getAlice.json()).toEqual({
      settings: { config: { colorset: "fire", volume: 0.7 } },
    });

    const getBob = await fetch(`${baseUrl}/api/extension-settings/dice3d`, {
      headers: { "x-test-user": "bob" },
    });
    expect(getBob.status).toBe(200);
    expect(await getBob.json()).toEqual({
      settings: { config: { colorset: "ice", volume: 0.2 } },
    });
  });

  it("rejects invalid extensionId or key", async () => {
    const { baseUrl } = setup();
    const bad = await fetch(`${baseUrl}/api/extension-settings/dice3d/bad%20key!`, {
      method: "PUT",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ value: 123 }),
    });
    expect(bad.status).toBe(400);
  });

  it("world-settings allows authenticated reads and restricts writes to GM", async () => {
    const { baseUrl } = setup();

    const playerPut = await fetch(`${baseUrl}/api/world-settings/cpr/homebrew`, {
      method: "PUT",
      headers: { "Content-Type": "application/json", "x-test-user": "alice", "x-test-role": "Player" },
      body: JSON.stringify({ value: { critRule: "raw" } }),
    });
    expect(playerPut.status).toBe(403);

    const gmPut = await fetch(`${baseUrl}/api/world-settings/cpr/homebrew`, {
      method: "PUT",
      headers: { "Content-Type": "application/json", "x-test-user": "gm", "x-test-role": "GM" },
      body: JSON.stringify({ value: { critRule: "raw" } }),
    });
    expect(gmPut.status).toBe(200);

    const playerGet = await fetch(`${baseUrl}/api/world-settings/cpr`, {
      headers: { "x-test-user": "alice", "x-test-role": "Player" },
    });
    expect(playerGet.status).toBe(200);
    expect(await playerGet.json()).toEqual({ settings: { homebrew: { critRule: "raw" } } });
  });
});
