import type { Document, Folder, FolderSystem, OwnershipLevel, SceneSystem, TokenAura, TokenBar, TokenDisposition, TokenRecord, TokenVision } from "@rollforge/protocol";
import type { DocumentStore } from "../db/documentStore";

export type TokenOwnership = Record<string, OwnershipLevel> & { default?: OwnershipLevel };

export interface TokenSystem {
  sceneId: string;
  x: number;
  y: number;
  w: number;
  h: number;
  actorId?: string;
  name?: string;
  bars?: TokenBar[];
  bar1?: TokenBar;
  hidden?: boolean;
  conditions?: string[];
  vision?: TokenVision;
  rotation?: number;
  elevation?: number;
  disposition?: TokenDisposition;
  aura?: TokenAura;
  locked?: boolean;
  flipX?: boolean;
}

export type { TokenRecord };

export interface DragLock {
  ownerId: string;
  expiresAt: number;
}

const DEFAULT_LOCK_TTL_MS = 5000;
const MAX_TARGETS_PER_USER = 32;

export type SceneDoc = Document<SceneSystem>;
export type FolderDoc = Document<FolderSystem>;

export const ACTIVE_SCENE_DOC_ID = "active-scene";

export interface ActiveSceneSystem {
  sceneId: string;
}
export type ActiveSceneDoc = Document<ActiveSceneSystem>;

function defaultSceneSystem(): SceneSystem {
  return {
    width: 25000,
    height: 25000,
    background: null,
    grid: { size: 50, color: 0x2c313a, type: "square" },
    cellLength: 5,
    units: "ft",
  };
}

export interface SceneStateOpts {
  store?: DocumentStore | undefined;
}

export class SceneState {
  private tokens = new Map<string, TokenRecord>();
  private locks = new Map<string, DragLock>();
  private targets = new Map<string, Map<string, Set<string>>>();
  private scenes = new Map<string, SceneDoc>();
  private folders = new Map<string, FolderDoc>();
  private readonly store: DocumentStore | undefined;
  private activeSceneId: string = "default";

  constructor(opts: SceneStateOpts = {}) {
    this.store = opts.store;
    if (this.store) this.hydrate();
    this.ensureDefaultScene();
  }

  reloadFromStore(): void {
    this.tokens.clear();
    this.locks.clear();
    this.targets.clear();
    this.scenes.clear();
    this.folders.clear();
    this.activeSceneId = "default";
    if (this.store) this.hydrate();
    this.ensureDefaultScene();
  }

  getActiveSceneId(): string {
    return this.activeSceneId;
  }

  setActiveSceneId(id: string): void {
    if (typeof id === "string" && id.length > 0) {
      this.activeSceneId = id;
      this.persistActiveScene(id);
    }
  }

  getScene(id: string): SceneDoc | undefined {
    return this.scenes.get(id);
  }

  listScenes(): SceneDoc[] {
    return [...this.scenes.values()];
  }

  private hydrate(): void {
    if (!this.store) return;
    for (const doc of this.store.getByType<TokenSystem>("Token")) {
      this.tokens.set(doc.id, {
        id: doc.id,
        sceneId: doc.system.sceneId,
        x: doc.system.x,
        y: doc.system.y,
        w: doc.system.w,
        h: doc.system.h,
        ownership: doc.ownership,
        _rev: doc._rev,
        ...(doc.name && doc.name !== doc.id ? { name: doc.name } : {}),
        ...(doc.img !== undefined ? { img: doc.img } : {}),
        ...(doc.system.actorId !== undefined ? { actorId: doc.system.actorId } : {}),
        ...(doc.system.bars !== undefined
          ? { bars: doc.system.bars }
          : doc.system.bar1 !== undefined
          ? { bars: [doc.system.bar1] }
          : {}),
        ...(doc.system.hidden !== undefined ? { hidden: doc.system.hidden } : {}),
        ...(doc.system.conditions !== undefined ? { conditions: doc.system.conditions } : {}),
        ...(doc.system.vision !== undefined ? { vision: doc.system.vision } : {}),
        ...(doc.system.rotation !== undefined ? { rotation: doc.system.rotation } : {}),
        ...(doc.system.elevation !== undefined ? { elevation: doc.system.elevation } : {}),
        ...(doc.system.disposition !== undefined ? { disposition: doc.system.disposition } : {}),
        ...(doc.system.aura !== undefined && doc.system.aura !== null ? { aura: doc.system.aura } : {}),
        ...(doc.system.locked !== undefined ? { locked: doc.system.locked } : {}),
        ...(doc.system.flipX !== undefined ? { flipX: doc.system.flipX } : {}),
        ...(doc.flags && Object.keys(doc.flags).length > 0 ? { flags: doc.flags } : {}),
      });
    }
    for (const doc of this.store.getByType<SceneSystem>("Scene")) {
      this.scenes.set(doc.id, doc);
    }
    for (const doc of this.store.getByType<FolderSystem>("Folder")) {
      this.folders.set(doc.id, doc);
    }
    const activeDoc = this.store.getById<ActiveSceneSystem>(ACTIVE_SCENE_DOC_ID);
    if (activeDoc && typeof activeDoc.system?.sceneId === "string") {
      this.activeSceneId = activeDoc.system.sceneId;
    }
  }

  private ensureDefaultScene(): void {
    if (!this.scenes.has("default")) {
      const doc = this.makeSceneDoc("default", "Default", defaultSceneSystem());
      this.scenes.set("default", doc);
      this.store?.save(doc);
    }
    if (!this.scenes.has(this.activeSceneId)) {
      this.activeSceneId = "default";
      this.persistActiveScene("default");
    }
  }

  createScene(sceneId: string, name: string, system: SceneSystem, img?: string | null, folder?: string | null): SceneDoc {
    if (this.scenes.has(sceneId)) throw new Error(`scene ${sceneId} already exists`);
    const doc = this.makeSceneDoc(sceneId, name, system, img, folder);
    this.scenes.set(sceneId, doc);
    this.store?.save(doc);
    return doc;
  }

  updateScene(sceneId: string, name: string, system: SceneSystem, img?: string | null, folder?: string | null): SceneDoc | null {
    const existing = this.scenes.get(sceneId);
    if (!existing) return null;
    existing.name = name || sceneId;
    existing.system = { ...system, folder: folder ?? system.folder ?? null };
    if (img !== undefined) {
      if (img === null) delete existing.img;
      else existing.img = img;
    }
    existing._rev += 1;
    if (this.store) this.store.update(existing, existing._rev - 1);
    return existing;
  }

  deleteScene(sceneId: string): boolean {
    const existing = this.scenes.get(sceneId);
    if (!existing) return false;
    this.scenes.delete(sceneId);
    this.store?.delete(sceneId);
    if (this.activeSceneId === sceneId) {
      this.setActiveSceneId("default");
    }
    return true;
  }

  //  order is a midpoint between its neighbours, never index*1000: reordering used to
  //  assign a colliding order to the moved scene and it snapped back on the next reload.
  //   gaps halve on every insert; re-number the list when one hits 0.
  moveScene(sceneId: string, folder: string | null, index: number): SceneDoc | null {
    const scene = this.scenes.get(sceneId);
    if (!scene) return null;
    if (folder !== null && !this.folders.has(folder)) return null;
    if (!Number.isFinite(index) || index < 0) return null;
    // index is relative to the destination list *without* the moving scene
    const list = this.listScenes()
      .filter((s) => (s.system.folder ?? null) === folder && s.id !== sceneId)
      .sort((a, b) => (a.system.order ?? 0) - (b.system.order ?? 0) || a.id.localeCompare(b.id));
    const at = Math.min(Math.trunc(index), list.length);
    const prev = at > 0 ? list[at - 1]?.system.order ?? 0 : null;
    const next = at < list.length ? list[at]?.system.order ?? 0 : null;
    const lo = prev ?? (next ?? 0) - 1000;
    const hi = next ?? lo + 1000;
    scene.system.folder = folder;
    scene.system.order = at < list.length ? Math.floor((lo + hi) / 2) : hi;
    scene._rev += 1;
    if (this.store) this.store.update(scene, scene._rev - 1);
    return scene;
  }

  getFolder(id: string): FolderDoc | undefined {
    return this.folders.get(id);
  }

  listFolders(): FolderDoc[] {
    return [...this.folders.values()];
  }

  createFolder(folderId: string, name: string, scope?: string, parent?: string | null): FolderDoc {
    if (this.folders.has(folderId)) throw new Error(`folder ${folderId} already exists`);
    const system: FolderDoc["system"] = {};
    if (scope !== undefined) system.scope = scope;
    if (parent !== undefined) system.parent = parent;
    const doc: FolderDoc = {
      id: folderId,
      type: "Folder",
      name: name || folderId,
      system,
      flags: {},
      ownership: { default: "LIMITED" },
      schemaVersion: 0,
      migrationStatus: "ok",
      _rev: 0,
    };
    this.folders.set(folderId, doc);
    this.store?.save(doc);
    return doc;
  }

  updateFolder(folderId: string, name: string, scope?: string, parent?: string | null): FolderDoc | null {
    const existing = this.folders.get(folderId);
    if (!existing) return null;
    existing.name = name || folderId;
    if (scope !== undefined) existing.system.scope = scope;
    if (parent !== undefined) existing.system.parent = parent;
    existing._rev += 1;
    if (this.store) this.store.update(existing, existing._rev - 1);
    return existing;
  }

  // Delete folder, reparent direct subfolders to its parent, and orphan scenes pointing at it.
  deleteFolder(folderId: string): {
    deletedFolders: string[];
    reparentedFolders: FolderDoc[];
    orphanedScenes: SceneDoc[];
  } {
    const root = this.folders.get(folderId);
    if (!root) return { deletedFolders: [], reparentedFolders: [], orphanedScenes: [] };
    const nextParent = root.system.parent ?? null;
    const reparentedFolders: FolderDoc[] = [];
    for (const folder of [...this.folders.values()]) {
      if (folder.id !== folderId && folder.system.parent === folderId) {
        folder.system.parent = nextParent;
        folder._rev += 1;
        if (this.store) this.store.update(folder, folder._rev - 1);
        reparentedFolders.push(folder);
      }
    }
    const orphanedScenes: SceneDoc[] = [];
    for (const scene of [...this.scenes.values()]) {
      if (scene.system.folder === folderId) {
        scene.system.folder = null;
        scene._rev += 1;
        if (this.store) this.store.update(scene, scene._rev - 1);
        orphanedScenes.push(scene);
      }
    }
    this.folders.delete(folderId);
    this.store?.delete(folderId);
    return { deletedFolders: [folderId], reparentedFolders, orphanedScenes };
  }

  private makeSceneDoc(sceneId: string, name: string, system: SceneSystem, img?: string | null, folder?: string | null): SceneDoc {
    const doc: SceneDoc = {
      id: sceneId,
      type: "Scene",
      name: name || sceneId,
      system: { ...system, folder: folder ?? system.folder ?? null },
      flags: {},
      ownership: { default: "LIMITED" },
      schemaVersion: 0,
      migrationStatus: "ok",
      _rev: 0,
    };
    if (img) doc.img = img;
    return doc;
  }

  createToken(
    id: string,
    sceneId: string,
    x = 0,
    y = 0,
    w = 1,
    h = 1,
    ownership: TokenOwnership = { default: "LIMITED" },
  ): TokenRecord {
    const token: TokenRecord = { id, sceneId, x, y, w, h, ownership, _rev: 0 };
    this.tokens.set(id, token);
    this.persistCreate(token);
    return token;
  }

  ensureScene(sceneId: string, tokens: Pick<TokenRecord, "id" | "x" | "y">[] = []): TokenRecord[] {
    return tokens.map((t) => this.createToken(t.id, sceneId, t.x, t.y));
  }

  getToken(id: string): TokenRecord | undefined {
    return this.tokens.get(id);
  }

  getSceneTokens(sceneId: string, includeHidden = true): TokenRecord[] {
    return [...this.tokens.values()].filter(
      (t) => t.sceneId === sceneId && (includeHidden || !t.hidden),
    );
  }

  patchSceneSystem(sceneId: string, patch: Partial<SceneSystem>): SceneDoc | null {
    const scene = this.scenes.get(sceneId);
    if (!scene) return null;
    scene.system = { ...scene.system, ...patch };
    scene._rev += 1;
    if (this.store) this.store.update(scene, scene._rev - 1);
    return scene;
  }

  //  drops the token and any lock on it. Persistence follows the scene/folder pattern:
  //  SceneState owns token rows, the store is just the durable mirror.
  deleteToken(tokenId: string): boolean {
    const existing = this.tokens.get(tokenId);
    if (!existing) return false;
    this.tokens.delete(tokenId);
    this.locks.delete(tokenId);
    this.removeTokenFromTargets(existing.sceneId, tokenId);
    this.store?.delete(tokenId);
    return true;
  }

  // Ephemeral per-scene, per-user targeting state (not persisted to SQLite).
  setTargets(
    sceneId: string,
    userId: string,
    tokenIds: readonly string[],
    allowHidden = true,
  ): string[] {
    const clean = new Set<string>();
    for (const id of tokenIds) {
      if (clean.size >= MAX_TARGETS_PER_USER) break;
      const tok = this.tokens.get(id);
      if (!tok || tok.sceneId !== sceneId) continue;
      if (!allowHidden && tok.hidden) continue;
      clean.add(id);
    }
    if (clean.size === 0) {
      const sceneMap = this.targets.get(sceneId);
      if (sceneMap) {
        sceneMap.delete(userId);
        if (sceneMap.size === 0) this.targets.delete(sceneId);
      }
      return [];
    }
    let sceneMap = this.targets.get(sceneId);
    if (!sceneMap) {
      sceneMap = new Map();
      this.targets.set(sceneId, sceneMap);
    }
    sceneMap.set(userId, clean);
    return [...clean];
  }

  getSceneTargets(sceneId: string, includeHidden = true): Record<string, string[]> {
    const sceneMap = this.targets.get(sceneId);
    if (!sceneMap) return {};
    const out: Record<string, string[]> = {};
    for (const [userId, ids] of sceneMap) {
      const visible: string[] = [];
      for (const id of ids) {
        const tok = this.tokens.get(id);
        if (!tok || tok.sceneId !== sceneId) continue;
        if (!includeHidden && tok.hidden) continue;
        visible.push(id);
      }
      if (visible.length > 0) out[userId] = visible;
    }
    return out;
  }

  clearUserTargets(userId: string, sceneId?: string): Array<{ sceneId: string; userId: string }> {
    const cleared: Array<{ sceneId: string; userId: string }> = [];
    if (sceneId !== undefined) {
      const sceneMap = this.targets.get(sceneId);
      if (sceneMap?.delete(userId)) {
        cleared.push({ sceneId, userId });
        if (sceneMap.size === 0) this.targets.delete(sceneId);
      }
      return cleared;
    }
    for (const [sid, sceneMap] of this.targets) {
      if (sceneMap.delete(userId)) {
        cleared.push({ sceneId: sid, userId });
        if (sceneMap.size === 0) this.targets.delete(sid);
      }
    }
    return cleared;
  }

  removeTokenFromTargets(
    sceneId: string,
    tokenId: string,
    excludeUserIds?: ReadonlySet<string>,
  ): Array<{ sceneId: string; userId: string; tokenIds: string[] }> {
    const sceneMap = this.targets.get(sceneId);
    if (!sceneMap) return [];
    const changed: Array<{ sceneId: string; userId: string; tokenIds: string[] }> = [];
    for (const [userId, ids] of sceneMap) {
      if (excludeUserIds?.has(userId)) continue;
      if (!ids.delete(tokenId)) continue;
      changed.push({ sceneId, userId, tokenIds: [...ids] });
      if (ids.size === 0) sceneMap.delete(userId);
    }
    if (sceneMap.size === 0) this.targets.delete(sceneId);
    return changed;
  }

  acquireLock(tokenId: string, ownerId: string, ttlMs = DEFAULT_LOCK_TTL_MS): DragLock | null {
    this.expireLocks();
    const existing = this.locks.get(tokenId);
    if (existing && existing.ownerId !== ownerId) return null;
    const lock: DragLock = { ownerId, expiresAt: Date.now() + ttlMs };
    this.locks.set(tokenId, lock);
    return lock;
  }

  releaseLock(tokenId: string, ownerId: string): boolean {
    const existing = this.locks.get(tokenId);
    if (!existing || existing.ownerId !== ownerId) return false;
    this.locks.delete(tokenId);
    return true;
  }

  releaseAllFor(ownerId: string): string[] {
    const released: string[] = [];
    for (const [tokenId, lock] of this.locks) {
      if (lock.ownerId === ownerId) {
        this.locks.delete(tokenId);
        released.push(tokenId);
      }
    }
    return released;
  }

  getLock(tokenId: string): DragLock | undefined {
    return this.locks.get(tokenId);
  }

  // optimistic _rev check + lock ownership in one place. All MoveToken paths route here.
  moveToken(
    tokenId: string,
    ownerId: string,
    x: number,
    y: number,
    expectedRev: number,
  ): TokenRecord | null {
    this.expireLocks();
    const token = this.tokens.get(tokenId);
    if (!token) return null;
    if (token._rev !== expectedRev) return null;
    const lock = this.locks.get(tokenId);
    if (lock && lock.ownerId !== ownerId) return null;
    token.x = x;
    token.y = y;
    token._rev += 1;
    this.persistUpdate(token);
    return token;
  }

  private persistCreate(token: TokenRecord): void {
    this.store?.save(this.toDoc(token));
  }

  private persistUpdate(token: TokenRecord): void {
    this.store?.update(this.toDoc(token), token._rev - 1);
  }

  private persistActiveScene(id: string): void {
    if (!this.store) return;
    const existing = this.store.getById<ActiveSceneSystem>(ACTIVE_SCENE_DOC_ID);
    if (existing) {
      existing.system = { sceneId: id };
      this.store.update(existing, existing._rev);
    } else {
      const doc: Document<ActiveSceneSystem> = {
        id: ACTIVE_SCENE_DOC_ID,
        type: "Setting",
        name: "Active Scene",
        system: { sceneId: id },
        flags: {},
        ownership: { default: "LIMITED" },
        schemaVersion: 0,
        migrationStatus: "ok",
        _rev: 0,
      };
      this.store.save(doc);
    }
  }

  updateToken(
    tokenId: string,
    patch: {
      actorId?: string | null;
      name?: string | null;
      img?: string | null;
      w?: number;
      h?: number;
      bars?: TokenBar[] | null;
      ownership?: TokenOwnership;
      hidden?: boolean;
      conditions?: string[];
      vision?: TokenVision | null;
      rotation?: number;
      elevation?: number;
      disposition?: TokenDisposition;
      aura?: TokenAura | null;
      locked?: boolean;
      flipX?: boolean;
      flags?: Record<string, Record<string, unknown>>;
    },
  ): TokenRecord | null {
    const token = this.tokens.get(tokenId);
    if (!token) return null;
    if ("name" in patch) {
      if (patch.name === null || patch.name === undefined) delete token.name;
      else token.name = patch.name;
    }
    if ("img" in patch) {
      if (patch.img === null || patch.img === undefined) delete token.img;
      else token.img = patch.img;
    }
    if ("w" in patch && typeof patch.w === "number" && Number.isFinite(patch.w) && patch.w > 0) {
      token.w = patch.w;
    }
    if ("h" in patch && typeof patch.h === "number" && Number.isFinite(patch.h) && patch.h > 0) {
      token.h = patch.h;
    }
    if ("actorId" in patch) {
      if (patch.actorId === null || patch.actorId === undefined) delete token.actorId;
      else token.actorId = patch.actorId;
    }
    if ("bars" in patch) {
      if (patch.bars === null || patch.bars === undefined) delete token.bars;
      else token.bars = patch.bars;
    }
    if ("ownership" in patch && patch.ownership !== undefined) {
      token.ownership = patch.ownership;
    }
    if ("hidden" in patch) {
      if (patch.hidden) token.hidden = true;
      else delete token.hidden;
    }
    if ("conditions" in patch) {
      if (!patch.conditions || patch.conditions.length === 0) delete token.conditions;
      else token.conditions = patch.conditions;
    }
    if ("vision" in patch) {
      if (patch.vision === null || patch.vision === undefined) delete token.vision;
      else token.vision = patch.vision;
    }
    if ("rotation" in patch && typeof patch.rotation === "number" && Number.isFinite(patch.rotation)) {
      token.rotation = ((patch.rotation % 360) + 360) % 360;
    }
    if ("elevation" in patch && typeof patch.elevation === "number" && Number.isFinite(patch.elevation)) {
      token.elevation = patch.elevation;
    }
    if ("disposition" in patch && patch.disposition !== undefined) {
      token.disposition = patch.disposition;
    }
    if ("aura" in patch) {
      if (patch.aura === null || patch.aura === undefined) delete token.aura;
      else token.aura = patch.aura;
    }
    if ("locked" in patch) {
      if (patch.locked) token.locked = true;
      else delete token.locked;
    }
    if ("flipX" in patch) {
      if (patch.flipX) token.flipX = true;
      else delete token.flipX;
    }
    if ("flags" in patch) {
      if (!patch.flags || Object.keys(patch.flags).length === 0) delete token.flags;
      else token.flags = patch.flags;
    }
    token._rev += 1;
    this.persistUpdate(token);
    return token;
  }

  unlinkActorTokens(actorId: string): TokenRecord[] {
    const updated: TokenRecord[] = [];
    for (const token of this.tokens.values()) {
      if (token.actorId === actorId) {
        delete token.actorId;
        delete token.bars;
        token._rev += 1;
        this.persistUpdate(token);
        updated.push(token);
      }
    }
    return updated;
  }

  //  Reconstructs the whole doc on every write, so any Document field not listed
  //  here is silently erased by the next MoveToken. `img`, `actorId`, `bars` and `name`
  //  are carried explicitly for that reason.
  private toDoc(token: TokenRecord): Document<TokenSystem> {
    const system: TokenSystem = {
      sceneId: token.sceneId,
      x: token.x,
      y: token.y,
      w: token.w,
      h: token.h,
    };
    if (token.actorId !== undefined) system.actorId = token.actorId;
    if (token.bars !== undefined) system.bars = token.bars;
    if (token.hidden !== undefined) system.hidden = token.hidden;
    if (token.conditions !== undefined) system.conditions = token.conditions;
    if (token.vision !== undefined) system.vision = token.vision;
    if (token.rotation !== undefined) system.rotation = token.rotation;
    if (token.elevation !== undefined) system.elevation = token.elevation;
    if (token.disposition !== undefined) system.disposition = token.disposition;
    if (token.aura !== undefined && token.aura !== null) system.aura = token.aura;
    if (token.locked !== undefined) system.locked = token.locked;
    if (token.flipX !== undefined) system.flipX = token.flipX;

    const doc: Document<TokenSystem> = {
      id: token.id,
      type: "Token",
      name: token.name ?? token.id,
      system,
      flags: token.flags ?? {},
      ownership: token.ownership,
      schemaVersion: 0,
      migrationStatus: "ok",
      _rev: token._rev,
    };
    if (token.img) doc.img = token.img;
    return doc;
  }

  private expireLocks(): void {
    const now = Date.now();
    for (const [tokenId, lock] of this.locks) {
      if (lock.expiresAt <= now) this.locks.delete(tokenId);
    }
  }
}

export type TokenDoc = Document<{ x: number; y: number; sceneId: string }>;
