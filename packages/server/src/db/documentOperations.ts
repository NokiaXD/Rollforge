import type { Server as SocketIOServer } from "socket.io";
import type { Document, ChangeOrigin } from "@rollforge/protocol";
import type { HooksEngine } from "@rollforge/extension-api";
import type { DocumentStore } from "./documentStore";
import type { SceneState } from "../sync/sceneState";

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
    opts.io.to("world").emit("documentUpdated", { type: "DocumentUpdated", document: saved });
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
    opts.io.to("world").emit("documentUpdated", { type: "DocumentUpdated", document: updated });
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
): Promise<boolean> {
  const existing = opts.store.getById(id);
  if (!existing) return false;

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
          patch: { actorId: undefined, bars: undefined },
          _rev: token._rev,
        });
      }
    }
  }

  const deleted = opts.store.delete(id);
  if (!deleted) return false;

  if (opts.io) {
    opts.io.to("world").emit("documentDeleted", { type: "DocumentDeleted", id });
  }

  if (opts.hooks) {
    await opts.hooks.emit("documentDeleted", {
      doc: existing,
      changedBy: opts.changedBy,
    });
  }

  return true;
}
