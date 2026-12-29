import type { Server as SocketIOServer, Socket } from "socket.io";
import type {
  CanvasPingEvent,
  Intent,
  SceneSystem,
  SceneUpdatedEvent,
  UserRole,
  WallSegment,
} from "@rollforge/protocol";
import type { SceneDoc, SceneState } from "./sceneState";
import { emitSceneEventToWorld } from "../security/redaction";

export interface SceneLayerHandlerDeps {
  io: SocketIOServer;
  socket: Socket;
  userId: string;
  role: UserRole | null;
  isGM: boolean;
  state: SceneState;
  gateSceneActive?: boolean | undefined;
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

export function handleSceneLayerIntent(intent: Intent, deps: SceneLayerHandlerDeps): boolean {
  const { io, socket, userId, role, isGM, state, gateSceneActive } = deps;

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
      const item = intent.item as { id?: string; authorId?: string };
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
      const stamped =
        key === "drawings" || key === "templates" || key === "notes"
          ? { ...item, authorId: userId }
          : item;
      const updated = state.patchSceneSystem(intent.sceneId, {
        [key]: [...existing, stamped],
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
