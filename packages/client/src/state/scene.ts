import { computed, effect, signal } from "@preact/signals";
import type { CanvasPingEvent, Scene, SceneEvent, SceneSystem, TokenBar, TokenVision } from "@rollforge/protocol";
import { currentUser } from "./auth";
import { emitClientHook } from "../extensions/clientHooks";
import { removeFolder, upsertFolder } from "./folders";

export type CanvasTool =
  | "select"
  | "tiles"
  | "ping"
  | "draw-freehand"
  | "draw-rect"
  | "draw-circle"
  | "template-circle"
  | "template-cone"
  | "template-line"
  | "fog-reveal"
  | "fog-hide"
  | "wall";

export interface Token {
  id: string;
  sceneId: string;
  x: number;
  y: number;
  w: number;
  h: number;
  _rev: number;
  /** userId of the player who owns this token; undefined = GM-only */
  ownerId?: string;
  actorId?: string;
  name?: string;
  img?: string;
  bars?: TokenBar[];
  hidden?: boolean;
  conditions?: string[];
  vision?: TokenVision;
  flags?: Record<string, Record<string, unknown>>;
}

// activeSceneId: server-controlled. What players see.
export const activeSceneId = signal<string>("default");
// gmCameraSceneId: GM's local navigation. What the GM is currently viewing.
// Players ignore this and follow activeSceneId.
export const gmCameraSceneId = signal<string>("default");
// currentSceneId: what THIS client renders, derived from role:
//   GM     -> gmCameraSceneId  (free navigation)
//   Player -> activeSceneId    (always follows)
// Updates via effect below; net/socket.ts watches this to emit joinScene/leaveScene.
export const currentSceneId = signal<string>("default");
export const myUserId = signal<string>("");
export const tokens = signal<Map<string, Token>>(new Map());
export const locks = signal<Map<string, string>>(new Map());
// brief error banner shown when an intent is rejected. Cleared on next user action.
export const lastError = signal<string | null>(null);
export const focusedTokenId = signal<string | null>(null);
export const selectedTokenIds = signal<Set<string>>(new Set());
export const selectedTileId = signal<string | null>(null);
export const activeCanvasTool = signal<CanvasTool>("select");
export const lastCanvasPing = signal<CanvasPingEvent | null>(null);

effect(() => {
  if (activeCanvasTool.value !== "tiles" && selectedTileId.value !== null) {
    selectedTileId.value = null;
  }
});

export function selectToken(id: string, additive = false): void {
  if (!additive) {
    selectedTokenIds.value = new Set([id]);
    focusedTokenId.value = id;
    void emitClientHook("selectionChanged", { selectedTokenIds: [id] });
    return;
  }
  const next = new Set(selectedTokenIds.value);
  if (next.has(id)) next.delete(id);
  else next.add(id);
  selectedTokenIds.value = next;
  focusedTokenId.value = next.size > 0 ? id : null;
  void emitClientHook("selectionChanged", { selectedTokenIds: [...next] });
}

export function clearSelection(): void {
  if (selectedTokenIds.value.size > 0) {
    selectedTokenIds.value = new Set();
    void emitClientHook("selectionChanged", { selectedTokenIds: [] });
  }
  focusedTokenId.value = null;
}

// All scenes loaded in memory
export const scenes = signal<Map<string, Scene>>(new Map());

// The scene THIS client renders. For GM = their camera; for Player = active scene.
export const viewedScene = computed<Scene | null>(() => scenes.value.get(currentSceneId.value) ?? null);

// Driven by the rendered scene's grid size via the effect below. Tokens read this reactively.
export const cellSize = signal<number>(50);

effect(() => {
  const target = currentUser.value?.role === "GM" ? gmCameraSceneId.value : activeSceneId.value;
  if (currentSceneId.value !== target) currentSceneId.value = target;
});

// Sync cellSize from the rendered scene.
effect(() => {
  const scene = viewedScene.value;
  if (scene) cellSize.value = scene.system.grid.size;
});

export function upsertScene(scene: Scene): void {
  const next = new Map(scenes.value);
  next.set(scene.id, scene);
  scenes.value = next;
}

export function removeScene(sceneId: string): void {
  if (!scenes.value.has(sceneId)) return;
  const next = new Map(scenes.value);
  next.delete(sceneId);
  scenes.value = next;
}

export function upsertToken(token: Token): void {
  const next = new Map(tokens.value);
  next.set(token.id, token);
  tokens.value = next;
}

export function removeToken(id: string): void {
  if (!tokens.value.has(id)) return;
  const next = new Map(tokens.value);
  next.delete(id);
  tokens.value = next;
}

//  topmost token whose cell rect contains the world point. Uses state coords (not
//  Pixi hit testing) so it's one pass over the map we already have — good enough for
//  a right-click menu, off by <1 cell while a token is mid-drag.
export function tokenAt(x: number, y: number): Token | null {
  const cell = cellSize.value;
  let hit: Token | null = null;
  for (const t of tokens.value.values()) {
    const hw = (t.w * cell) / 2;
    const hh = (t.h * cell) / 2;
    if (x >= t.x - hw && x <= t.x + hw && y >= t.y - hh && y <= t.y + hh) hit = t;
  }
  return hit;
}

export function applyEvent(ev: SceneEvent): void {
  switch (ev.type) {
    case "TokenPositionDiff": {
      const t = tokens.value.get(ev.tokenId);
      if (!t) return;
      if (ev._rev <= t._rev) return;
      upsertToken({ ...t, x: ev.x, y: ev.y, _rev: ev._rev });
      return;
    }
    case "TokenUpdated": {
      const t = tokens.value.get(ev.tokenId);
      if (!t) return;
      if (ev._rev <= t._rev) return;
      const nextToken: Token = {
        ...t,
        _rev: ev._rev,
        ...(ev.patch.actorId != null ? { actorId: ev.patch.actorId } : {}),
        ...(ev.patch.name !== undefined ? { name: ev.patch.name } : {}),
        ...(ev.patch.img !== undefined ? { img: ev.patch.img } : {}),
        ...(ev.patch.bars != null ? { bars: ev.patch.bars } : {}),
        ...(ev.patch.ownership !== undefined ? { ownership: ev.patch.ownership } : {}),
        ...(ev.patch.hidden !== undefined ? { hidden: ev.patch.hidden } : {}),
        ...(ev.patch.conditions !== undefined ? { conditions: ev.patch.conditions } : {}),
        ...(ev.patch.vision != null ? { vision: ev.patch.vision } : {}),
        ...(ev.patch.flags !== undefined ? { flags: ev.patch.flags } : {}),
      };
      if (ev.patch.actorId === null || (ev.patch.actorId === undefined && "actorId" in ev.patch)) {
        delete nextToken.actorId;
      }
      if (ev.patch.bars === null || (ev.patch.bars === undefined && "bars" in ev.patch)) {
        delete nextToken.bars;
      }
      if (ev.patch.vision === null || (ev.patch.vision === undefined && "vision" in ev.patch)) {
        delete nextToken.vision;
      }
      upsertToken(nextToken);
      return;
    }
    case "DragLockAcquired": {
      const next = new Map(locks.value);
      next.set(ev.tokenId, ev.ownerId);
      locks.value = next;
      return;
    }
    case "DragLockReleased": {
      if (!locks.value.has(ev.tokenId)) return;
      const next = new Map(locks.value);
      next.delete(ev.tokenId);
      locks.value = next;
      return;
    }
    case "TokenDeleted": {
      removeToken(ev.tokenId);
      const nextLocks = new Map(locks.value);
      nextLocks.delete(ev.tokenId);
      locks.value = nextLocks;
      if (focusedTokenId.value === ev.tokenId) focusedTokenId.value = null;
      if (selectedTokenIds.value.has(ev.tokenId)) {
        const nextSel = new Set(selectedTokenIds.value);
        nextSel.delete(ev.tokenId);
        selectedTokenIds.value = nextSel;
      }
      return;
    }
    case "CanvasPing": {
      lastCanvasPing.value = ev;
      return;
    }
    case "SceneCreated":
    case "SceneUpdated": {
      const systemWithFolder: SceneSystem = { ...ev.system, folder: ev.folder ?? ev.system.folder ?? null };
      const doc: Scene = {
        id: ev.sceneId,
        type: "Scene",
        name: ev.name || ev.sceneId,
        system: systemWithFolder,
        flags: {},
        ownership: {},
        // schemaVersion/migrationStatus are server-owned; the client receives
        // them via the full document fetch, not from socket events. Default to
        // safe values so the Document shape is satisfied.
        schemaVersion: 0,
        migrationStatus: "ok",
        _rev: ev._rev,
      };
      if (ev.img !== undefined) doc.img = ev.img;
      upsertScene(doc);
      return;
    }
    case "SceneDeleted": {
      removeScene(ev.sceneId);
      return;
    }
    case "FolderCreated":
    case "FolderUpdated": {
      upsertFolder({
        id: ev.folderId,
        type: "Folder",
        name: ev.name || ev.folderId,
        system: {
          ...(ev.scope !== undefined ? { scope: ev.scope } : {}),
          ...(ev.parent !== undefined ? { parent: ev.parent } : {}),
        },
        flags: {},
        ownership: {},
        schemaVersion: 0,
        migrationStatus: "ok",
        _rev: ev._rev,
      });
      return;
    }
    case "FolderDeleted": {
      removeFolder(ev.folderId);
      return;
    }
  }
}

export function resetScene(seed: Token[]): void {
  tokens.value = new Map(seed.map((t) => [t.id, t]));
  locks.value = new Map();
  selectedTokenIds.value = new Set();
  focusedTokenId.value = null;
}
