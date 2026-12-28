import { describe, expect, it } from "vitest";
import {
  applyEvent,
  cellSize,
  computeNextTargets,
  currentSceneId,
  draggedTokenPosition,
  focusedTokenId,
  hoveredTokenId,
  locks,
  myUserId,
  onTokenResync,
  requestTokenResync,
  resetScene,
  targetedTokenIds,
  targetsByUser,
  tokenAt,
  tokens,
  upsertToken,
  usersTargetingToken,
  type Token,
} from "./scene";

const baseToken = (overrides: Partial<Token> = {}): Token => ({
  id: "t1",
  sceneId: "default",
  x: 0,
  y: 0,
  w: 1,
  h: 1,
  _rev: 1,
  ...overrides,
});

describe("applyEvent", () => {
  it("applies a fresh TokenPositionDiff", () => {
    tokens.value = new Map([["t1", baseToken()]]);
    applyEvent({ type: "TokenPositionDiff", tokenId: "t1", x: 10, y: 20, _rev: 2 });
    expect(tokens.value.get("t1")?.x).toBe(10);
    expect(tokens.value.get("t1")?._rev).toBe(2);
  });

  it("ignores a stale TokenPositionDiff (AGENTS.md: never bump _rev outside moveToken)", () => {
    tokens.value = new Map([["t1", baseToken({ _rev: 5 })]]);
    applyEvent({ type: "TokenPositionDiff", tokenId: "t1", x: 999, y: 999, _rev: 3 });
    expect(tokens.value.get("t1")?.x).toBe(0);
    expect(tokens.value.get("t1")?._rev).toBe(5);
  });

  it("acquires and releases drag locks", () => {
    tokens.value = new Map();
    upsertToken(baseToken());
    applyEvent({ type: "DragLockAcquired", tokenId: "t1", ownerId: "u1" });
    expect([...tokens.value]).toHaveLength(1);
    applyEvent({ type: "DragLockReleased", tokenId: "t1" });
    expect([...tokens.value]).toHaveLength(1);
  });
  it("TokenDeleted drops the token, its lock and its focus", () => {
    tokens.value = new Map([["t1", baseToken()]]);
    locks.value = new Map([["t1", "u1"]]);
    focusedTokenId.value = "t1";
    applyEvent({ type: "TokenDeleted", sceneId: "default", tokenId: "t1" });
    expect(tokens.value.has("t1")).toBe(false);
    expect(locks.value.has("t1")).toBe(false);
    expect(focusedTokenId.value).toBeNull();
  });

  it("TokenUpdated clears actorId and bars when patched with null", () => {
    tokens.value = new Map([
      ["t1", baseToken({ actorId: "actor-1", bars: [{ attribute: "system.hp" }], _rev: 1 })],
    ]);
    applyEvent({
      type: "TokenUpdated",
      sceneId: "default",
      tokenId: "t1",
      patch: { actorId: null, bars: null },
      _rev: 2,
    });
    const updated = tokens.value.get("t1");
    expect(updated?.actorId).toBeUndefined();
    expect(updated?.bars).toBeUndefined();
    expect(updated?._rev).toBe(2);
  });

  it("TokenUpdated updates w/h and clears name/img when patched with null or empty string", () => {
    tokens.value = new Map([
      ["t1", baseToken({ name: "Guardia", img: "/api/uploads/guard.png", w: 1, h: 1, _rev: 1 })],
    ]);
    applyEvent({
      type: "TokenUpdated",
      sceneId: "default",
      tokenId: "t1",
      patch: { name: null, img: "", w: 2, h: 3 },
      _rev: 2,
    });
    const updated = tokens.value.get("t1");
    expect(updated?.name).toBeUndefined();
    expect(updated?.img).toBeUndefined();
    expect(updated?.w).toBe(2);
    expect(updated?.h).toBe(3);
    expect(updated?._rev).toBe(2);
  });
});

describe("tokenAt", () => {
  it("hits inside the cell rect, misses outside, last match wins", () => {
    cellSize.value = 50;
    tokens.value = new Map([
      ["t1", baseToken({ id: "t1", x: 0, y: 0 })],
      ["t2", baseToken({ id: "t2", x: 0, y: 0 })],
    ]);
    expect(tokenAt(24, 24)?.id).toBe("t2");
    expect(tokenAt(0, 0)?.id).toBe("t2");
    expect(tokenAt(26, 0)).toBeNull();
  });
});

describe("targeting state", () => {
  it("computes next targets for replace and additive modes", () => {
    expect(computeNextTargets(new Set(), "t1", false)).toEqual(["t1"]);
    expect(computeNextTargets(new Set(["t1"]), "t1", false)).toEqual([]);
    expect(computeNextTargets(new Set(["t1"]), "t2", false)).toEqual(["t2"]);
    expect(computeNextTargets(new Set(["t1"]), "t2", true)).toEqual(["t1", "t2"]);
    expect(computeNextTargets(new Set(["t1", "t2"]), "t1", true)).toEqual(["t2"]);
  });

  it("applies TargetsUpdated, prunes on TokenDeleted, and hydrates via resetScene", () => {
    currentSceneId.value = "default";
    myUserId.value = "alice";
    resetScene([baseToken({ id: "t1" }), baseToken({ id: "t2" })], {
      bob: ["t1"],
    });
    expect(usersTargetingToken("t1")).toEqual(["bob"]);
    expect([...targetedTokenIds.value]).toEqual([]);

    applyEvent({
      type: "TargetsUpdated",
      sceneId: "default",
      userId: "alice",
      tokenIds: ["t1", "t2"],
    });
    expect([...targetedTokenIds.value]).toEqual(["t1", "t2"]);
    expect(usersTargetingToken("t1")).toEqual(["bob", "alice"]);

    hoveredTokenId.value = "t1";
    applyEvent({ type: "TokenDeleted", sceneId: "default", tokenId: "t1" });
    expect(hoveredTokenId.value).toBeNull();
    expect([...targetedTokenIds.value]).toEqual(["t2"]);
    expect(targetsByUser.value.has("bob")).toBe(false);

    // Ignores events for other scenes
    applyEvent({
      type: "TargetsUpdated",
      sceneId: "other-scene",
      userId: "alice",
      tokenIds: [],
    });
    expect([...targetedTokenIds.value]).toEqual(["t2"]);
  });
});

describe("token resync & drag preview state", () => {
  it("notifies registered listeners for every requested token resync", () => {
    const received: string[] = [];
    const off = onTokenResync((id) => received.push(id));
    requestTokenResync("t1");
    requestTokenResync("t2");
    off();
    requestTokenResync("t3");
    expect(received).toEqual(["t1", "t2"]);
  });

  it("clears draggedTokenPosition on TokenDeleted and resetScene", () => {
    tokens.value = new Map([["t1", baseToken({ id: "t1" })]]);
    draggedTokenPosition.value = { tokenId: "t1", x: 120, y: 180 };
    applyEvent({ type: "TokenDeleted", sceneId: "default", tokenId: "t1" });
    expect(draggedTokenPosition.value).toBeNull();

    draggedTokenPosition.value = { tokenId: "t2", x: 60, y: 90 };
    resetScene([baseToken({ id: "t2" })]);
    expect(draggedTokenPosition.value).toBeNull();
  });
});