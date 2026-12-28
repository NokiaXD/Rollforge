import { describe, it, expect, beforeEach, afterEach } from "vitest";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { DocumentStore } from "../db/documentStore";
import { openWorldDb } from "../db/connection";
import { SceneState } from "./sceneState";
import type { Database as DB } from "better-sqlite3";

let dir: string;
let dbPath: string;
let openDbs: DB[] = [];

beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), "rollforge-state-"));
  dbPath = join(dir, "world.db");
  openDbs = [];
});

afterEach(() => {
  for (const db of openDbs) db.close();
  rmSync(dir, { recursive: true, force: true });
});

function openDb(): DB {
  const db = openWorldDb(dbPath);
  openDbs.push(db);
  return db;
}

// Paso 7 verification: create tokens, "restart" the server (close + reopen the store),
// confirm state is identical.
describe("SceneState persistence", () => {
  it("tokens survive a server restart via DocumentStore", () => {
    const db1 = openDb();
    const store1 = new DocumentStore(db1);
    const state1 = new SceneState({ store: store1 });
    state1.createToken("tok-1", "scene-1", 3, 4);
    state1.createToken("tok-2", "scene-1", 7, 8);
    db1.close();
    openDbs.length = 0;

    const db2 = openDb();
    const store2 = new DocumentStore(db2);
    const state2 = new SceneState({ store: store2 });
    const tokens = state2.getSceneTokens("scene-1");

    expect(tokens).toHaveLength(2);
    const t1 = state2.getToken("tok-1");
    expect(t1?.x).toBe(3);
    expect(t1?.y).toBe(4);
    expect(t1?._rev).toBe(0);
  });

  it("activeSceneId survives a server restart via DocumentStore", () => {
    const db1 = openDb();
    const store1 = new DocumentStore(db1);
    const state1 = new SceneState({ store: store1 });
    state1.createScene("dungeon", "Dungeon", {
      width: 4000,
      height: 4000,
      background: null,
      grid: { size: 50, color: 0x2c313a, type: "square" },
    });
    state1.setActiveSceneId("dungeon");
    expect(state1.getActiveSceneId()).toBe("dungeon");
    db1.close();
    openDbs.length = 0;

    const db2 = openDb();
    const store2 = new DocumentStore(db2);
    const state2 = new SceneState({ store: store2 });
    expect(state2.getActiveSceneId()).toBe("dungeon");
  });

  it("deleting the active scene resets activeSceneId to default and persists it", () => {
    const db1 = openDb();
    const store1 = new DocumentStore(db1);
    const state1 = new SceneState({ store: store1 });
    state1.createScene("dungeon", "Dungeon", {
      width: 4000,
      height: 4000,
      background: null,
      grid: { size: 50, color: 0x2c313a, type: "square" },
    });
    state1.setActiveSceneId("dungeon");
    state1.deleteScene("dungeon");
    expect(state1.getActiveSceneId()).toBe("default");
    db1.close();
    openDbs.length = 0;

    const db2 = openDb();
    const store2 = new DocumentStore(db2);
    const state2 = new SceneState({ store: store2 });
    expect(state2.getActiveSceneId()).toBe("default");
  });

it("moveToken persists new position and bumps _rev", () => {
    const db = openDb();
    const store = new DocumentStore(db);
    const state = new SceneState({ store });
    state.createToken("tok-m", "scene-1", 0, 0);

    const moved = state.moveToken("tok-m", "user-1", 10, 20, 0);
    expect(moved?._rev).toBe(1);

    const doc = store.getById<{ sceneId: string; x: number; y: number; w: number; h: number }>("tok-m");
    expect(doc?.system.x).toBe(10);
    expect(doc?.system.y).toBe(20);
    expect(doc?._rev).toBe(1);
  });

  // Not "did the field I touched get saved" — that passes either way. This asserts
  // that a field toDoc does NOT know about is not silently erased by an unrelated
  // mutation. toDoc rebuilds the whole doc, so this is the actual bug shape.
  it("an unrelated MoveToken does not erase a token img", () => {
    const db = openDb();
    const store = new DocumentStore(db);
    const seeded = new SceneState({ store });
    seeded.createToken("tok-img", "scene-1", 0, 0);
    const doc = store.getById("tok-img")!;
    doc.img = "/uploads/abc123.png";
    store.update(doc, doc._rev);

    const state = new SceneState({ store });
    expect(state.getToken("tok-img")?.img).toBe("/uploads/abc123.png");

    const rev = state.getToken("tok-img")!._rev;
    expect(state.moveToken("tok-img", "user-1", 5, 5, rev)).not.toBeNull();

    expect(state.getToken("tok-img")?.img).toBe("/uploads/abc123.png");
    expect(store.getById("tok-img")?.img).toBe("/uploads/abc123.png");
  });

  it("rejects moveToken on stale _rev or when locked by another user", () => {
    const db = openDb();
    const store = new DocumentStore(db);
    const state = new SceneState({ store });
    state.createToken("tok-stale", "scene-1", 0, 0);

    // Initial move succeeds: _rev becomes 1
    const moved = state.moveToken("tok-stale", "alice", 1, 1, 0);
    expect(moved?._rev).toBe(1);

    // Stale _rev rejected: passes expectedRev 0 when current is 1
    const stale = state.moveToken("tok-stale", "alice", 2, 2, 0);
    expect(stale).toBeNull();
    expect(state.getToken("tok-stale")?._rev).toBe(1);

    // Locked by another user rejected
    state.acquireLock("tok-stale", "bob");
    const locked = state.moveToken("tok-stale", "alice", 3, 3, 1);
    expect(locked).toBeNull();
  });

  // Paso 9 verification: ownership must survive restart so authorize() stays consistent.
  it("preserves token ownership across server restart", () => {
    const db1 = openDb();
    const store1 = new DocumentStore(db1);
    const state1 = new SceneState({ store: store1 });
    state1.createToken("tok-pvt", "scene-1", 0, 0, 1, 1, { "alice": "OWNER" });
    state1.createToken("tok-open", "scene-1", 1, 1);
    db1.close();
    openDbs.length = 0;

    const db2 = openDb();
    const store2 = new DocumentStore(db2);
    const state2 = new SceneState({ store: store2 });
    expect(state2.getToken("tok-pvt")?.ownership).toEqual({ alice: "OWNER" });
    expect(state2.getToken("tok-open")?.ownership).toEqual({ default: "LIMITED" });
  });
});

// Paso 10 Phase 2: Scene CRUD persistence + state shape.
describe("SceneState scenes", () => {
  it("auto-seeds a 'default' scene on construction", () => {
    const state = new SceneState();
    const scene = state.getScene("default");
    expect(scene).toBeDefined();
    expect(scene?.system.grid.size).toBe(50);
    expect(scene?.system.width).toBe(25000);
  });

  it("createScene / getScene / listScenes round-trip", () => {
    const state = new SceneState();
    state.createScene("tavern", "The Tavern", {
      width: 5000,
      height: 3000,
      background: "#222",
      grid: { size: 70, color: 0xff00ff, type: "hex" },
    });
    const tavern = state.getScene("tavern");
    expect(tavern?.name).toBe("The Tavern");
    expect(tavern?.system.grid.size).toBe(70);
    expect(tavern?.system.grid.type).toBe("hex");
    const all = state.listScenes().map((s) => s.id).sort();
    expect(all).toEqual(["default", "tavern"]);
  });

  it("createScene falls back to sceneId when name is empty", () => {
    const state = new SceneState();
    state.createScene("tavern", "", {
      width: 1,
      height: 1,
      background: null,
      grid: { size: 50, color: 0, type: "square" },
    });
    expect(state.getScene("tavern")?.name).toBe("tavern");
  });

  it("createScene throws on duplicate id", () => {
    const state = new SceneState();
    expect(() =>
      state.createScene("default", "x", { width: 1, height: 1, background: null, grid: { size: 50, color: 0, type: "square" } }),
    ).toThrow();
  });

  it("updateScene mutates name and system and bumps _rev", () => {
    const state = new SceneState();
    const updated = state.updateScene("default", "Renamed", {
      width: 8000,
      height: 8000,
      background: null,
      grid: { size: 100, color: 0xff0000, type: "square" },
    });
    expect(updated?._rev).toBe(1);
    expect(updated?.name).toBe("Renamed");
    expect(state.getScene("default")?.system.grid.size).toBe(100);
  });

  it("updateScene returns null for unknown id", () => {
    const state = new SceneState();
    expect(state.updateScene("ghost", "x", { width: 1, height: 1, background: null, grid: { size: 50, color: 0, type: "square" } })).toBeNull();
  });

  it("deleteScene removes a scene", () => {
    const state = new SceneState();
    state.createScene("tavern", "x", { width: 1, height: 1, background: null, grid: { size: 50, color: 0, type: "square" } });
    expect(state.deleteScene("tavern")).toBe(true);
    expect(state.getScene("tavern")).toBeUndefined();
  });

  it("moveScene reorders inside a folder without colliding orders", () => {
    const state = new SceneState();
    state.createFolder("f1", "Campaña");
    const mk = (id: string) =>
      state.createScene(id, id, { width: 1, height: 1, background: null, grid: { size: 50, color: 0, type: "square" } }, null, "f1");
    for (const id of ["a", "b", "c", "d"]) mk(id);
    // append one by one so every scene has a distinct order to begin with
    for (const id of ["a", "b", "c", "d"]) state.moveScene(id, "f1", 99);

    const ordered = () =>
      state
        .listScenes()
        .filter((s) => s.system.folder === "f1")
        .sort((x, y) => (x.system.order ?? 0) - (y.system.order ?? 0))
        .map((s) => s.id);

    // mover "a" al final no debe empatar orden con nadie
    state.moveScene("a", "f1", 3);
    expect(ordered()).toEqual(["b", "c", "d", "a"]);
    const orders = state.listScenes().filter((s) => s.system.folder === "f1").map((s) => s.system.order ?? 0);
    expect(new Set(orders).size).toBe(orders.length);

    // insertar en el medio: el índice es relativo a la lista sin la escena movida
    state.moveScene("d", "f1", 1);
    expect(ordered()).toEqual(["b", "d", "c", "a"]);
  });

  it("moveScene rejects unknown folder and negative index", () => {
    const state = new SceneState();
    state.createFolder("f1", "x");
    expect(state.moveScene("default", "nope", 0)).toBeNull();
    expect(state.moveScene("default", "f1", -1)).toBeNull();
  });

  it("scenes persist across server restart", () => {
    const db1 = openDb();
    const store1 = new DocumentStore(db1);
    const state1 = new SceneState({ store: store1 });
    state1.createScene("tavern", "The Tavern", {
      width: 5000,
      height: 3000,
      background: "#222",
      grid: { size: 70, color: 0xff00ff, type: "hex" },
    });
    state1.updateScene("tavern", "The Renamed Tavern", {
      width: 6000,
      height: 3000,
      background: "#333",
      grid: { size: 80, color: 0xff00ff, type: "hex" },
    });
    db1.close();
    openDbs.length = 0;

    const db2 = openDb();
    const store2 = new DocumentStore(db2);
    const state2 = new SceneState({ store: store2 });
    const tavern = state2.getScene("tavern");
    expect(tavern?.system.grid.size).toBe(80);
    expect(tavern?.system.width).toBe(6000);
    expect(tavern?.name).toBe("The Renamed Tavern");
    expect(tavern?._rev).toBe(1);
  });

  it("MoveToken preserves actorId, name, and bars without erasing them", () => {
    const db = openDb();
    const store = new DocumentStore(db);
    const state = new SceneState({ store });
    state.createToken("tok-link", "scene-1", 10, 20);

    state.updateToken("tok-link", {
      actorId: "actor-hero",
      name: "Cyber Hero",
      bars: [
        { attribute: "combat.hp", maxAttribute: "combat.maxHp" },
        { attribute: "stats.humanity" },
      ],
    });

    const beforeMove = state.getToken("tok-link");
    expect(beforeMove?.actorId).toBe("actor-hero");
    expect(beforeMove?.name).toBe("Cyber Hero");
    expect(beforeMove?.bars).toEqual([
      { attribute: "combat.hp", maxAttribute: "combat.maxHp" },
      { attribute: "stats.humanity" },
    ]);

    // Execute unrelated move mutation
    const moved = state.moveToken("tok-link", "user-1", 50, 60, beforeMove!._rev);
    expect(moved).not.toBeNull();
    expect(moved?.x).toBe(50);
    expect(moved?.y).toBe(60);

    // Verify fields were not erased by MoveToken
    expect(moved?.actorId).toBe("actor-hero");
    expect(moved?.name).toBe("Cyber Hero");
    expect(moved?.bars).toEqual([
      { attribute: "combat.hp", maxAttribute: "combat.maxHp" },
      { attribute: "stats.humanity" },
    ]);

    // Restart check
    db.close();
    openDbs.length = 0;
    const db2 = openDb();
    const store2 = new DocumentStore(db2);
    const state2 = new SceneState({ store: store2 });
    const rehydrated = state2.getToken("tok-link");
    expect(rehydrated?.actorId).toBe("actor-hero");
    expect(rehydrated?.name).toBe("Cyber Hero");
    expect(rehydrated?.bars).toEqual([
      { attribute: "combat.hp", maxAttribute: "combat.maxHp" },
      { attribute: "stats.humanity" },
    ]);
  });

  it("legacy bar1 in database is hydrated as bars[0]", () => {
    const db = openDb();
    const store = new DocumentStore(db);
    store.save({
      id: "tok-legacy",
      type: "Token",
      name: "Legacy Token",
      system: {
        sceneId: "scene-legacy",
        x: 10,
        y: 20,
        w: 1,
        h: 1,
        bar1: { attribute: "system.hp" },
      },
      flags: {},
      ownership: { default: "LIMITED" },
      schemaVersion: 0,
      migrationStatus: "ok",
      _rev: 0,
    });

    const state = new SceneState({ store });
    const tok = state.getToken("tok-legacy");
    expect(tok?.bars).toEqual([{ attribute: "system.hp" }]);
  });

  it("unlinkActorTokens unlinks tokens and clears bars across all scenes", () => {
    const db = openDb();
    const store = new DocumentStore(db);
    const state = new SceneState({ store });

    state.createToken("tok-s1", "scene-active", 0, 0);
    state.createToken("tok-s2", "scene-inactive", 10, 10);
    state.updateToken("tok-s1", { actorId: "actor-del", bars: [{ attribute: "hp" }] });
    state.updateToken("tok-s2", { actorId: "actor-del", bars: [{ attribute: "hp" }] });

    const unlinked = state.unlinkActorTokens("actor-del");
    expect(unlinked).toHaveLength(2);

    expect(state.getToken("tok-s1")?.actorId).toBeUndefined();
    expect(state.getToken("tok-s1")?.bars).toBeUndefined();
    expect(state.getToken("tok-s2")?.actorId).toBeUndefined();
    expect(state.getToken("tok-s2")?.bars).toBeUndefined();
  });

  it("bars on unlinked token supports value/max local object", () => {
    const state = new SceneState();
    state.createToken("tok-npc", "scene-1", 0, 0);
    state.updateToken("tok-npc", { bars: [{ value: 25, max: 30 }] });
    expect(state.getToken("tok-npc")?.bars).toEqual([{ value: 25, max: 30 }]);
  });

  it("token config fields (rotation, elevation, disposition, aura, locked, flipX) survive moveToken and restart", () => {
    const db1 = openDb();
    const store1 = new DocumentStore(db1);
    const state1 = new SceneState({ store: store1 });
    state1.createToken("tok-cfg", "scene-1", 0, 0);

    const updated = state1.updateToken("tok-cfg", {
      rotation: 450,
      elevation: 15,
      disposition: "hostile",
      aura: { radius: 20, color: "#ff5500", alpha: 0.25 },
      locked: true,
      flipX: true,
    });
    expect(updated?.rotation).toBe(90);
    expect(updated?.elevation).toBe(15);
    expect(updated?.disposition).toBe("hostile");
    expect(updated?.aura).toEqual({ radius: 20, color: "#ff5500", alpha: 0.25 });
    expect(updated?.locked).toBe(true);
    expect(updated?.flipX).toBe(true);

    // An unrelated MoveToken must not erase any of the 6 fields
    const moved = state1.moveToken("tok-cfg", "user-1", 100, 200, updated!._rev);
    expect(moved).not.toBeNull();
    db1.close();
    openDbs.length = 0;

    const db2 = openDb();
    const store2 = new DocumentStore(db2);
    const state2 = new SceneState({ store: store2 });
    const hydrated = state2.getToken("tok-cfg");
    expect(hydrated?.x).toBe(100);
    expect(hydrated?.y).toBe(200);
    expect(hydrated?.rotation).toBe(90);
    expect(hydrated?.elevation).toBe(15);
    expect(hydrated?.disposition).toBe("hostile");
    expect(hydrated?.aura).toEqual({ radius: 20, color: "#ff5500", alpha: 0.25 });
    expect(hydrated?.locked).toBe(true);
    expect(hydrated?.flipX).toBe(true);

    // Clearing aura, locked, and flipX removes them
    state2.updateToken("tok-cfg", { aura: null, locked: false, flipX: false });
    const cleared = state2.getToken("tok-cfg");
    expect(cleared?.aura).toBeUndefined();
    expect(cleared?.locked).toBeUndefined();
    expect(cleared?.flipX).toBeUndefined();
  });
});