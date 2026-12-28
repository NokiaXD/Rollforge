import type { Server as SocketIOServer } from "socket.io";
import { isGmRole, type Document, type ChangeOrigin, type CombatDoc, type CombatSystem, type CombatTurnPayload } from "@rollforge/protocol";
import type { HooksEngine } from "@rollforge/extension-api";
import type { DocumentStore } from "./documentStore";
import type { SceneState } from "../sync/sceneState";
import { effectiveOwnershipLevel, redactDocumentForLevel } from "../security/authorize";

export function emitDocumentEvent(
  io: SocketIOServer,
  kind: "created" | "updated" | "deleted",
  doc: Document<unknown>,
  existingBefore?: Document<unknown>,
  getParent?: (parentId: string) => Document<unknown> | null,
): void {
  const worldRoom = io.sockets.adapter.rooms.get("world");
  if (!worldRoom) return;

  for (const sid of worldRoom) {
    const sock = io.sockets.sockets.get(sid);
    if (!sock) continue;
    const userId = (sock.data.userId as string | undefined) ?? `user-${sock.id}`;
    const isGM = isGmRole(sock.data.role);
    const afterLevel = effectiveOwnershipLevel(userId, doc, isGM, getParent);

    if (kind === "deleted") {
      if (afterLevel !== "NONE") {
        sock.emit("event", { type: "DocumentDeleted", id: doc.id });
      }
      continue;
    }

    if (kind === "created") {
      const visible = redactDocumentForLevel(doc, afterLevel);
      if (visible) {
        sock.emit("event", { type: "DocumentCreated", document: visible });
      }
      continue;
    }

    // kind === "updated"
    const visible = redactDocumentForLevel(doc, afterLevel);
    if (visible) {
      sock.emit("event", { type: "DocumentUpdated", document: visible });
    } else if (existingBefore) {
      const beforeLevel = effectiveOwnershipLevel(userId, existingBefore, isGM, getParent);
      if (beforeLevel !== "NONE") {
        sock.emit("event", { type: "DocumentDeleted", id: doc.id });
      }
    }
  }
}

export interface DocumentOperationOpts {
  store: DocumentStore;
  sceneState?: SceneState | undefined;
  hooks?: HooksEngine | undefined;
  io?: SocketIOServer | undefined;
  changedBy: ChangeOrigin;
}

export async function saveDocumentWithHooks<TSystem = Record<string, unknown>>(
  docInput: Omit<Document<TSystem>, "_rev" | "schemaVersion" | "migrationStatus"> & {
    schemaVersion?: number;
    migrationStatus?: Document["migrationStatus"];
  },
  opts: DocumentOperationOpts,
): Promise<Document<TSystem>> {
  const saved = opts.store.save(docInput);

  if (opts.io) {
    emitDocumentEvent(opts.io, "created", saved, undefined, (pid) => opts.store.getById(pid));
  }

  if (opts.hooks) {
    await opts.hooks.emit("documentCreated", {
      doc: saved,
      changedBy: opts.changedBy,
    });
  }

  return saved;
}

export async function updateDocumentWithHooks<TSystem = Record<string, unknown>>(
  updatedDoc: Document<TSystem>,
  expectedRev: number,
  existingBefore: Document<TSystem>,
  opts: DocumentOperationOpts,
): Promise<Document<TSystem>> {
  const updated = opts.store.update(updatedDoc, expectedRev);

  if (opts.io) {
    emitDocumentEvent(opts.io, "updated", updated, existingBefore, (pid) => opts.store.getById(pid));
  }

  if (opts.hooks) {
    await opts.hooks.emit("documentUpdated", {
      before: existingBefore,
      after: updated,
      changedBy: opts.changedBy,
    });
  }

  return updated;
}

export async function deleteDocumentWithCascade(
  id: string,
  opts: DocumentOperationOpts,
  visited = new Set<string>(),
): Promise<boolean> {
  if (visited.has(id)) return false;
  visited.add(id);

  const existing = opts.store.getById(id);
  if (!existing) return false;

  const children = opts.store.getByParent(id);
  for (const child of children) {
    await deleteDocumentWithCascade(child.id, opts, visited);
  }

  // Unlink tokens in all scenes (active and inactive) when an actor is deleted.
  // Scene tokens are scene-specific entities and do NOT emit documentUpdated hooks.
  if (opts.sceneState) {
    const unlinkedTokens = opts.sceneState.unlinkActorTokens(id);
    if (opts.io && unlinkedTokens.length > 0) {
      for (const token of unlinkedTokens) {
        opts.io.to(`scene:${token.sceneId}`).emit("event", {
          type: "TokenUpdated",
          sceneId: token.sceneId,
          tokenId: token.id,
          patch: { actorId: null, bars: null },
          _rev: token._rev,
        });
      }
    }
  }

  const deleted = opts.store.delete(id);
  if (!deleted) return false;

  if (opts.io) {
    emitDocumentEvent(opts.io, "deleted", existing, undefined, (pid) => opts.store.getById(pid));
  }

  if (opts.hooks) {
    if (existing.type === "Combat") {
      const combatDoc = existing as CombatDoc;
      if ((combatDoc.system as CombatSystem | undefined)?.active) {
        const endPayload: CombatTurnPayload = {
          combat: combatDoc,
          combatant: null,
          round: combatDoc.system.round,
          turn: combatDoc.system.turn,
        };
        await opts.hooks.emit("onCombatEnd", endPayload);
      }
    }
    await opts.hooks.emit("documentDeleted", {
      doc: existing,
      changedBy: opts.changedBy,
    });
  }

  return true;
}
