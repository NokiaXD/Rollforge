import type { Server as SocketIOServer, Socket } from "socket.io";
import {
  isGmRole,
  type Combatant,
  type CombatDoc,
  type Document,
  type FolderCreatedEvent,
  type FolderDeletedEvent,
  type FolderUpdatedEvent,
  type OwnershipLevel,
  type SceneCreatedEvent,
  type SceneDrawing,
  type SceneNote,
  type SceneSystem,
  type SceneTemplate,
  type SceneUpdatedEvent,
  type TileRecord,
  type TokenRecord,
  type TokenUpdatedEvent,
} from "@rollforge/protocol";
import { effectiveOwnershipLevel, levelSatisfies, maxOwnershipLevel } from "./authorize";

export interface RecipientContext {
  userId: string;
  isGM: boolean;
}

export type DocLookup = (id: string) => Document<unknown> | null;

export const INTERNAL_SCENE_DOC_TYPES: ReadonlySet<string> = new Set([
  "Token",
  "Scene",
  "Folder",
  "Setting",
]);

export type TokenKeyPolicy =
  | "public"
  | "scoped_public"
  | "observer_plus"
  | "owner_plus"
  | "gm_only"
  | "deprecated";

export const TOKEN_KEY_POLICY = {
  id: "public",
  sceneId: "public",
  x: "public",
  y: "public",
  w: "public",
  h: "public",
  _rev: "public",
  name: "public",
  img: "public",
  rotation: "public",
  elevation: "public",
  flipX: "public",
  conditions: "public",
  aura: "public",
  locked: "public",
  disposition: "scoped_public",
  ownership: "scoped_public",
  actorId: "observer_plus",
  bars: "observer_plus",
  flags: "observer_plus",
  vision: "owner_plus",
  hidden: "gm_only",
  ownerId: "deprecated",
} as const satisfies Record<keyof TokenRecord, TokenKeyPolicy>;

export type SceneKeyPolicy = "public" | "filtered_collection";

export const SCENE_SYSTEM_KEY_POLICY = {
  width: "public",
  height: "public",
  background: "public",
  backgroundOffsetX: "public",
  backgroundOffsetY: "public",
  backgroundScale: "public",
  backgroundFit: "public",
  backgroundColor: "public",
  folder: "public",
  order: "public",
  grid: "public",
  diagonalRule: "public",
  cellLength: "public",
  units: "public",
  fog: "public",
  walls: "public",
  lights: "public",
  drawings: "filtered_collection",
  tiles: "filtered_collection",
  templates: "filtered_collection",
  notes: "filtered_collection",
} as const satisfies Record<keyof SceneSystem, SceneKeyPolicy>;

export type CombatantKeyPolicy = "public" | "observer_plus" | "gm_only";

export const COMBATANT_KEY_POLICY = {
  id: "public",
  name: "public",
  initiative: "public",
  tokenId: "public",
  img: "public",
  actorId: "observer_plus",
  flags: "observer_plus",
  hidden: "gm_only",
} as const satisfies Record<keyof Combatant, CombatantKeyPolicy>;

const PUBLIC_TOKEN_KEYS = (Object.keys(TOKEN_KEY_POLICY) as Array<keyof TokenRecord>).filter(
  (k) => TOKEN_KEY_POLICY[k] === "public",
);

const PUBLIC_SCENE_SYSTEM_KEYS = (
  Object.keys(SCENE_SYSTEM_KEY_POLICY) as Array<keyof SceneSystem>
).filter((k) => SCENE_SYSTEM_KEY_POLICY[k] === "public");

export function recipientFromSocket(socket: Socket): RecipientContext {
  const userId = (socket.data.userId as string | undefined) ?? `user-${socket.id}`;
  const isGM = isGmRole(socket.data.role);
  return { userId, isGM };
}

/**
 * Unified ownership resolver for Token ↔ Actor inheritance.
 * - GM always receives "OWNER".
 * - Explicit token override (`token.ownership[userId]`) wins directly.
 * - Otherwise returns max(token.ownership.default ?? "NONE", actor effective level).
 */
export function effectiveTokenOwnershipLevel(
  userId: string,
  token: Pick<TokenRecord, "ownership" | "actorId">,
  isGM: boolean,
  getDoc?: DocLookup,
): OwnershipLevel {
  if (isGM) return "OWNER";
  const direct = token.ownership?.[userId];
  if (direct !== undefined) return direct;
  const tokenDefault = token.ownership?.default ?? "NONE";
  if (!token.actorId || !getDoc) return tokenDefault;
  const actorDoc = getDoc(token.actorId);
  if (!actorDoc) return tokenDefault;
  const actorLevel = effectiveOwnershipLevel(userId, actorDoc, false, getDoc);
  return maxOwnershipLevel(tokenDefault, actorLevel);
}

function projectTokenOwnership(
  token: TokenRecord,
  userId: string,
  effectiveLevel: OwnershipLevel,
): TokenRecord["ownership"] {
  const result: TokenRecord["ownership"] = {};
  if (token.ownership?.default !== undefined) {
    result.default = token.ownership.default;
  }
  const direct = token.ownership?.[userId];
  if (direct !== undefined) {
    result[userId] = direct;
  } else if (effectiveLevel !== (token.ownership?.default ?? "NONE")) {
    result[userId] = effectiveLevel;
  }
  return result;
}

export function redactTokenForRecipient(
  token: TokenRecord,
  recipient: RecipientContext,
  getDoc?: DocLookup,
): TokenRecord | null {
  if (recipient.isGM) return token;
  if (token.hidden) return null;

  const level = effectiveTokenOwnershipLevel(recipient.userId, token, false, getDoc);
  const canObserve = levelSatisfies(level, "OBSERVER");
  const canOwn = levelSatisfies(level, "OWNER");

  const out: Record<string, unknown> = {};
  for (const key of PUBLIC_TOKEN_KEYS) {
    const val = token[key];
    if (val !== undefined) out[key] = val;
  }

  // Scoped public fields
  out.ownership = projectTokenOwnership(token, recipient.userId, level);
  if (token.disposition !== undefined && (token.disposition !== "secret" || canOwn)) {
    out.disposition = token.disposition;
  }

  // Observer+ fields
  if (canObserve) {
    if (token.actorId !== undefined) out.actorId = token.actorId;
    if (token.bars !== undefined) out.bars = token.bars;
    if (token.flags !== undefined) out.flags = token.flags;
  }

  // Owner+ fields
  if (canOwn && token.vision !== undefined) {
    out.vision = token.vision;
  }

  return out as unknown as TokenRecord;
}

export function redactTokenPatchForRecipient(
  prevToken: TokenRecord,
  nextToken: TokenRecord,
  rawPatch: TokenUpdatedEvent["patch"],
  recipient: RecipientContext,
  getDoc?: DocLookup,
  getPrevDoc?: DocLookup,
): TokenUpdatedEvent["patch"] {
  if (recipient.isGM) return rawPatch;

  const prevLevel = effectiveTokenOwnershipLevel(
    recipient.userId,
    prevToken,
    false,
    getPrevDoc ?? getDoc,
  );
  const nextLevel = effectiveTokenOwnershipLevel(recipient.userId, nextToken, false, getDoc);

  const wasObs = levelSatisfies(prevLevel, "OBSERVER");
  const nowObs = levelSatisfies(nextLevel, "OBSERVER");
  const wasOwn = levelSatisfies(prevLevel, "OWNER");
  const nowOwn = levelSatisfies(nextLevel, "OWNER");

  const out: Record<string, unknown> = {};
  const patchRec = rawPatch as Record<string, unknown>;

  // Copy public fields present in patch
  for (const key of PUBLIC_TOKEN_KEYS) {
    if (key in patchRec && patchRec[key] !== undefined) {
      out[key] = patchRec[key];
    }
  }

  // Scoped ownership projection whenever ownership changed or effective level changed
  if ("ownership" in patchRec || prevLevel !== nextLevel) {
    out.ownership = projectTokenOwnership(nextToken, recipient.userId, nextLevel);
  }

  // Scoped disposition
  if ("disposition" in patchRec && patchRec.disposition !== undefined) {
    if (patchRec.disposition === "secret" && !nowOwn) {
      out.disposition = null;
    } else {
      out.disposition = patchRec.disposition;
    }
  } else if (wasOwn && !nowOwn && nextToken.disposition === "secret") {
    out.disposition = null;
  } else if (!wasOwn && nowOwn && nextToken.disposition === "secret") {
    out.disposition = "secret";
  }

  // Observer+ fields
  if (nowObs) {
    for (const key of ["actorId", "bars", "flags"] as const) {
      if (key in patchRec) {
        out[key] = patchRec[key];
      } else if (!wasObs && nextToken[key] !== undefined) {
        out[key] = nextToken[key];
      }
    }
  } else if (wasObs && !nowObs) {
    // Downgrade from OBSERVER+ to < OBSERVER: clear restricted fields on client
    out.actorId = null;
    out.bars = null;
    out.vision = null;
    out.flags = {};
  }

  // Owner+ fields
  if (nowOwn) {
    if ("vision" in patchRec) {
      out.vision = patchRec.vision;
    } else if (!wasOwn && nextToken.vision !== undefined) {
      out.vision = nextToken.vision;
    }
  } else if (wasOwn && !nowOwn) {
    out.vision = null;
  }

  return out as TokenUpdatedEvent["patch"];
}

function projectTemplate(t: SceneTemplate): SceneTemplate {
  const out: SceneTemplate = {
    id: t.id,
    kind: t.kind,
    x: t.x,
    y: t.y,
    angle: t.angle,
    distance: t.distance,
    color: t.color,
  };
  if (t.width !== undefined) out.width = t.width;
  if (t.coneAngle !== undefined) out.coneAngle = t.coneAngle;
  if (t.authorId !== undefined) out.authorId = t.authorId;
  return out;
}

function projectNote(n: SceneNote): SceneNote {
  const out: SceneNote = {
    id: n.id,
    x: n.x,
    y: n.y,
  };
  if (n.journalId !== undefined) out.journalId = n.journalId;
  if (n.text !== undefined) out.text = n.text;
  if (n.icon !== undefined) out.icon = n.icon;
  if (n.color !== undefined) out.color = n.color;
  return out;
}

function projectDrawing(d: SceneDrawing): SceneDrawing {
  const copy = { ...d };
  delete copy.hidden;
  return copy;
}

function projectTile(t: TileRecord): TileRecord {
  const out: TileRecord = {
    id: t.id,
    x: t.x,
    y: t.y,
    w: t.w,
    h: t.h,
    img: t.img,
  };
  if (t.zIndex !== undefined) out.zIndex = t.zIndex;
  return out;
}

export function redactSceneSystemForRecipient(
  system: SceneSystem,
  isGM: boolean,
): SceneSystem {
  if (isGM) return system;

  const out: Record<string, unknown> = {};
  for (const key of PUBLIC_SCENE_SYSTEM_KEYS) {
    const val = system[key];
    if (val !== undefined) out[key] = val;
  }

  if (system.drawings !== undefined) {
    out.drawings = system.drawings.filter((d) => !d.hidden).map(projectDrawing);
  }
  if (system.tiles !== undefined) {
    out.tiles = system.tiles.filter((t) => !t.hidden).map(projectTile);
  }
  if (system.templates !== undefined) {
    out.templates = system.templates.filter((t) => !t.hidden).map(projectTemplate);
  }
  if (system.notes !== undefined) {
    out.notes = system.notes.filter((n) => !n.hidden).map(projectNote);
  }

  return out as unknown as SceneSystem;
}

export interface CombatRedactionOpts {
  activeSceneId?: string | undefined;
  gateSceneActive?: boolean | undefined;
  getToken?: ((tokenId: string) => Pick<TokenRecord, "ownership" | "actorId"> | null) | undefined;
  getDoc?: DocLookup | undefined;
}

export function redactCombatDocForRecipient(
  doc: CombatDoc,
  recipient: RecipientContext,
  opts: CombatRedactionOpts = {},
): CombatDoc | null {
  if (recipient.isGM) return doc;
  if (
    opts.gateSceneActive &&
    opts.activeSceneId !== undefined &&
    doc.system.sceneId !== opts.activeSceneId
  ) {
    return null;
  }

  const rawCombatants = doc.system.combatants ?? [];
  const activeRaw = rawCombatants[doc.system.turn] ?? null;
  const visibleRaw = rawCombatants.filter((c) => !c.hidden);

  let nextTurn: number;
  if (!activeRaw || visibleRaw.length === 0) {
    nextTurn = 0;
  } else if (activeRaw.hidden) {
    nextTurn = -1;
  } else {
    const idx = visibleRaw.findIndex((c) => c.id === activeRaw.id);
    nextTurn = idx >= 0 ? idx : 0;
  }

  const redactedCombatants: Combatant[] = visibleRaw.map((c) => {
    const out: Combatant = {
      id: c.id,
      name: c.name,
      initiative: c.initiative,
    };
    if (c.tokenId !== undefined) out.tokenId = c.tokenId;
    if (c.img !== undefined) out.img = c.img;

    let level: OwnershipLevel = "NONE";
    if (c.tokenId && opts.getToken) {
      const tok = opts.getToken(c.tokenId);
      if (tok) {
        level = effectiveTokenOwnershipLevel(recipient.userId, tok, false, opts.getDoc);
      }
    }
    if (level === "NONE" && c.actorId && opts.getDoc) {
      const actor = opts.getDoc(c.actorId);
      if (actor) {
        level = effectiveOwnershipLevel(recipient.userId, actor, false, opts.getDoc);
      }
    }

    if (levelSatisfies(level, "OBSERVER")) {
      if (c.actorId !== undefined) out.actorId = c.actorId;
      if (c.flags !== undefined) out.flags = c.flags;
    }

    return out;
  });

  return {
    ...doc,
    system: {
      ...doc.system,
      turn: nextTurn,
      combatants: redactedCombatants,
    },
  };
}

// ---------------------------------------------------------------------------
// Centralized real-time emission helpers (single boundary audited by lint test)
// ---------------------------------------------------------------------------

export function emitTokenCreatedToScene(
  io: SocketIOServer,
  sceneId: string,
  token: TokenRecord,
  opts?: { getDoc?: DocLookup | undefined; gmOnly?: boolean | undefined; skipGm?: boolean | undefined },
): void {
  if (!io.sockets?.adapter) {
    io.to(`scene:${sceneId}`).emit("tokenCreated", token);
    return;
  }
  const room = io.sockets.adapter.rooms.get(`scene:${sceneId}`);
  if (!room) return;
  for (const sid of room) {
    const sock = io.sockets.sockets.get(sid);
    if (!sock) continue;
    const recipient = recipientFromSocket(sock);
    if (opts?.gmOnly && !recipient.isGM) continue;
    if (opts?.skipGm && recipient.isGM) continue;
    const payload = redactTokenForRecipient(token, recipient, opts?.getDoc);
    if (payload) {
      sock.emit("tokenCreated", payload);
    }
  }
}

export function emitTokenUpdatedToScene(
  io: SocketIOServer,
  prevToken: TokenRecord,
  nextToken: TokenRecord,
  rawPatch: TokenUpdatedEvent["patch"],
  opts?: {
    getDoc?: DocLookup | undefined;
    getPrevDoc?: DocLookup | undefined;
    gmOnly?: boolean | undefined;
    skipGm?: boolean | undefined;
  },
): void {
  const sceneId = nextToken.sceneId;
  if (!io.sockets?.adapter) {
    const ev: TokenUpdatedEvent = {
      type: "TokenUpdated",
      sceneId,
      tokenId: nextToken.id,
      patch: rawPatch,
      _rev: nextToken._rev,
    };
    io.to(`scene:${sceneId}`).emit("event", ev);
    return;
  }
  const room = io.sockets.adapter.rooms.get(`scene:${sceneId}`);
  if (!room) return;
  const nowHidden = Boolean(nextToken.hidden);

  for (const sid of room) {
    const sock = io.sockets.sockets.get(sid);
    if (!sock) continue;
    const recipient = recipientFromSocket(sock);
    if (opts?.gmOnly && !recipient.isGM) continue;
    if (opts?.skipGm && recipient.isGM) continue;
    if (nowHidden && !recipient.isGM) continue;

    const patch = redactTokenPatchForRecipient(
      prevToken,
      nextToken,
      rawPatch,
      recipient,
      opts?.getDoc,
      opts?.getPrevDoc,
    );
    const ev: TokenUpdatedEvent = {
      type: "TokenUpdated",
      sceneId,
      tokenId: nextToken.id,
      patch,
      _rev: nextToken._rev,
    };
    sock.emit("event", ev);
  }
}

export function emitSceneEventToWorld(
  io: SocketIOServer,
  ev: SceneCreatedEvent | SceneUpdatedEvent,
  opts?: { activeSceneId?: string | undefined; gateSceneActive?: boolean | undefined },
): void {
  if (!io.sockets?.adapter) {
    io.to("world").emit("event", ev);
    return;
  }
  const worldRoom = io.sockets.adapter.rooms.get("world");
  if (!worldRoom) {
    // Fallback for test setups that didn't join "world"
    for (const sock of io.sockets.sockets.values()) {
      const recipient = recipientFromSocket(sock);
      if (!recipient.isGM && opts?.gateSceneActive && ev.sceneId !== opts.activeSceneId) continue;
      sock.emit("event", {
        ...ev,
        system: redactSceneSystemForRecipient(ev.system, recipient.isGM),
      });
    }
    return;
  }

  const playerEv: SceneCreatedEvent | SceneUpdatedEvent = {
    ...ev,
    system: redactSceneSystemForRecipient(ev.system, false),
  };

  for (const sid of worldRoom) {
    const sock = io.sockets.sockets.get(sid);
    if (!sock) continue;
    const recipient = recipientFromSocket(sock);
    if (recipient.isGM) {
      sock.emit("event", ev);
    } else {
      if (opts?.gateSceneActive && ev.sceneId !== opts.activeSceneId) continue;
      sock.emit("event", playerEv);
    }
  }
}

export function emitFolderEventToWorld(
  io: SocketIOServer,
  ev: FolderCreatedEvent | FolderUpdatedEvent | FolderDeletedEvent,
  opts?: { scope?: string | undefined; gateSceneActive?: boolean | undefined },
): void {
  if (!io.sockets?.adapter) {
    io.to("world").emit("event", ev);
    return;
  }
  const gmOnly = Boolean(opts?.gateSceneActive && opts?.scope === "Scene");
  const worldRoom = io.sockets.adapter.rooms.get("world");
  if (!worldRoom) {
    for (const sock of io.sockets.sockets.values()) {
      if (gmOnly && !isGmRole(sock.data.role)) continue;
      sock.emit("event", ev);
    }
    return;
  }

  for (const sid of worldRoom) {
    const sock = io.sockets.sockets.get(sid);
    if (!sock) continue;
    if (gmOnly && !isGmRole(sock.data.role)) continue;
    sock.emit("event", ev);
  }
}
