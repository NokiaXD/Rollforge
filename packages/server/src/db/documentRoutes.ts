import { Router, type Request, type Response } from "express";
import { randomUUID } from "node:crypto";
import type { Server as SocketIOServer } from "socket.io";
import { isGmRole, type Document } from "@rollforge/protocol";
import type { DocumentStore } from "./documentStore";
import { requireAuth, requireGm } from "../auth/middleware";
import type { ExtensionManager } from "../extensions/manager";
import { isExtensionReady, isMigrationUnblocked, isReadOnlyType } from "./documentsGate";
import { effectiveOwnershipLevel, redactDocumentForLevel, canEditOwnership } from "../security/authorize";
import { INTERNAL_SCENE_DOC_TYPES, redactCombatDocForRecipient } from "../security/redaction";
import { FORBIDDEN_KEYS } from "../security/inputGuard";
import type { CombatDoc } from "@rollforge/protocol";

//  tiny path setter; arrays inferred from numeric segments.
export function setInPath(target: Record<string, unknown>, path: string, value: unknown): void {
  const parts = path.split(".");
  if (parts.some((k) => FORBIDDEN_KEYS.has(k))) return;
  let cur: Record<string, unknown> | unknown[] = target;
  for (let i = 0; i < parts.length - 1; i++) {
    const key = parts[i]!;
    const nextKey = parts[i + 1]!;
    const child = (cur as any)[key];
    if (child === null || child === undefined || typeof child !== "object") {
      const fresh = /^\d+$/.test(nextKey) ? [] : {};
      (cur as any)[key] = fresh;
    }
    cur = (cur as any)[key];
  }
  (cur as Record<string, unknown>)[parts[parts.length - 1]!] = value;
}

import type { HooksEngine } from "@rollforge/extension-api";
import type { SceneState } from "../sync/sceneState";
import {
  saveDocumentWithHooks,
  updateDocumentWithHooks,
  deleteDocumentWithCascade,
  emitDocumentEvent,
} from "./documentOperations";

export interface DocumentRoutesOpts {
  store: DocumentStore | null;
  io: SocketIOServer;
  extensionManager?: ExtensionManager;
  sceneState?: SceneState;
  hooks?: HooksEngine | undefined;
  gateSceneActive?: boolean | undefined;
}

export function createDocumentRouter(opts: DocumentRoutesOpts): Router {
  const router = Router();

  router.get("/", requireAuth, (req: Request, res: Response) => {
    if (!opts.store) return res.status(503).json({ error: "store-unavailable" });
    const type = typeof req.query.type === "string" && req.query.type ? req.query.type : null;
    const parentId =
      typeof req.query.parentId === "string" && req.query.parentId ? req.query.parentId : null;
    const rawList = parentId
      ? opts.store.getByParent(parentId, type ?? undefined)
      : type
        ? opts.store.getByType(type)
        : [];
    const userId = req.user?.sub ?? "";
    const isGM = isGmRole(req.user?.role);
    if (!isGM && type && INTERNAL_SCENE_DOC_TYPES.has(type)) {
      return res.status(403).json({ error: "forbidden" });
    }
    const getParent = (pid: string) => opts.store?.getById(pid) ?? null;
    const combatOpts = {
      activeSceneId: opts.sceneState?.getActiveSceneId(),
      gateSceneActive: opts.gateSceneActive,
      getToken: opts.sceneState ? (tid: string) => opts.sceneState!.getToken(tid) ?? null : undefined,
      getDoc: getParent,
    };
    const visible = rawList
      .filter((doc) => isGM || !INTERNAL_SCENE_DOC_TYPES.has(doc.type))
      .map((doc) => {
        if (doc.type === "Combat") {
          return redactCombatDocForRecipient(doc as CombatDoc, { userId, isGM }, combatOpts);
        }
        const level = effectiveOwnershipLevel(userId, doc, isGM, getParent);
        return redactDocumentForLevel(doc, level);
      })
      .filter((d): d is Document => d !== null);
    res.json(visible);
  });

  router.get("/:id", requireAuth, async (req: Request, res: Response) => {
    if (!opts.store) return res.status(503).json({ error: "store-unavailable" });
    const id = req.params.id ?? "";
    // Lazy migration on read (§12): compendium entries are migrated the
    // first time someone looks at them, not at extension activation. A
    // failed chain does NOT fail the read — Paso 15 fixes that the document
    // gets migration_status='blocked' + a snapshot and the extension stays
    // Active; the reader sees the partially-migrated document with that flag
    // and writes against it stay blocked by the 409 gate in PATCH.
    const doc = opts.extensionManager
      ? await opts.extensionManager.migrateIfStale(id)
      : opts.store.getById(id);
    if (!doc) return res.status(404).json({ error: "not-found" });
    const userId = req.user?.sub ?? "";
    const isGM = isGmRole(req.user?.role);
    if (!isGM && INTERNAL_SCENE_DOC_TYPES.has(doc.type)) {
      return res.status(403).json({ error: "forbidden" });
    }
    const getParent = (pid: string) => opts.store?.getById(pid) ?? null;
    if (doc.type === "Combat") {
      const visibleCombat = redactCombatDocForRecipient(
        doc as CombatDoc,
        { userId, isGM },
        {
          activeSceneId: opts.sceneState?.getActiveSceneId(),
          gateSceneActive: opts.gateSceneActive,
          getToken: opts.sceneState ? (tid: string) => opts.sceneState!.getToken(tid) ?? null : undefined,
          getDoc: getParent,
        },
      );
      if (!visibleCombat) return res.status(403).json({ error: "forbidden" });
      res.json(visibleCombat);
      return;
    }
    const level = effectiveOwnershipLevel(userId, doc, isGM, getParent);
    const visible = redactDocumentForLevel(doc, level);
    if (!visible) return res.status(403).json({ error: "forbidden" });
    res.json(visible);
  });

  router.post("/", requireAuth, async (req: Request, res: Response) => {
    if (!opts.store) return res.status(503).json({ error: "store-unavailable" });
    const input = req.body as Partial<Document> | undefined;
    const userId = req.user?.sub ?? "";
    const isGM = isGmRole(req.user?.role);

    //  A client must never be able to name the schemaVersion of a document
    //  it creates. save() resolves `input.schemaVersion ?? resolver(type)`,
    //  so a "schemaVersion": 99 in the body would ride straight through the
    //  spread below and claim a document is already migrated when it isn't
    //  (skipping every future chain), or force it backwards (so the next
    //  lazy read re-runs a chain that doesn't need to run). Destructure the
    //  key away ONCE, before the create/import fork, so neither branch can
    //  inherit it by accident. The import branch then sets it explicitly
    //  from the source document.
    const { schemaVersion: _clientVersion, ...fields } = (input ?? {}) as Partial<Document> & {
      sourceId?: string;
    };

    if (fields.parentId !== undefined) {
      if (typeof fields.parentId !== "string" || !/^[a-zA-Z0-9_-]{1,128}$/.test(fields.parentId)) {
        return res.status(400).json({ error: "bad-request" });
      }
      const parent = opts.store.getById(fields.parentId);
      if (!parent) return res.status(404).json({ error: "parent-not-found" });
      const parentLevel = effectiveOwnershipLevel(
        userId,
        parent,
        isGM,
        (pid) => opts.store?.getById(pid) ?? null,
      );
      if (parentLevel !== "OWNER") {
        return res.status(403).json({ error: "forbidden" });
      }
    } else if (!isGM) {
      return res.status(403).json({ error: "forbidden" });
    }

    // ---- import: copy an existing document into a new id/type -----------
    // The client sends { id, type, sourceId, name?, ownership?, parentId? } and NO
    // system. The host resolves the source, migrates it if stale, and only
    // then copies it — so an import can never carry a half-migrated system,
    // regardless of what the client believes it is holding.
    if (typeof fields.sourceId === "string") {
      if (!isGM && !fields.parentId) {
        return res.status(403).json({ error: "forbidden" });
      }
      if (!opts.extensionManager) {
        return res.status(503).json({ error: "extension-not-ready", type: fields.type });
      }
      const source = await opts.extensionManager.migrateIfStale(fields.sourceId);
      if (!source) return res.status(404).json({ error: "not-found" });
      if (source.migrationStatus === "blocked") {
        return res.status(409).json({ error: "migration-blocked", id: source.id });
      }
      if (
        typeof fields.id !== "string" ||
        typeof fields.type !== "string" ||
        !/^[a-zA-Z0-9_-]{1,128}$/.test(fields.id)
      ) {
        return res.status(400).json({ error: "bad-request" });
      }
      // §12: a document whose version is NEWER than the target type knows is
      // never interpreted. The source is already at its own type's target, so
      // this only triggers when the pack's type has moved ahead of the
      // campaign type — there is no up-migration path from "too new".
      const target = opts.extensionManager.currentSchemaVersion(fields.type);
      if (target !== undefined && source.schemaVersion > target) {
        return res.status(409).json({
          error: "schema-too-new",
          source: source.schemaVersion,
          target,
        });
      }
      if (!opts.extensionManager.isTypeReady(fields.type)) {
        return res.status(503).json({ error: "extension-not-ready", type: fields.type });
      }
      // Importing INTO a compendium type would just produce another
      // read-only pack entry; the source is the only thing that should be
      // there.
      if (isReadOnlyType(opts.extensionManager, fields.type)) {
        return res.status(403).json({ error: "read-only", type: fields.type });
      }
      try {
        // Born at the SOURCE's version (that is the version the content
        // actually is), then walked up to the target's current version by
        // the target's own chain below.
        const { sourceId: _discardSource, ...docFields } = fields;
        const doc = opts.store.save({
          ...docFields,
          id: fields.id,
          type: fields.type,
          name: fields.name ?? source.name,
          system: source.system,
          flags: source.flags,
          ownership: fields.ownership ?? (fields.parentId ? {} : { default: "LIMITED" }),
          schemaVersion: source.schemaVersion,
        } as Omit<Document, "_rev">);
        const final =
          (await opts.extensionManager.migrateIfStale(doc.id)) ?? doc;
        const getParent = (pid: string) => opts.store?.getById(pid) ?? null;
        emitDocumentEvent(opts.io, "created", final, undefined, getParent);

        // When cloning a top-level document (no parentId), also clone its children in cascade.
        if (!fields.parentId) {
          const cloneChildren = async (srcParentId: string, dstParentId: string): Promise<void> => {
            const children = opts.store!.getByParent(srcParentId);
            for (const child of children) {
              const migratedChild = (await opts.extensionManager!.migrateIfStale(child.id)) ?? child;
              const rawId = `${dstParentId}-${migratedChild.id}`.slice(0, 128);
              const childId = opts.store!.getById(rawId)
                ? `${dstParentId.slice(0, 80)}-${randomUUID().slice(0, 12)}`
                : rawId;
              const savedChild = opts.store!.save({
                id: childId,
                type: migratedChild.type,
                name: migratedChild.name,
                ...(migratedChild.img !== undefined ? { img: migratedChild.img } : {}),
                parentId: dstParentId,
                system: structuredClone(migratedChild.system),
                flags: structuredClone(migratedChild.flags),
                ownership: structuredClone(migratedChild.ownership),
                schemaVersion: migratedChild.schemaVersion,
              });
              const finalChild =
                (await opts.extensionManager!.migrateIfStale(savedChild.id)) ?? savedChild;
              emitDocumentEvent(opts.io, "created", finalChild, undefined, getParent);
              await cloneChildren(migratedChild.id, finalChild.id);
            }
          };
          await cloneChildren(source.id, final.id);
        }

        res.status(201).json(final);
      } catch {
        res.status(409).json({ error: "id-exists" });
      }
      return;
    }

    // ---- normal create -------------------------------------------------
    const hasSystem =
      input !== undefined &&
      input.system !== undefined &&
      typeof input.system === "object" &&
      input.system !== null;
    if (
      !input ||
      typeof input.id !== "string" ||
      typeof input.type !== "string" ||
      typeof input.name !== "string" ||
      (input.system !== undefined && !hasSystem)
    ) {
      return res.status(400).json({ error: "bad-request" });
    }
    // Validate id format: only safe characters, no path segments or control
    // chars. SQLite parameterized queries are not at risk, but a path-like id
    // could break future code that uses the id in a file path or URL segment.
    if (!/^[a-zA-Z0-9_-]{1,128}$/.test(input.id)) {
      return res.status(400).json({ error: "bad-request", detail: "id must match [a-zA-Z0-9_-]{1,128}" });
    }
    if (opts.extensionManager) {
      if (isReadOnlyType(opts.extensionManager, input.type)) {
        return res.status(403).json({ error: "read-only", type: input.type });
      }
      if (!isExtensionReady(opts.extensionManager, input.type)) {
        return res.status(503).json({ error: "extension-not-ready", type: input.type });
      }
    }
    try {
      const creator = !hasSystem
        ? opts.extensionManager?.getDocumentCreator(input.type)
        : undefined;
      if (creator) {
        const created = await creator({
          id: input.id,
          type: input.type,
          name: input.name,
          ...(typeof fields.img === "string" ? { img: fields.img } : {}),
          ...(typeof fields.parentId === "string" ? { parentId: fields.parentId } : {}),
          ...(fields.ownership !== undefined ? { ownership: fields.ownership } : {}),
          userId,
          isGM,
        });
        res.status(201).json(created);
        return;
      }
      const changedBy = { kind: "user" as const, userId: req.user?.sub ?? "unknown" };
      const doc = await saveDocumentWithHooks(
        {
          ...fields,
          system: hasSystem ? fields.system : {},
          flags: fields.flags && typeof fields.flags === "object" ? fields.flags : {},
          ownership:
            fields.ownership && typeof fields.ownership === "object"
              ? fields.ownership
              : { default: "OBSERVER", [userId]: "OWNER" },
        } as Omit<Document, "_rev">,
        {
          store: opts.store,
          io: opts.io,
          hooks: opts.hooks ?? opts.extensionManager?.hooks,
          changedBy,
        },
      );
      res.status(201).json(doc);
    } catch {
      res.status(409).json({ error: "id-exists" });
    }
  });

  router.patch("/:id", requireAuth, async (req: Request, res: Response) => {
    if (!opts.store) return res.status(503).json({ error: "store-unavailable" });
    const id = req.params.id ?? "";
    const existing = opts.store.getById(id);
    if (!existing) return res.status(404).json({ error: "not-found" });
    const username = req.user?.sub ?? "";
    const isGM = isGmRole(req.user?.role);
    const level = effectiveOwnershipLevel(
      username,
      existing,
      isGM,
      (pid) => opts.store?.getById(pid) ?? null,
    );
    if (level !== "OWNER") return res.status(403).json({ error: "forbidden" });
    const compendiumUnlocked =
      isGM && req.headers["x-rollforge-compendium-unlock"] === "true";
    if (
      opts.extensionManager &&
      isReadOnlyType(opts.extensionManager, existing.type) &&
      !compendiumUnlocked
    ) {
      return res.status(403).json({ error: "read-only", type: existing.type });
    }
    if (
      opts.extensionManager &&
      !isExtensionReady(opts.extensionManager, existing.type)
    ) {
      return res.status(503).json({ error: "extension-not-ready", type: existing.type });
    }
    if (!isMigrationUnblocked(opts.store, id)) {
      return res.status(409).json({ error: "migration-blocked", id });
    }
    const rawBody = (req.body ?? {}) as Record<string, unknown>;
    let expectedRev: number | null = null;
    const ifMatch = req.headers["if-match"];
    if (typeof ifMatch === "string") {
      const cleaned = ifMatch.trim().replace(/^"|"$/g, "");
      if (/^\d+$/.test(cleaned)) expectedRev = Number(cleaned);
    }
    const patches: Record<string, unknown> = { ...rawBody };
    if (typeof patches._expectedRev === "number" && Number.isInteger(patches._expectedRev)) {
      if (expectedRev === null) expectedRev = patches._expectedRev;
      delete patches._expectedRev;
    } else if ("_expectedRev" in patches) {
      delete patches._expectedRev;
    }
    if (expectedRev !== null && expectedRev !== existing._rev) {
      return res.status(409).json({
        error: "stale-rev",
        currentRev: existing._rev,
        current: redactDocumentForLevel(existing, level),
      });
    }
    if (
      !canEditOwnership(isGM) &&
      Object.keys(patches).some((k) => k === "ownership" || k.startsWith("ownership."))
    ) {
      return res.status(403).json({ error: "forbidden" });
    }
    const draft = JSON.parse(JSON.stringify(existing)) as Document;
    for (const [path, value] of Object.entries(patches)) {
      setInPath(draft as unknown as Record<string, unknown>, path, value);
    }
    try {
      const changedBy = { kind: "user" as const, userId: req.user?.sub ?? "unknown" };
      const updated = await updateDocumentWithHooks(draft, existing._rev, existing, {
        store: opts.store,
        sceneState: opts.sceneState,
        io: opts.io,
        hooks: opts.hooks ?? opts.extensionManager?.hooks,
        changedBy,
        gateSceneActive: opts.gateSceneActive,
      });
      res.json(updated);
    } catch {
      res.status(409).json({ error: "stale-rev" });
    }
  });

  //  GM-only and deliberately un-ownership-aware: deleting a document is a GM
  //  operation, an OWNER player edits but never destroys.
  router.delete("/:id", requireAuth, requireGm, async (req: Request, res: Response) => {
    if (!opts.store) return res.status(503).json({ error: "store-unavailable" });
    const id = req.params.id ?? "";
    const existing = opts.store.getById(id);
    if (!existing) return res.status(404).json({ error: "not-found" });
    const compendiumUnlocked = req.headers["x-rollforge-compendium-unlock"] === "true";
    if (
      opts.extensionManager &&
      isReadOnlyType(opts.extensionManager, existing.type) &&
      !compendiumUnlocked
    ) {
      return res.status(403).json({ error: "read-only", type: existing.type });
    }
    const changedBy = { kind: "user" as const, userId: req.user?.sub ?? "unknown" };
    const deleted = await deleteDocumentWithCascade(id, {
      store: opts.store,
      sceneState: opts.sceneState,
      io: opts.io,
      hooks: opts.hooks ?? opts.extensionManager?.hooks,
      changedBy,
    });
    if (!deleted) return res.status(404).json({ error: "not-found" });
    res.status(204).end();
  });

  return router;
}