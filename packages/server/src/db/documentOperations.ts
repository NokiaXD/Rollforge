import type { Server as SocketIOServer } from "socket.io";
import { isGmRole, type Document, type ChangeOrigin, type CombatDoc, type CombatSystem, type CombatTurnPayload } from "@rollforge/protocol";
import type { HooksEngine } from "@rollforge/extension-api";
import type { DocumentStore } from "./documentStore";
import type { SceneState } from "../sync/sceneState";
import { effectiveOwnershipLevel, redactDocumentForLevel } from "../security/authorize";
import { emitTokenUpdatedToScene, redactCombatDocForRecipient } from "../security/redaction";

export interface EmitDocumentEventOpts {
  sceneState?: SceneState | undefined;
  gateSceneActive?: boolean | undefined;
}

export function emitDocumentEvent(
  io: SocketIOServer,
  kind: "created" | "updated" | "deleted",
  doc: Document<unknown>,
  existingBefore?: Document<unknown>,
  getParent?: (parentId: string) => Document<unknown> | null,
  opts?: EmitDocumentEventOpts,
): void {
  const worldRoom = io.sockets.adapter.rooms.get("world");
  if (!worldRoom) return;

  const combatOpts = {
    activeSceneId: opts?.sceneState?.getActiveSceneId(),
    gateSceneActive: opts?.gateSceneActive,
    getToken: opts?.sceneState ? (tid: string) => opts.sceneState!.getToken(tid) ?? null : undefined,
    getDoc: getParent,
  };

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

    const project = (d: Document<unknown>): Document<unknown> | null => {
      if (d.type === "Combat") {
        return redactCombatDocForRecipient(d as CombatDoc, { userId, isGM }, combatOpts);
      }
      return redactDocumentForLevel(d, effectiveOwnershipLevel(userId, d, isGM, getParent));
    };

    if (kind === "created") {
      const visible = project(doc);
      if (visible) {
        sock.emit("event", { type: "DocumentCreated", document: visible });
      }
      continue;
    }

    // kind === "updated"
    const visible = project(doc);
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
  gateSceneActive?: boolean | undefined;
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
    emitDocumentEvent(opts.io, "created", saved, undefined, (pid) => opts.store.getById(pid), {
      sceneState: opts.sceneState,
      gateSceneActive: opts.gateSceneActive,
    });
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
    const getDoc = (pid: string) => opts.store.getById(pid);
    emitDocumentEvent(opts.io, "updated", updated, existingBefore, getDoc, {
      sceneState: opts.sceneState,
      gateSceneActive: opts.gateSceneActive,
    });

    // Hot re-projection: if an actor's ownership changed, re-project all linked tokens
    // so affected players immediately receive newly authorized or cleared fields.
    if (
      opts.sceneState &&
      JSON.stringify(existingBefore.ownership) !== JSON.stringify(updated.ownership)
    ) {
      const getPrevDoc = (pid: string) => (pid === updated.id ? existingBefore : opts.store.getById(pid));
      for (const scene of opts.sceneState.listScenes()) {
        for (const token of opts.sceneState.getSceneTokens(scene.id, true)) {
          if (token.actorId === updated.id) {
            emitTokenUpdatedToScene(opts.io, token, token, {}, { getDoc, getPrevDoc });
          }
        }
      }
    }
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
      const getDoc = (pid: string) => opts.store.getById(pid);
      for (const token of unlinkedTokens) {
        emitTokenUpdatedToScene(
          opts.io,
          { ...token, actorId: id },
          token,
          { actorId: null, bars: null },
          { getDoc },
        );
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
