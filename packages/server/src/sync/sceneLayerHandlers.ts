import type { Server as SocketIOServer, Socket } from "socket.io";
import {
  DEFAULT_WORLD_PERMISSIONS,
  type CanvasLaserEvent,
  type CanvasPingEvent,
  type Intent,
  type SceneSystem,
  type SceneUpdatedEvent,
  type UserRole,
  type WallSegment,
  type WorldPermissions,
} from "@rollforge/protocol";
import type { SceneDoc, SceneState } from "./sceneState";
import { authorizeAction } from "../security/authorize";
import { emitSceneEventToWorld } from "../security/redaction";

export interface SceneLayerHandlerDeps {
  io: SocketIOServer;
  socket: Socket;
  userId: string;
  role: UserRole | null;
  isGM: boolean;
  state: SceneState;
  gateSceneActive?: boolean | undefined;
  getWorldPermissions?: (() => WorldPermissions) | undefined;
}

function broadcastSceneUpdated(
  io: SocketIOServer,
  scene: SceneDoc,
  state: SceneState,
  gateSceneActive?: boolean,
): void {
  const ev: SceneUpdatedEvent = {
    type: "SceneUpdated",
    sceneId: scene.id,
    name: scene.name,
    system: scene.system,
    ...(scene.img !== undefined ? { img: scene.img } : {}),
    ...(scene.system.folder !== undefined && scene.system.folder !== null
      ? { folder: scene.system.folder }
      : {}),
    _rev: scene._rev,
  };
  emitSceneEventToWorld(io, ev, {
    activeSceneId: state.getActiveSceneId(),
    gateSceneActive: Boolean(gateSceneActive),
  });
}

const GM_ONLY_TARGETS = new Set(["tiles", "fog", "walls", "lights"]);
const MAX_LASER_POINTS = 256;

function sanitizeNonGmAnnotation<T extends Record<string, unknown>>(item: T, isGM: boolean): T {
  if (isGM || !("hidden" in item)) return item;
  const copy = { ...item };
  delete copy.hidden;
  return copy;
}

export function handleSceneLayerIntent(intent: Intent, deps: SceneLayerHandlerDeps): boolean {
  const { io, socket, userId, role, isGM, state, gateSceneActive, getWorldPermissions } = deps;
  const worldPerms = getWorldPermissions ? getWorldPermissions() : DEFAULT_WORLD_PERMISSIONS;

  switch (intent.type) {
    case "PingCanvas": {
      if (
        typeof intent.sceneId !== "string" ||
        !Number.isFinite(intent.x) ||
        !Number.isFinite(intent.y)
      ) {
        socket.emit("intentRejected", { intent, reason: "invalid" });
        return true;
      }
      const ev: CanvasPingEvent = {
        type: "CanvasPing",
        sceneId: intent.sceneId,
        x: intent.x,
        y: intent.y,
        userId,
        role,
        ...(isGM && intent.pull ? { pull: true } : {}),
        ...(isGM &&
        intent.pull &&
        typeof intent.zoom === "number" &&
        Number.isFinite(intent.zoom)
          ? { zoom: Math.max(0.1, Math.min(4, intent.zoom)) }
          : {}),
      };
      io.to(`scene:${intent.sceneId}`).emit("event", ev);
      return true;
    }

    case "LaserCanvas": {
      if (
        typeof intent.sceneId !== "string" ||
        typeof intent.strokeId !== "string" ||
        !intent.strokeId.trim() ||
        intent.strokeId.length > 128 ||
        !Number.isFinite(intent.color) ||
        !Array.isArray(intent.points) ||
        intent.points.length === 0 ||
        intent.points.length > MAX_LASER_POINTS ||
        intent.points.some(
          (p) => !p || typeof p !== "object" || !Number.isFinite(p.x) || !Number.isFinite(p.y),
        )
      ) {
        socket.emit("intentRejected", { intent, reason: "invalid" });
        return true;
      }
      if (!isGM && !authorizeAction(userId, "drawAnnotations", role, worldPerms)) {
        socket.emit("intentRejected", { intent, reason: "forbidden" });
        return true;
      }
      const ev: CanvasLaserEvent = {
        type: "CanvasLaser",
        sceneId: intent.sceneId,
        strokeId: intent.strokeId,
        userId,
        points: intent.points.map((p) => ({ x: p.x, y: p.y })),
        color: intent.color,
        ...(intent.done ? { done: true } : {}),
      };
      io.to(`scene:${intent.sceneId}`).emit("event", ev);
      return true;
    }

    case "AddSceneAnnotation": {
      const scene = state.getScene(intent.sceneId);
      if (!scene) {
        socket.emit("intentRejected", { intent, reason: "not-found" });
        return true;
      }
      if (GM_ONLY_TARGETS.has(intent.target) && !isGM) {
        socket.emit("intentRejected", { intent, reason: "forbidden" });
        return true;
      }
      if (
        !isGM &&
        (intent.target === "drawings" || intent.target === "templates") &&
        !authorizeAction(userId, "drawAnnotations", role, worldPerms)
      ) {
        socket.emit("intentRejected", { intent, reason: "forbidden" });
        return true;
      }
      if (
        !isGM &&
        intent.target === "notes" &&
        !authorizeAction(userId, "placeNotes", role, worldPerms)
      ) {
        socket.emit("intentRejected", { intent, reason: "forbidden" });
        return true;
      }
      const item = intent.item as { id?: string; authorId?: string; hidden?: boolean };
      if (!item || typeof item !== "object" || typeof item.id !== "string" || !item.id.trim()) {
        socket.emit("intentRejected", { intent, reason: "invalid" });
        return true;
      }

      if (intent.target === "fog") {
        const prevFog = scene.system.fog ?? { enabled: true, revealed: [] };
        const nextFog = {
          ...prevFog,
          revealed: [...prevFog.revealed, intent.item as any],
        };
        const updated = state.patchSceneSystem(intent.sceneId, { fog: nextFog });
        if (updated) broadcastSceneUpdated(io, updated, state, gateSceneActive);
        return true;
      }

      const key = intent.target as "drawings" | "templates" | "tiles" | "walls" | "lights" | "notes";
      const existing = (scene.system[key] as unknown[] | undefined) ?? [];
      const cleanItem = sanitizeNonGmAnnotation(item as Record<string, unknown>, isGM);
      const stamped =
        key === "drawings" || key === "templates" || key === "notes"
          ? { ...cleanItem, authorId: userId }
          : cleanItem;
      const updated = state.patchSceneSystem(intent.sceneId, {
        [key]: [...existing, stamped],
      } as Partial<SceneSystem>);
      if (updated) broadcastSceneUpdated(io, updated, state, gateSceneActive);
      return true;
    }

    case "UpdateSceneAnnotation": {
      const scene = state.getScene(intent.sceneId);
      if (!scene) {
        socket.emit("intentRejected", { intent, reason: "not-found" });
        return true;
      }
      if (GM_ONLY_TARGETS.has(intent.target) && !isGM) {
        socket.emit("intentRejected", { intent, reason: "forbidden" });
        return true;
      }
      const item = intent.item as { id?: string; authorId?: string; hidden?: boolean };
      if (!item || typeof item !== "object" || typeof item.id !== "string" || !item.id.trim()) {
        socket.emit("intentRejected", { intent, reason: "invalid" });
        return true;
      }
      if (intent.target === "fog") {
        const prevFog = scene.system.fog ?? { enabled: false, revealed: [] };
        if (!prevFog.revealed.some((s) => s.id === item.id)) {
          socket.emit("intentRejected", { intent, reason: "not-found" });
          return true;
        }
        const nextFog = {
          ...prevFog,
          revealed: prevFog.revealed.map((s) => (s.id === item.id ? (intent.item as any) : s)),
        };
        const updated = state.patchSceneSystem(intent.sceneId, { fog: nextFog });
        if (updated) broadcastSceneUpdated(io, updated, state, gateSceneActive);
        return true;
      }

      const key = intent.target as "drawings" | "templates" | "tiles" | "walls" | "lights" | "notes";
      const existing = (scene.system[key] as Array<{ id: string; authorId?: string }> | undefined) ?? [];
      const targetItem = existing.find((x) => x.id === item.id);
      if (!targetItem) {
        socket.emit("intentRejected", { intent, reason: "not-found" });
        return true;
      }
      if (!isGM) {
        if (targetItem.authorId !== userId) {
          socket.emit("intentRejected", { intent, reason: "forbidden" });
          return true;
        }
        if (
          (key === "drawings" || key === "templates") &&
          !authorizeAction(userId, "drawAnnotations", role, worldPerms)
        ) {
          socket.emit("intentRejected", { intent, reason: "forbidden" });
          return true;
        }
        if (key === "notes" && !authorizeAction(userId, "placeNotes", role, worldPerms)) {
          socket.emit("intentRejected", { intent, reason: "forbidden" });
          return true;
        }
      }
      const cleanItem = sanitizeNonGmAnnotation(item as Record<string, unknown>, isGM);
      const nextItem =
        key === "drawings" || key === "templates" || key === "notes"
          ? { ...cleanItem, authorId: targetItem.authorId ?? userId }
          : cleanItem;
      const updated = state.patchSceneSystem(intent.sceneId, {
        [key]: existing.map((x) => (x.id === item.id ? nextItem : x)),
      } as Partial<SceneSystem>);
      if (updated) broadcastSceneUpdated(io, updated, state, gateSceneActive);
      return true;
    }

    case "RemoveSceneAnnotation": {
      const scene = state.getScene(intent.sceneId);
      if (!scene) {
        socket.emit("intentRejected", { intent, reason: "not-found" });
        return true;
      }
      if (GM_ONLY_TARGETS.has(intent.target) && !isGM) {
        socket.emit("intentRejected", { intent, reason: "forbidden" });
        return true;
      }
      if (intent.target === "fog") {
        const prevFog = scene.system.fog ?? { enabled: false, revealed: [] };
        const nextFog = {
          ...prevFog,
          revealed: prevFog.revealed.filter((s) => s.id !== intent.itemId),
        };
        const updated = state.patchSceneSystem(intent.sceneId, { fog: nextFog });
        if (updated) broadcastSceneUpdated(io, updated, state, gateSceneActive);
        return true;
      }

      const key = intent.target as "drawings" | "templates" | "tiles" | "walls" | "lights" | "notes";
      const existing = (scene.system[key] as Array<{ id: string; authorId?: string }> | undefined) ?? [];
      if (intent.itemId === "*mine*") {
        const filtered = existing.filter((x) => x.authorId !== userId);
        if (filtered.length === existing.length) return true;
        const updated = state.patchSceneSystem(intent.sceneId, {
          [key]: filtered,
        } as Partial<SceneSystem>);
        if (updated) broadcastSceneUpdated(io, updated, state, gateSceneActive);
        return true;
      }
      const targetItem = existing.find((x) => x.id === intent.itemId);
      if (!targetItem) return true;
      if (!isGM && targetItem.authorId !== userId) {
        socket.emit("intentRejected", { intent, reason: "forbidden" });
        return true;
      }
      const updated = state.patchSceneSystem(intent.sceneId, {
        [key]: existing.filter((x) => x.id !== intent.itemId),
      } as Partial<SceneSystem>);
      if (updated) broadcastSceneUpdated(io, updated, state, gateSceneActive);
      return true;
    }

    case "UpdateSceneLayer": {
      if (!isGM) {
        socket.emit("intentRejected", { intent, reason: "forbidden" });
        return true;
      }
      const scene = state.getScene(intent.sceneId);
      if (!scene) {
        socket.emit("intentRejected", { intent, reason: "not-found" });
        return true;
      }
      const updated = state.patchSceneSystem(intent.sceneId, intent.patch);
      if (updated) broadcastSceneUpdated(io, updated, state, gateSceneActive);
      return true;
    }

    case "ToggleDoor": {
      const scene = state.getScene(intent.sceneId);
      if (!scene) {
        socket.emit("intentRejected", { intent, reason: "not-found" });
        return true;
      }
      const walls = scene.system.walls ?? [];
      const wall = walls.find((w) => w.id === intent.wallId);
      if (!wall || !wall.door || wall.door === "none") {
        socket.emit("intentRejected", { intent, reason: "not-found" });
        return true;
      }
      let nextDoor = intent.state;
      if (nextDoor) {
        if (!isGM && (nextDoor === "locked" || wall.door === "locked")) {
          socket.emit("intentRejected", { intent, reason: "forbidden" });
          return true;
        }
      } else {
        if (wall.door === "locked") {
          if (!isGM) {
            socket.emit("intentRejected", { intent, reason: "forbidden" });
            return true;
          }
          nextDoor = "closed";
        } else {
          nextDoor = wall.door === "open" ? "closed" : "open";
        }
      }
      const nextWalls: WallSegment[] = walls.map((w) =>
        w.id === intent.wallId ? { ...w, door: nextDoor } : w,
      );
      const updated = state.patchSceneSystem(intent.sceneId, { walls: nextWalls });
      if (updated) broadcastSceneUpdated(io, updated, state, gateSceneActive);
      return true;
    }

    default:
      return false;
  }
}
