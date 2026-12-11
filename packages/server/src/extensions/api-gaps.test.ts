import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { Database as DB } from "better-sqlite3";
import { DocumentStore } from "../db/documentStore";
import { openWorldDb } from "../db/connection";
import { SceneState } from "../sync/sceneState";
import { HooksEngine, type ServerExtensionAPI } from "@rollforge/extension-api";
import { ChatCommandRegistry } from "./registry";
import { ExtensionManager } from "./manager";
import { createNodeRecursionTracker } from "./recursionTracker";
import { createDiceAPI } from "./api/dice";
import { invocationStorage } from "../sync/invocationContext";
import {
  saveDocumentWithHooks,
  updateDocumentWithHooks,
  deleteDocumentWithCascade,
} from "../db/documentOperations";
import type { Document, ExtensionManifest, TokenRecord } from "@rollforge/protocol";
import type { Server as SocketIOServer, Socket } from "socket.io";
import { handleIntent } from "../sync/socket";

function createMockSocket() {
  const rejections: any[] = [];
  const emitted: any[] = [];
  const socket = {
    emit: (event: string, payload: any) => {
      if (event === "intentRejected") rejections.push(payload);
      else emitted.push({ event, payload });
    },
  } as unknown as Socket;
  return { socket, rejections, emitted };
}

function createMockIO() {
  const roomEvents: { room?: string; event: string; payload: any }[] = [];
  const io = {
    to: (room: string) => ({
      emit: (event: string, payload: any) => {
        roomEvents.push({ room, event, payload });
      },
    }),
    emit: (event: string, payload: any) => {
      roomEvents.push({ event, payload });
    },
  } as unknown as SocketIOServer;
  return { io, roomEvents };
}

async function activateTestExtension(
  manager: ExtensionManager,
  id = "cpr-test",
  contributes?: ExtensionManifest["contributes"]
): Promise<ServerExtensionAPI> {
  let captured: ServerExtensionAPI | undefined;
  const reg = manager.registerExtension({
    manifest: {
      id,
      name: id,
      version: "0.1.0",
      engines: { core: ">=0.1.0" },
      activationEvents: ["onReady"],
      ...(contributes ? { contributes } : {}),
    },
    activate: (api) => {
      captured = api;
    },
  });
  expect(reg.ok).toBe(true);
  await manager.ensureActivated(id);
  expect(captured).toBeDefined();
  return captured!;
}

describe("Rollforge System API Gaps Implementation", () => {
  let dir: string;
  let dbPath: string;
  let db: DB;
  let store: DocumentStore;
  let sceneState: SceneState;
  let hooks: HooksEngine;
  let commandRegistry: ChatCommandRegistry;
  let manager: ExtensionManager;

  beforeEach(() => {
    dir = mkdtempSync(join(tmpdir(), "rollforge-api-gaps-"));
    dbPath = join(dir, "world.db");
    db = openWorldDb(dbPath);
    store = new DocumentStore(db);
    sceneState = new SceneState({ store });
    hooks = new HooksEngine({ recursionTracker: createNodeRecursionTracker() });
    commandRegistry = new ChatCommandRegistry();
    manager = new ExtensionManager({
      hooks,
      commandRegistry,
      getDocumentStore: () => store,
      getSceneState: () => sceneState,
      getDocumentDb: () => db,
    });
  });

  afterEach(() => {
    db.close();
    rmSync(dir, { recursive: true, force: true });
  });

  it("1. dice.roll with actorId requires OWNER permission and rejects other users", async () => {
    const actorDoc: Document<Record<string, unknown>> = {
      id: "char-1",
      type: "Actor",
      name: "Solomon Reed",
      system: {},
      flags: {},
      ownership: { "player-1": "OWNER", "player-2": "LIMITED", default: "NONE" },
      schemaVersion: 0,
      migrationStatus: "ok",
      _rev: 0,
    };
    store.save(actorDoc);

    const diceAPI = createDiceAPI(hooks, "", () => store);

    // player-1 (OWNER) can roll
    await invocationStorage.run({ userId: "player-1", username: "Reed", role: "Player", isGM: false }, async () => {
      const res = await diceAPI.roll("1d10+5", { actorId: "char-1" });
      expect(res.total).toBeGreaterThanOrEqual(6);
    });

    // player-2 (LIMITED/OBSERVER) is rejected with 'forbidden'
    await invocationStorage.run({ userId: "player-2", username: "Observer", role: "Player", isGM: false }, async () => {
      await expect(diceAPI.roll("1d10+5", { actorId: "char-1" })).rejects.toThrow("forbidden");
    });

    // GM can always roll
    await invocationStorage.run({ userId: "gm-1", username: "GM", role: "GM", isGM: true }, async () => {
      const res = await diceAPI.roll("1d10+5", { actorId: "char-1" });
      expect(res.total).toBeGreaterThanOrEqual(6);
    });
  });

  it("2. dice.roll with actorId fires preDiceRoll and postDiceRoll hooks", async () => {
    const actorDoc: Document<Record<string, unknown>> = {
      id: "char-1",
      type: "Actor",
      name: "Johnny",
      system: {},
      flags: {},
      ownership: { "player-1": "OWNER" },
      schemaVersion: 0,
      migrationStatus: "ok",
      _rev: 0,
    };
    store.save(actorDoc);

    const preSpy = vi.fn();
    const postSpy = vi.fn();
    hooks.filter("preDiceRoll", (payload) => {
      preSpy(payload);
      return payload;
    });
    hooks.on("postDiceRoll", postSpy);

    const diceAPI = createDiceAPI(hooks, "player-1", () => store);

    await invocationStorage.run({ userId: "player-1", username: "Johnny", role: "Player", isGM: false }, async () => {
      await diceAPI.roll("2d6+3", { actorId: "char-1", label: "Pistol Attack" });
    });

    expect(preSpy).toHaveBeenCalledTimes(1);
    expect(postSpy).toHaveBeenCalledTimes(1);
    expect(postSpy.mock.calls[0]![0].actor).toEqual({
      type: "character",
      characterId: "char-1",
      name: "Pistol Attack",
    });
  });

  it("3. deleteDocumentWithCascade unlinks tokens across active and inactive scenes and emits documentDeleted", async () => {
    const actorDoc: Document<Record<string, unknown>> = {
      id: "actor-to-del",
      type: "Actor",
      name: "Target Actor",
      system: {},
      flags: {},
      ownership: { default: "OWNER" },
      schemaVersion: 0,
      migrationStatus: "ok",
      _rev: 0,
    };
    store.save(actorDoc);

    sceneState.createToken("tok-scene1", "scene-1", 10, 10);
    sceneState.createToken("tok-scene2", "scene-2", 20, 20);
    sceneState.updateToken("tok-scene1", { actorId: "actor-to-del", bars: [{ attribute: "combat.hp" }] });
    sceneState.updateToken("tok-scene2", { actorId: "actor-to-del", bars: [{ attribute: "combat.hp" }] });

    const deleteHookSpy = vi.fn();
    hooks.on("documentDeleted", deleteHookSpy);

    const deleted = await deleteDocumentWithCascade("actor-to-del", {
      store,
      sceneState,
      hooks,
      changedBy: { kind: "user", userId: "gm-admin" },
    });

    expect(deleted).toBe(true);
    expect(store.getById("actor-to-del")).toBeNull();

    // Verify both tokens in different scenes are unlinked and bars is cleared
    const t1 = sceneState.getToken("tok-scene1");
    const t2 = sceneState.getToken("tok-scene2");
    expect(t1?.actorId).toBeUndefined();
    expect(t1?.bars).toBeUndefined();
    expect(t2?.actorId).toBeUndefined();
    expect(t2?.bars).toBeUndefined();

    // Verify hook payload
    expect(deleteHookSpy).toHaveBeenCalledTimes(1);
    expect(deleteHookSpy.mock.calls[0]![0].doc.id).toBe("actor-to-del");
    expect(deleteHookSpy.mock.calls[0]![0].changedBy).toEqual({ kind: "user", userId: "gm-admin" });
  });

  it("4. documents.list and query report total and hasMore without silently truncating", async () => {
    // Populate 15 documents
    for (let i = 0; i < 15; i++) {
      store.save({
        id: `cpr-item-${i}`,
        type: "cpr-item",
        name: `Item ${i}`,
        system: { cost: i * 10 },
        flags: {},
        ownership: { default: "OWNER" },
      });
    }

    const scopedAPI = await activateTestExtension(manager, "cpr-test");

    // List with limit 10
    const listRes = await scopedAPI!.documents.list("cpr-item", { limit: 10 });
    expect(listRes.items).toHaveLength(10);
    expect(listRes.total).toBe(15);
    expect(listRes.hasMore).toBe(true);

    // List with offset 10
    const page2 = await scopedAPI!.documents.list("cpr-item", { limit: 10, offset: 10 });
    expect(page2.items).toHaveLength(5);
    expect(page2.total).toBe(15);
    expect(page2.hasMore).toBe(false);

    // Query with filter
    const queryRes = await scopedAPI!.documents.query("cpr-item", (doc) => (doc.system as any).cost >= 100, { limit: 3 });
    expect(queryRes.items).toHaveLength(3);
    expect(queryRes.total).toBe(5); // items 10, 11, 12, 13, 14
    expect(queryRes.hasMore).toBe(true);
  });

  it("5. AsyncLocalStorage cuts recursion at depth 3 and preserves original write", async () => {
    let callCount = 0;
    const scopedAPI = await activateTestExtension(manager, "cpr-test");

    hooks.on("documentUpdated", async (payload: any) => {
      callCount++;
      // Recursive update
      if (scopedAPI) {
        await scopedAPI.documents.update(payload.after.id, {
          "system.nestedCall": callCount,
        });
      }
    });

    store.save({
      id: "doc-rec",
      type: "test-rec",
      name: "Recursive Doc",
      system: { nestedCall: 0 },
      flags: {},
      ownership: { default: "OWNER" },
    });

    const existing = store.getById("doc-rec")!;
    const updated = await updateDocumentWithHooks(
      { ...existing, system: { nestedCall: 1 } },
      existing._rev,
      existing,
      {
        store,
        hooks,
        changedBy: { kind: "extension", extensionId: "cpr-test" },
      }
    );

    // The recursion was halted at depth 3 without crashing
    expect(callCount).toBe(3);
    expect(updated.id).toBe("doc-rec");
    expect(store.getById("doc-rec")).not.toBeNull();
  });

  it("6. DocumentStore migrations do not trigger documentUpdated hooks", async () => {
    const updateHookSpy = vi.fn();
    hooks.on("documentUpdated", updateHookSpy);

    // Direct save / update in repository (which migrations use)
    const doc = store.save({
      id: "mig-doc",
      type: "mig-type",
      name: "Migration Doc",
      system: { v: 1 },
      flags: {},
      ownership: { default: "OWNER" },
    });

    store.update({ ...doc, system: { v: 2 } }, doc._rev);

    // Hooks were never fired because DocumentStore does not touch the hook engine
    expect(updateHookSpy).not.toHaveBeenCalled();
  });

  it("7. tokens.listInScene returns server TokenRecords", async () => {
    sceneState.createToken("tok-1", "scene-alpha", 5, 10);
    sceneState.createToken("tok-2", "scene-alpha", 15, 20);
    sceneState.createToken("tok-3", "scene-beta", 25, 30);

    const scopedAPI = await activateTestExtension(manager, "cpr-test");

    const sceneTokens = await scopedAPI.tokens.listInScene("scene-alpha");
    expect(sceneTokens).toHaveLength(2);
    expect(sceneTokens.map((t: TokenRecord) => t.id)).toEqual(["tok-1", "tok-2"]);
  });

  it("8. UpdateTokenIntent rejects unauthorized fields, non-owners, and enforces bars schema (max 4)", async () => {
    sceneState.createToken("tok-perm", "scene-1", 0, 0, 1, 1, { "player-1": "OWNER", default: "NONE" });

    const { io, roomEvents } = createMockIO();
    const moveBuckets = new Map();

    // 1. Non-owner player cannot update token
    const s1 = createMockSocket();
    handleIntent(
      io,
      sceneState,
      s1.socket,
      "player-2",
      false,
      { type: "UpdateToken", sceneId: "scene-1", tokenId: "tok-perm", patch: { name: "Hacked" } },
      moveBuckets,
      0,
      false,
      store,
      manager
    );
    expect(s1.rejections).toHaveLength(1);
    expect(s1.rejections[0].reason).toBe("forbidden");

    // 2. Token owner cannot inject unauthorized fields like actorId, ownerId or legacy bar1
    const s2 = createMockSocket();
    handleIntent(
      io,
      sceneState,
      s2.socket,
      "player-1",
      false,
      { type: "UpdateToken", sceneId: "scene-1", tokenId: "tok-perm", patch: { actorId: "evil-actor" } as any },
      moveBuckets,
      0,
      false,
      store,
      manager
    );
    expect(s2.rejections).toHaveLength(1);
    expect(s2.rejections[0].reason).toBe("invalid");

    // 3. Reject if bars has more than 4 items
    const s3 = createMockSocket();
    handleIntent(
      io,
      sceneState,
      s3.socket,
      "player-1",
      false,
      {
        type: "UpdateToken",
        sceneId: "scene-1",
        tokenId: "tok-perm",
        patch: {
          bars: [
            { value: 1, max: 1 },
            { value: 2, max: 2 },
            { value: 3, max: 3 },
            { value: 4, max: 4 },
            { value: 5, max: 5 },
          ],
        },
      },
      moveBuckets,
      0,
      false,
      store,
      manager
    );
    expect(s3.rejections).toHaveLength(1);
    expect(s3.rejections[0].reason).toBe("invalid");

    // 4. Unlinked token: bar with { attribute } is rejected
    const s4 = createMockSocket();
    handleIntent(
      io,
      sceneState,
      s4.socket,
      "player-1",
      false,
      { type: "UpdateToken", sceneId: "scene-1", tokenId: "tok-perm", patch: { bars: [{ attribute: "combat.hp" } as any] } },
      moveBuckets,
      0,
      false,
      store,
      manager
    );
    expect(s4.rejections).toHaveLength(1);
    expect(s4.rejections[0].reason).toBe("invalid");

    // 5. Unlinked token: bars with { value, max } succeeds
    const s5 = createMockSocket();
    handleIntent(
      io,
      sceneState,
      s5.socket,
      "player-1",
      false,
      { type: "UpdateToken", sceneId: "scene-1", tokenId: "tok-perm", patch: { bars: [{ value: 15, max: 20 }], name: "Valid Name" } },
      moveBuckets,
      0,
      false,
      store,
      manager
    );
    expect(s5.rejections).toHaveLength(0);
    const updatedUnlinked = sceneState.getToken("tok-perm");
    expect(updatedUnlinked?.bars).toEqual([{ value: 15, max: 20 }]);
    expect(updatedUnlinked?.name).toBe("Valid Name");

    // 6. Linked token: bar with { value, max } is rejected
    sceneState.updateToken("tok-perm", { actorId: "char-linked" });
    const s6 = createMockSocket();
    handleIntent(
      io,
      sceneState,
      s6.socket,
      "player-1",
      false,
      { type: "UpdateToken", sceneId: "scene-1", tokenId: "tok-perm", patch: { bars: [{ value: 10, max: 20 } as any] } },
      moveBuckets,
      0,
      false,
      store,
      manager
    );
    expect(s6.rejections).toHaveLength(1);
    expect(s6.rejections[0].reason).toBe("invalid");

    // 7. Linked token: bars with { attribute, maxAttribute } succeeds and replaces complete array
    const s7 = createMockSocket();
    handleIntent(
      io,
      sceneState,
      s7.socket,
      "player-1",
      false,
      {
        type: "UpdateToken",
        sceneId: "scene-1",
        tokenId: "tok-perm",
        patch: {
          bars: [
            { attribute: "system.hp", maxAttribute: "system.maxHp" },
            { attribute: "system.humanity" },
          ],
        },
      },
      moveBuckets,
      0,
      false,
      store,
      manager
    );
    expect(s7.rejections).toHaveLength(0);
    const updatedLinked = sceneState.getToken("tok-perm");
    expect(updatedLinked?.bars).toEqual([
      { attribute: "system.hp", maxAttribute: "system.maxHp" },
      { attribute: "system.humanity" },
    ]);

    // 8. bars: null clears all bars
    const s8 = createMockSocket();
    handleIntent(
      io,
      sceneState,
      s8.socket,
      "player-1",
      false,
      { type: "UpdateToken", sceneId: "scene-1", tokenId: "tok-perm", patch: { bars: null as any } },
      moveBuckets,
      0,
      false,
      store,
      manager
    );
    expect(s8.rejections).toHaveLength(0);
    expect(sceneState.getToken("tok-perm")?.bars).toBeUndefined();
  });

  it("9. LinkTokenIntent enforces OWNER permission on actor and mover on token, validates actor type and unlinks cleanly", async () => {
    store.save({
      id: "actor-reed-link",
      type: "Actor",
      name: "Solomon Reed",
      system: {},
      flags: {},
      ownership: { "player-1": "OWNER", "player-2": "LIMITED", default: "NONE" },
      schemaVersion: 0,
      migrationStatus: "ok",
      _rev: 0,
    });
    store.save({
      id: "item-doc-1",
      type: "Item",
      name: "Cyberware",
      system: {},
      flags: {},
      ownership: { default: "OWNER" },
      schemaVersion: 0,
      migrationStatus: "ok",
      _rev: 0,
    });

    sceneState.createToken("tok-p1", "scene-1", 0, 0, 1, 1, { "player-1": "OWNER", default: "NONE" });
    sceneState.createToken("tok-p2", "scene-1", 0, 0, 1, 1, { "player-2": "OWNER", default: "NONE" });

    const { io, roomEvents } = createMockIO();
    const moveBuckets = new Map();

    // 1. player-2 cannot link token owned by player-1 (token ownership check)
    const s1 = createMockSocket();
    handleIntent(
      io,
      sceneState,
      s1.socket,
      "player-2",
      false,
      { type: "LinkToken", sceneId: "scene-1", tokenId: "tok-p1", actorId: "actor-reed-link" },
      moveBuckets,
      0,
      false,
      store,
      manager
    );
    expect(s1.rejections[0]?.reason).toBe("forbidden");

    // 2. player-2 cannot link their own token to an actor they do not own (actor OWNER check)
    const s2 = createMockSocket();
    handleIntent(
      io,
      sceneState,
      s2.socket,
      "player-2",
      false,
      { type: "LinkToken", sceneId: "scene-1", tokenId: "tok-p2", actorId: "actor-reed-link" },
      moveBuckets,
      0,
      false,
      store,
      manager
    );
    expect(s2.rejections[0]?.reason).toBe("forbidden");

    // 3. Linking to non-existent actor returns actor-not-found
    const s3 = createMockSocket();
    handleIntent(
      io,
      sceneState,
      s3.socket,
      "player-1",
      false,
      { type: "LinkToken", sceneId: "scene-1", tokenId: "tok-p1", actorId: "missing-actor" },
      moveBuckets,
      0,
      false,
      store,
      manager
    );
    expect(s3.rejections[0]?.reason).toBe("actor-not-found");

    // 4. Linking to document that is not an Actor returns invalid-actor-type
    const s4 = createMockSocket();
    handleIntent(
      io,
      sceneState,
      s4.socket,
      "player-1",
      false,
      { type: "LinkToken", sceneId: "scene-1", tokenId: "tok-p1", actorId: "item-doc-1" },
      moveBuckets,
      0,
      false,
      store,
      manager
    );
    expect(s4.rejections[0]?.reason).toBe("invalid-actor-type");

    // 5. Successful link sets actorId and bars: [{ attribute }]
    const s5 = createMockSocket();
    handleIntent(
      io,
      sceneState,
      s5.socket,
      "player-1",
      false,
      { type: "LinkToken", sceneId: "scene-1", tokenId: "tok-p1", actorId: "actor-reed-link", attribute: "system.hp" },
      moveBuckets,
      0,
      false,
      store,
      manager
    );
    expect(s5.rejections).toHaveLength(0);
    const linkedTok = sceneState.getToken("tok-p1");
    expect(linkedTok?.actorId).toBe("actor-reed-link");
    expect(linkedTok?.bars).toEqual([{ attribute: "system.hp" }]);

    // 6. Unlinking (LinkToken with no actorId) clears actorId and bars
    const s6 = createMockSocket();
    handleIntent(
      io,
      sceneState,
      s6.socket,
      "player-1",
      false,
      { type: "LinkToken", sceneId: "scene-1", tokenId: "tok-p1" },
      moveBuckets,
      0,
      false,
      store,
      manager
    );
    expect(s6.rejections).toHaveLength(0);
    const unlinkedTok = sceneState.getToken("tok-p1");
    expect(unlinkedTok?.actorId).toBeUndefined();
    expect(unlinkedTok?.bars).toBeUndefined();
    const unlinkEv = roomEvents.at(-1)?.payload as { type: string; patch: Record<string, unknown> } | undefined;
    expect(unlinkEv?.type).toBe("TokenUpdated");
    expect(unlinkEv?.patch).toEqual({ actorId: null, bars: null });
  });

  it("10. Lazy migration on api.documents.get migrates document without firing documentUpdated hooks", async () => {
    const scopedAPI = await activateTestExtension(manager, "cpr-gear-ext", {
      documentTypes: [
        { id: "cpr-cyberware", base: "Item", schemaVersion: 2 },
      ],
    });

    scopedAPI.documents.registerMigrations("cpr-cyberware", [
      {
        from: 1,
        to: 2,
        up: (sys: any) => ({ ...sys, humanityCost: sys.hc ?? 4 }),
      },
    ]);

    store.save({
      id: "mantis-blades",
      type: "cpr-cyberware",
      name: "Mantis Blades",
      system: { hc: 7 },
      flags: {},
      ownership: { default: "OWNER" },
      schemaVersion: 1,
      migrationStatus: "ok",
      _rev: 0,
    });

    const updateSpy = vi.fn();
    hooks.on("documentUpdated", updateSpy);

    const migrated = await scopedAPI!.documents.get("mantis-blades");
    expect(migrated).not.toBeNull();
    expect(migrated?.schemaVersion).toBe(2);
    expect((migrated?.system as any).humanityCost).toBe(7);

    // Eager and lazy migrations must NEVER trigger documentUpdated hooks
    expect(updateSpy).not.toHaveBeenCalled();
  });

  it("11. scopedAPI.documents.delete executes cascade delete across all scenes", async () => {
    store.save({
      id: "actor-target-ext",
      type: "Actor",
      name: "Ext Target",
      system: {},
      flags: {},
      ownership: { default: "OWNER" },
      schemaVersion: 0,
      migrationStatus: "ok",
      _rev: 0,
    });

    sceneState.createToken("tok-scene-a", "scene-a", 1, 1);
    sceneState.createToken("tok-scene-b", "scene-b", 2, 2);
    sceneState.updateToken("tok-scene-a", { actorId: "actor-target-ext", bars: [{ attribute: "hp" }] });
    sceneState.updateToken("tok-scene-b", { actorId: "actor-target-ext", bars: [{ attribute: "hp" }] });

    const deleteSpy = vi.fn();
    hooks.on("documentDeleted", deleteSpy);

    const scopedAPI = await activateTestExtension(manager, "cpr-test");
    await scopedAPI.documents.delete("actor-target-ext");

    expect(store.getById("actor-target-ext")).toBeNull();
    expect(sceneState.getToken("tok-scene-a")?.actorId).toBeUndefined();
    expect(sceneState.getToken("tok-scene-a")?.bars).toBeUndefined();
    expect(sceneState.getToken("tok-scene-b")?.actorId).toBeUndefined();
    expect(sceneState.getToken("tok-scene-b")?.bars).toBeUndefined();

    expect(deleteSpy).toHaveBeenCalledTimes(1);
    expect(deleteSpy.mock.calls[0]![0].changedBy).toEqual({ kind: "extension", extensionId: "cpr-test" });
  });

  it("12. scopedAPI.documents.list handles > 100 items with total and hasMore", async () => {
    for (let i = 0; i < 120; i++) {
      store.save({
        id: `cpr-weapon-${i}`,
        type: "cpr-weapon",
        name: `Weapon ${i}`,
        system: { dmg: "3d6" },
        flags: {},
        ownership: { default: "OWNER" },
      });
    }

    const scopedAPI = await activateTestExtension(manager, "cpr-test");
    const firstPage = await scopedAPI.documents.list("cpr-weapon");
    expect(firstPage.items).toHaveLength(100);
    expect(firstPage.total).toBe(120);
    expect(firstPage.hasMore).toBe(true);

    const secondPage = await scopedAPI!.documents.list("cpr-weapon", { offset: 100 });
    expect(secondPage.items).toHaveLength(20);
    expect(secondPage.total).toBe(120);
    expect(secondPage.hasMore).toBe(false);
  });
});
