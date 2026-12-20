import { describe, it, expect, beforeEach, afterEach } from "vitest";
import { io as ioClient, type Socket as ClientSocket } from "socket.io-client";
import { createRollforgeServer, listen, type RollforgeServer } from "../server";
import type { TargetsUpdatedEvent } from "@rollforge/protocol";
import { SceneState } from "./sceneState";

interface ClientHandle {
  socket: ClientSocket;
  events: any[];
  rejections: any[];
}

async function connect(
  port: number,
  userId: string,
  role: "GM" | "Player",
): Promise<ClientHandle> {
  return new Promise((resolve, reject) => {
    const socket = ioClient(`http://localhost:${port}`, {
      transports: ["websocket"],
      forceNew: true,
      auth: { userId, role },
    });
    const events: any[] = [];
    const rejections: any[] = [];
    socket.on("event", (e) => events.push(e));
    socket.on("intentRejected", (e) => rejections.push(e));
    socket.on("connect", () => resolve({ socket, events, rejections }));
    socket.on("connect_error", reject);
  });
}

function waitFor<T = any>(
  handle: ClientHandle,
  predicate: (e: any) => boolean,
  timeoutMs = 1000,
): Promise<T> {
  return new Promise((resolve, reject) => {
    const existing = handle.events.find(predicate);
    if (existing) return resolve(existing as T);
    const timer = setTimeout(() => {
      handle.socket.off("event", onEvent);
      reject(new Error(`waitFor timeout; saw ${handle.events.length} events`));
    }, timeoutMs);
    const onEvent = (e: any) => {
      if (predicate(e)) {
        clearTimeout(timer);
        handle.socket.off("event", onEvent);
        resolve(e as T);
      }
    };
    handle.socket.on("event", onEvent);
  });
}

function joinScene(
  handle: ClientHandle,
  sceneId: string,
): Promise<{ tokens: any[]; targets: Record<string, string[]> }> {
  return new Promise((resolve) => {
    handle.socket.emit("joinScene", sceneId, (payload: any) => {
      resolve(payload);
    });
  });
}

describe("SceneState targets", () => {
  it("stores, filters hidden tokens, and cleans up on deleteToken", () => {
    const state = new SceneState();
    state.createToken("t-visible", "s1", 0, 0);
    state.createToken("t-hidden", "s1", 10, 10);
    state.updateToken("t-hidden", { hidden: true });
    state.createToken("t-other-scene", "s2", 0, 0);

    expect(
      state.setTargets("s1", "alice", ["t-visible", "t-hidden", "t-other-scene", "missing"], false),
    ).toEqual(["t-visible"]);
    expect(state.setTargets("s1", "gm", ["t-visible", "t-hidden"], true)).toEqual([
      "t-visible",
      "t-hidden",
    ]);

    expect(state.getSceneTargets("s1", false)).toEqual({
      alice: ["t-visible"],
      gm: ["t-visible"],
    });
    expect(state.getSceneTargets("s1", true)).toEqual({
      alice: ["t-visible"],
      gm: ["t-visible", "t-hidden"],
    });

    state.deleteToken("t-visible");
    expect(state.getSceneTargets("s1", true)).toEqual({
      gm: ["t-hidden"],
    });

    expect(state.clearUserTargets("gm", "s1")).toEqual([{ sceneId: "s1", userId: "gm" }]);
    expect(state.getSceneTargets("s1", true)).toEqual({});
  });
});

describe("sync targeting over socket", () => {
  let server: RollforgeServer;
  let port: number;
  let gm: ClientHandle;
  let alice: ClientHandle;
  let bob: ClientHandle;

  beforeEach(async () => {
    server = createRollforgeServer({
      auth: null,
      store: null,
      chatStore: null,
      sync: {
        resolveUserId: (s) => (s.handshake.auth as { userId?: string }).userId ?? `user-${s.id}`,
        resolveRole: (s) => (s.handshake.auth as { role?: "GM" | "Player" }).role ?? "Player",
      },
    });
    port = await listen(server, 0);
    server.state.createToken("t1", "s1", 0, 0);
    server.state.createToken("t2", "s1", 50, 0);
    server.state.updateToken("t2", { hidden: true });
    [gm, alice, bob] = await Promise.all([
      connect(port, "gm", "GM"),
      connect(port, "alice", "Player"),
      connect(port, "bob", "Player"),
    ]);
  });

  afterEach(async () => {
    gm?.socket.disconnect();
    alice?.socket.disconnect();
    bob?.socket.disconnect();
    await server.close();
  });

  it("broadcasts TargetsUpdated and includes targets snapshot on joinScene", async () => {
    await joinScene(gm, "s1");
    await joinScene(alice, "s1");

    alice.socket.emit("intent", { type: "SetTargets", sceneId: "s1", tokenIds: ["t1", "t2"] });

    const gmEv = await waitFor<TargetsUpdatedEvent>(
      gm,
      (e) => e.type === "TargetsUpdated" && e.userId === "alice",
    );
    const aliceEv = await waitFor<TargetsUpdatedEvent>(
      alice,
      (e) => e.type === "TargetsUpdated" && e.userId === "alice",
    );
    // Player cannot target hidden token t2.
    expect(gmEv.tokenIds).toEqual(["t1"]);
    expect(aliceEv.tokenIds).toEqual(["t1"]);

    // Bob joins late and receives the snapshot immediately.
    const bobJoin = await joinScene(bob, "s1");
    expect(bobJoin.targets).toEqual({ alice: ["t1"] });
  });

  it("never leaks GM targets on hidden tokens to players", async () => {
    await joinScene(gm, "s1");
    await joinScene(alice, "s1");

    gm.socket.emit("intent", { type: "SetTargets", sceneId: "s1", tokenIds: ["t1", "t2"] });

    const gmEv = await waitFor<TargetsUpdatedEvent>(
      gm,
      (e) => e.type === "TargetsUpdated" && e.userId === "gm",
    );
    const aliceEv = await waitFor<TargetsUpdatedEvent>(
      alice,
      (e) => e.type === "TargetsUpdated" && e.userId === "gm",
    );
    expect(gmEv.tokenIds).toEqual(["t1", "t2"]);
    expect(aliceEv.tokenIds).toEqual(["t1"]);
  });

  it("clears player targets on disconnect and broadcasts update", async () => {
    await joinScene(alice, "s1");
    await joinScene(bob, "s1");

    alice.socket.emit("intent", { type: "SetTargets", sceneId: "s1", tokenIds: ["t1"] });
    await waitFor<TargetsUpdatedEvent>(
      bob,
      (e) => e.type === "TargetsUpdated" && e.userId === "alice" && e.tokenIds.length === 1,
    );

    alice.socket.disconnect();
    const cleared = await waitFor<TargetsUpdatedEvent>(
      bob,
      (e) => e.type === "TargetsUpdated" && e.userId === "alice" && e.tokenIds.length === 0,
    );
    expect(cleared.tokenIds).toEqual([]);
  });

  it("removes newly hidden token from player targets while keeping GM target", async () => {
    await joinScene(gm, "s1");
    await joinScene(alice, "s1");

    alice.socket.emit("intent", { type: "SetTargets", sceneId: "s1", tokenIds: ["t1"] });
    gm.socket.emit("intent", { type: "SetTargets", sceneId: "s1", tokenIds: ["t1"] });
    await waitFor<TargetsUpdatedEvent>(
      gm,
      (e) => e.type === "TargetsUpdated" && e.userId === "alice" && e.tokenIds.includes("t1"),
    );

    gm.socket.emit("intent", {
      type: "UpdateToken",
      sceneId: "s1",
      tokenId: "t1",
      patch: { hidden: true },
    });

    const clearedForAlice = await waitFor<TargetsUpdatedEvent>(
      alice,
      (e) => e.type === "TargetsUpdated" && e.userId === "alice" && e.tokenIds.length === 0,
    );
    expect(clearedForAlice.tokenIds).toEqual([]);
    expect(server.state.getSceneTargets("s1", true).gm).toEqual(["t1"]);
  });
});
