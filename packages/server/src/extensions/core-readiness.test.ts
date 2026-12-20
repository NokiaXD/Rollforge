import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { Database as DB } from "better-sqlite3";
import type { ServerExtensionAPI } from "@rollforge/extension-api";
import { HooksEngine } from "@rollforge/extension-api";
import { openWorldDb } from "../db/connection";
import { ChatStore } from "../db/chatStore";
import { DocumentStore } from "../db/documentStore";
import { SceneState } from "../sync/sceneState";
import { ChatCommandRegistry } from "./registry";
import { ExtensionManager } from "./manager";

function makeManifest(id: string) {
  return {
    id,
    name: id,
    version: "1.0.0",
    engines: { core: ">=0.1.0" },
    activationEvents: ["onReady"] as const,
  };
}

describe("core readiness extension APIs", () => {
  let dir: string;
  let db: DB;
  let chatStore: ChatStore;
  let docStore: DocumentStore;
  let sceneState: SceneState;
  let hooks: HooksEngine;
  let emitChatUpdate: ReturnType<typeof vi.fn>;
  let emitChatDelete: ReturnType<typeof vi.fn>;
  let emitExtEvent: ReturnType<typeof vi.fn>;
  let emitSfx: ReturnType<typeof vi.fn>;
  let manager: ExtensionManager;
  let apiA!: ServerExtensionAPI;
  let apiB!: ServerExtensionAPI;

  beforeEach(async () => {
    dir = mkdtempSync(join(tmpdir(), "rollforge-core-ready-"));
    db = openWorldDb(join(dir, "world.db"));
    chatStore = new ChatStore(db);
    docStore = new DocumentStore(db);
    sceneState = new SceneState(docStore);
    hooks = new HooksEngine();
    emitChatUpdate = vi.fn();
    emitChatDelete = vi.fn();
    emitExtEvent = vi.fn();
    emitSfx = vi.fn();

    sceneState.createScene("sc-1", "Arena", {
      width: 1000,
      height: 1000,
      background: null,
      grid: { size: 50, color: 0x333333, type: "square" },
      templates: [],
    });

    manager = new ExtensionManager({
      hooks,
      commandRegistry: new ChatCommandRegistry(),
      getDocumentDb: () => db,
      getDocumentStore: () => docStore,
      getChatStore: () => chatStore,
      getSceneState: () => sceneState,
      getChatSendHandler: () => async (message, opts) => {
        return chatStore.append({
          userId: "gm-1",
          username: "GM",
          role: "GM",
          kind: "chat",
          text: message,
          ...(opts?.card ? { card: opts.card } : {}),
          ...(opts?.flags ? { flags: opts.flags as Record<string, Record<string, unknown>> } : {}),
          createdAt: Date.now(),
        });
      },
      getEmitChatUpdate: () => emitChatUpdate,
      getEmitChatDelete: () => emitChatDelete,
      getEmitExtensionEvent: () => emitExtEvent,
      getEmitSfx: () => emitSfx,
    });

    manager.registerExtension({
      manifest: makeManifest("ext-a") as any,
      activate: (api) => {
        apiA = api;
      },
    });
    manager.registerExtension({
      manifest: makeManifest("ext-b") as any,
      activate: (api) => {
        apiB = api;
      },
    });
    await manager.dispatchActivationEvent("onReady");
  });

  afterEach(() => {
    db.close();
    rmSync(dir, { recursive: true, force: true });
  });

  it("namespaces chat flags and enforces card ownership on update/delete", async () => {
    const sent = await apiA.chat.send("pending", {
      card: { extensionId: "ext-a", kind: "exchange", data: { state: "waiting" } },
      flags: { stage: 1 },
    });
    expect(sent).toBeTruthy();
    if (!sent) throw new Error("expected chat message");
    const id = sent.id;

    // ext-b cannot replace ext-a's card or delete its message
    await expect(
      apiB.chat.update!(id, { card: { extensionId: "ext-b", kind: "hijack", data: {} } }),
    ).rejects.toThrow(/cannot modify chat card/i);
    await expect(apiB.chat.delete!(id)).rejects.toThrow(/only delete chat messages/i);

    // ext-b CAN write its own namespaced flags without clobbering ext-a
    const updatedB = await apiB.chat.update!(id, { flags: { seen: true } });
    expect(updatedB?.flags).toEqual({
      "ext-a": { stage: 1 },
      "ext-b": { seen: true },
    });
    expect(emitChatUpdate).toHaveBeenCalledTimes(1);

    // ext-a can update and delete its own card
    const updatedA = await apiA.chat.update!(id, {
      card: { extensionId: "ext-a", kind: "exchange", data: { state: "resolved" } },
      flags: { stage: 2 },
    });
    expect(updatedA?.card?.data).toEqual({ state: "resolved" });
    expect(updatedA?.flags).toEqual({
      "ext-a": { stage: 2 },
      "ext-b": { seen: true },
    });
    expect(await apiA.chat.delete!(id)).toBe(true);
    expect(emitChatDelete).toHaveBeenCalledWith(id);
  });

  it("manages scene templates with namespaced flags", async () => {
    const tpl = await apiA.templates!.create("sc-1", {
      kind: "rect",
      x: 100,
      y: 200,
      angle: 0,
      distance: 150,
      width: 50,
      color: 0xff0000,
      hidden: true,
      flags: { source: "grenade" },
    });
    expect(tpl.kind).toBe("rect");
    expect(tpl.hidden).toBe(true);
    expect(tpl.flags).toEqual({ "ext-a": { source: "grenade" } });

    const updated = await apiB.templates!.update("sc-1", tpl.id, {
      flags: { tracked: true },
    });
    expect(updated.flags).toEqual({
      "ext-a": { source: "grenade" },
      "ext-b": { tracked: true },
    });

    expect(await apiA.templates!.list("sc-1")).toHaveLength(1);
    expect(await apiA.templates!.delete("sc-1", tpl.id)).toBe(true);
    expect(await apiA.templates!.list("sc-1")).toHaveLength(0);
  });

  it("emits scoped realtime events and sfx with audience", () => {
    apiA.events!.emit("alert", { msg: "ping" }, { to: { users: ["u-1", "u-2"] } });
    expect(emitExtEvent).toHaveBeenCalledWith(
      { extensionId: "ext-a", event: "alert", payload: { msg: "ping" } },
      { users: ["u-1", "u-2"] },
    );

    apiA.audio!.sfx("/sfx/beep.ogg", { volume: 0.4, to: "gm" });
    expect(emitSfx).toHaveBeenCalledWith(
      { type: "AudioSfx", url: "/sfx/beep.ogg", name: "/sfx/beep.ogg", volume: 0.4 },
      "gm",
    );
  });

  it("updates combatant and combat flags namespaced by extensionId", async () => {
    docStore.save({
      id: "combat-1",
      type: "Combat",
      name: "Skirmish",
      system: {
        sceneId: "sc-1",
        round: 1,
        turn: 0,
        active: true,
        combatants: [{ id: "c-1", name: "Solo", initiative: 14 }],
      },
      flags: {},
      ownership: { default: "OBSERVER" },
    });

    const active = await apiA.combat!.getActive("sc-1");
    expect(active?.id).toBe("combat-1");

    await apiA.combat!.updateCombatant("combat-1", "c-1", { flags: { used: 1 } });
    const afterB = await apiB.combat!.updateCombatant("combat-1", "c-1", { flags: { marked: true } });
    expect(afterB?.system.combatants[0]?.flags).toEqual({
      "ext-a": { used: 1 },
      "ext-b": { marked: true },
    });

    const withDocFlags = await apiA.combat!.updateFlags("combat-1", { roundTag: "r1" });
    expect(withDocFlags?.flags).toEqual({ "ext-a": { roundTag: "r1" } });
  });
});
