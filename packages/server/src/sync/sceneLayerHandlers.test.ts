import { describe, it, expect, vi } from "vitest";
import { DEFAULT_WORLD_PERMISSIONS, type Intent } from "@rollforge/protocol";
import { handleSceneLayerIntent, type SceneLayerHandlerDeps } from "./sceneLayerHandlers";

function makeDeps(over: Partial<SceneLayerHandlerDeps> = {}) {
  const roomEmit = vi.fn();
  const socketEmit = vi.fn();
  const io = { to: vi.fn(() => ({ emit: roomEmit })) };
  const state = {
    getScene: vi.fn(() => null),
    getActiveSceneId: vi.fn(() => null),
    patchSceneSystem: vi.fn(),
  };
  const deps = {
    io,
    socket: { emit: socketEmit },
    userId: "u1",
    role: "Player",
    isGM: false,
    state,
    ...over,
  } as unknown as SceneLayerHandlerDeps;
  return { deps, roomEmit, socketEmit, io };
}

const laser = (over: object = {}): Intent =>
  ({
    type: "LaserCanvas",
    sceneId: "s1",
    strokeId: "k1",
    color: 0xff0000,
    points: [{ x: 1, y: 2 }],
    ...over,
  }) as Intent;

describe("LaserCanvas", () => {
  it("broadcasts an ephemeral CanvasLaser to the scene room", () => {
    const { deps, roomEmit, io } = makeDeps();
    expect(handleSceneLayerIntent(laser(), deps)).toBe(true);
    expect(io.to).toHaveBeenCalledWith("scene:s1");
    expect(roomEmit).toHaveBeenCalledWith(
      "event",
      expect.objectContaining({ type: "CanvasLaser", userId: "u1", strokeId: "k1" }),
    );
  });

  it("rejects malformed payloads", () => {
    const { deps, socketEmit, roomEmit } = makeDeps();
    handleSceneLayerIntent(laser({ points: [] }), deps);
    handleSceneLayerIntent(laser({ points: [{ x: NaN, y: 0 }] }), deps);
    expect(roomEmit).not.toHaveBeenCalled();
    expect(socketEmit).toHaveBeenCalledTimes(2);
    expect(socketEmit.mock.calls[0]?.[1]).toMatchObject({ reason: "invalid" });
  });

  it("is forbidden for players when drawAnnotations is GM-only", () => {
    const { deps, socketEmit, roomEmit } = makeDeps({
      getWorldPermissions: () => ({ ...DEFAULT_WORLD_PERMISSIONS, drawAnnotations: "GM" }),
    });
    handleSceneLayerIntent(laser(), deps);
    expect(roomEmit).not.toHaveBeenCalled();
    expect(socketEmit.mock.calls[0]?.[1]).toMatchObject({ reason: "forbidden" });
  });

  it("still lets the GM through when players are blocked", () => {
    const { deps, roomEmit } = makeDeps({
      role: "GM",
      isGM: true,
      getWorldPermissions: () => ({ ...DEFAULT_WORLD_PERMISSIONS, drawAnnotations: "GM" }),
    });
    handleSceneLayerIntent(laser(), deps);
    expect(roomEmit).toHaveBeenCalledTimes(1);
  });
});
