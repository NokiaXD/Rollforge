import { randomUUID } from "node:crypto";
import type { Database as DB } from "better-sqlite3";
import type { Server as SocketIOServer } from "socket.io";
import {
  isGmRole,
  type ChatMessageEvent,
  type CombatDoc,
  type CombatSystem,
  type ExtensionManifest,
  type ExtensionRealtimeEvent,
  type Document,
  type SceneTemplate,
  type SceneUpdatedEvent,
  type TokenRecord,
  type TokenUpdatedEvent,
  type TokenDeletedEvent,
  type UserRole,
  SheetOwnerConflict,
} from "@rollforge/protocol";
import {
  type ServerExtensionAPI,
  type HooksEngine,
  type MigrationResult,
  type DocumentCreator,
  type DocumentListResult,
  type ServerTokensAPI,
  type ServerTemplatesAPI,
  type ServerEventsAPI,
  type ServerAudioAPI,
  type ServerCombatAPI,
  type EventAudience,
  type RpcHandler,
  type RpcHandlerCtx,
  type ServerRpcAPI,
  type ServerWorldSettingsAPI,
  type ExtensionsRegistryAPI,
  deepFreeze,
  freezeServerAPI,
  CommandRejection,
} from "@rollforge/extension-api";
import type { ChatStore } from "../db/chatStore";
import type { ExtensionSettingsStore } from "../db/extensionSettingsStore";
import { RpcNotFoundError } from "./rpcRouter";
import { validateManifest, CORE_VERSION } from "./manifest";
import {
  ChatCommandRegistry,
  DocumentTypeRegistry,
  MigrationRegistry,
  SheetRegistry,
} from "./registry";
import { MigrationLock } from "./migrationLock";
import { runDocumentMigrations, type RunMigrationsResult } from "../db/migrations-doc";
import type { DocumentStore } from "../db/documentStore";
import type { SceneState } from "../sync/sceneState";
import {
  saveDocumentWithHooks,
  updateDocumentWithHooks,
  deleteDocumentWithCascade,
} from "../db/documentOperations";
import { setInPath } from "../db/documentRoutes";
import { createDiceAPI } from "./api/dice";

export type ExtensionState =
  | "Discovered"
  | "Validated"
  | "Registered"
  | "Active"
  | "Errored"
  | "Inactive"
  | "Incompatible";

export interface ExtensionEntry {
  manifest: ExtensionManifest;
  activate?: (api: ServerExtensionAPI) => void | Promise<void>;
  deactivate?: () => void | Promise<void>;
  root?: string | undefined;
}

export interface ContributedCommandMeta {
  name: string;
  description: string;
  requiredPermission: "GM" | "Player";
  extensionId: string;
}

export interface ExtensionRecord {
  id: string;
  state: ExtensionState;
  entry: ExtensionEntry;
  effectiveEvents: string[];
  error?: Error | undefined;
}

export type RegisterResult =
  | { ok: true; extensionId: string }
  | { ok: false; reason: string };

function mergeNamespacedFlags(
  existing: Record<string, Record<string, unknown>> | undefined,
  extensionId: string,
  patch: Record<string, unknown> | undefined,
): Record<string, Record<string, unknown>> {
  const base = existing ? { ...existing } : {};
  if (!patch) return base;
  const current = base[extensionId] ? { ...base[extensionId] } : {};
  base[extensionId] = { ...current, ...patch };
  return base;
}

function emitSceneUpdated(
  io: SocketIOServer | null | undefined,
  scene: { id: string; name: string; img?: string; system: any; _rev: number },
): void {
  if (!io) return;
  const templates = Array.isArray(scene.system?.templates)
    ? (scene.system.templates as SceneTemplate[])
    : undefined;
  const hasHiddenTemplates = templates?.some((t) => t.hidden === true) ?? false;

  const makeEvent = (includeHidden: boolean): SceneUpdatedEvent => ({
    type: "SceneUpdated",
    sceneId: scene.id,
    name: scene.name,
    system:
      !includeHidden && hasHiddenTemplates && templates
        ? { ...scene.system, templates: templates.filter((t) => !t.hidden) }
        : scene.system,
    ...(scene.img !== undefined ? { img: scene.img } : {}),
    ...(scene.system?.folder !== undefined && scene.system?.folder !== null
      ? { folder: scene.system.folder }
      : {}),
    _rev: scene._rev,
  });

  if (!hasHiddenTemplates) {
    io.to("world").emit("event", makeEvent(true));
    return;
  }
  const gmEv = makeEvent(true);
  const playerEv = makeEvent(false);
  for (const s of io.sockets.sockets.values()) {
    const d = s.data as { role?: UserRole | null };
    s.emit("event", isGmRole(d.role) ? gmEv : playerEv);
  }
}

export interface ExtensionManagerOptions {
  coreVersion?: string | undefined;
  activationTimeoutMs?: number | undefined;
  hooks: HooksEngine;
  commandRegistry: ChatCommandRegistry;
  documentTypeRegistry?: DocumentTypeRegistry;
  migrationRegistry?: MigrationRegistry;
  migrationLock?: MigrationLock;
  sheetRegistry?: SheetRegistry;
  getUsersAPI?: (() => ServerExtensionAPI["users"]) | undefined;
  getDocumentsAPI?: (() => Pick<
    ServerExtensionAPI["documents"],
    "get" | "create" | "update" | "delete"
  >) | undefined;
  getDocumentStore?: (() => any) | undefined;
  getDocumentDb?: (() => DB | null) | undefined;
  getChatStore?: (() => ChatStore | null) | undefined;
  getChatSendHandler?: (() => ServerExtensionAPI["chat"]["send"]) | undefined;
  getEmitChatUpdate?: (() => (ev: ChatMessageEvent) => void) | undefined;
  getEmitChatDelete?: (() => (id: string) => void) | undefined;
  getEmitExtensionEvent?: (() => (ev: ExtensionRealtimeEvent, to?: EventAudience) => void) | undefined;
  getEmitSfx?: (() => (
    payload: { type: "AudioSfx"; url: string; name: string; volume: number },
    to?: EventAudience,
  ) => void) | undefined;
  getSceneState?: (() => SceneState | null) | undefined;
  getSocketIO?: (() => SocketIOServer | null) | undefined;
  getExtensionSettingsStore?: (() => ExtensionSettingsStore | null) | undefined;
}

export class ExtensionManager {
  private extensions = new Map<string, ExtensionRecord>();
  private contributedCommands = new Map<string, ContributedCommandMeta>();
  private activationPromises = new Map<string, Promise<void>>();
  private generations = new Map<string, number>();
  private exposedApis = new Map<string, unknown>();
  private rpcHandlers = new Map<string, Map<string, RpcHandler<any, any>>>();
  private documentCreators = new Map<string, { extensionId: string; fn: DocumentCreator }>();

  public readonly coreVersion: string;
  public readonly timeoutMs: number;
  public readonly hooks: HooksEngine;
  public readonly commandRegistry: ChatCommandRegistry;
  public readonly documentTypeRegistry: DocumentTypeRegistry;
  public readonly migrationRegistry: MigrationRegistry;
  public readonly migrationLock: MigrationLock;
  public readonly sheetRegistry: SheetRegistry;
  private getUsersAPI?: (() => ServerExtensionAPI["users"]) | undefined;
  private getDocumentsAPI?: (() => Pick<
    ServerExtensionAPI["documents"],
    "get" | "create" | "update" | "delete"
  >) | undefined;
  private getDocumentStore?: (() => any) | undefined;
  private getDocumentDb?: (() => DB | null) | undefined;
  private getChatStore?: (() => ChatStore | null) | undefined;
  private getChatSendHandler?: (() => ServerExtensionAPI["chat"]["send"]) | undefined;
  private getEmitChatUpdate?: (() => (ev: ChatMessageEvent) => void) | undefined;
  private getEmitChatDelete?: (() => (id: string) => void) | undefined;
  private getEmitExtensionEvent?: (() => (ev: ExtensionRealtimeEvent, to?: EventAudience) => void) | undefined;
  private getEmitSfx?: (() => (
    payload: { type: "AudioSfx"; url: string; name: string; volume: number },
    to?: EventAudience,
  ) => void) | undefined;
  private getSceneState?: (() => SceneState | null) | undefined;
  private getSocketIO?: (() => SocketIOServer | null) | undefined;
  private getExtensionSettingsStore?: (() => ExtensionSettingsStore | null) | undefined;

  constructor(options: ExtensionManagerOptions) {
    this.coreVersion = options.coreVersion ?? CORE_VERSION;
    this.timeoutMs = options.activationTimeoutMs ?? 5000;
    this.hooks = options.hooks;
    this.commandRegistry = options.commandRegistry;
    this.documentTypeRegistry = options.documentTypeRegistry ?? new DocumentTypeRegistry();
    this.migrationRegistry = options.migrationRegistry ?? new MigrationRegistry();
    this.migrationLock = options.migrationLock ?? new MigrationLock();
    this.sheetRegistry =
      options.sheetRegistry ??
      new SheetRegistry({
        getDocumentTypeOwner: (dt) => this.documentTypeRegistry.get(dt)?.extensionId,
      });
    this.getUsersAPI = options.getUsersAPI;
    this.getDocumentsAPI = options.getDocumentsAPI;
    this.getDocumentStore = options.getDocumentStore;
    this.getDocumentDb = options.getDocumentDb;
    this.getChatStore = options.getChatStore;
    this.getChatSendHandler = options.getChatSendHandler;
    this.getEmitChatUpdate = options.getEmitChatUpdate;
    this.getEmitChatDelete = options.getEmitChatDelete;
    this.getEmitExtensionEvent = options.getEmitExtensionEvent;
    this.getEmitSfx = options.getEmitSfx;
    this.getSceneState = options.getSceneState;
    this.getSocketIO = options.getSocketIO;
    this.getExtensionSettingsStore = options.getExtensionSettingsStore;
  }

  registerExtension(entry: ExtensionEntry): RegisterResult {
    const val = validateManifest(entry.manifest, this.coreVersion);
    if (!val.ok || !val.manifest || !val.effectiveEvents) {
      const reason = val.error ?? "Invalid extension manifest";
      this.recordIncompatible(entry, new Error(reason));
      return { ok: false, reason };
    }

    const id = val.manifest.id;
    if (this.extensions.has(id)) {
      const reason = `Extension "${id}" is already registered`;
      this.recordIncompatible(entry, new Error(reason));
      return { ok: false, reason };
    }

    const result = this.applyContributions(val.manifest, entry);
    if (!result.ok) return result;

    const record: ExtensionRecord = {
      id,
      state: "Registered",
      entry,
      effectiveEvents: val.effectiveEvents,
    };
    this.extensions.set(id, record);
    return { ok: true, extensionId: id };
  }

  //  extracted so retryExtension can re-apply declarative
  // contributions after a deactivate → state=Registered round-trip without
  // bouncing through validateManifest again. Idempotent for the same
  // extension id — same-entry re-registration after a failed activate is
  // the normal retry path.
  private applyContributions(
    manifest: ExtensionManifest,
    entry: ExtensionEntry,
  ): RegisterResult {
    const id = manifest.id;
    const addedCommandNames = new Set<string>();
    if (manifest.contributes?.chatCommands) {
      for (const cmd of manifest.contributes.chatCommands) {
        const cmdName = cmd.name.toLowerCase();
        const existing = this.contributedCommands.get(cmdName);
        if (existing && existing.extensionId !== id) {
          const reason = `Chat command "${cmdName}" contributed by "${id}" conflicts with extension "${existing.extensionId}"`;
          this.recordIncompatible(entry, new Error(reason));
          this.rollbackContributions(id, addedCommandNames);
          return { ok: false, reason };
        }
        this.contributedCommands.set(cmdName, {
          name: cmdName,
          description: cmd.description,
          requiredPermission: cmd.requiredPermission ?? "Player",
          extensionId: id,
        });
        addedCommandNames.add(cmdName);
      }
    }
    if (manifest.contributes?.documentTypes) {
      for (const dt of manifest.contributes.documentTypes) {
        const existing = this.documentTypeRegistry.get(dt.id);
        if (existing) {
          if (existing.extensionId === id) {
            // Same extension re-registering (retry path); the registry
            // already holds the entry. Skip.
            continue;
          }
          const reason = `documentType "${dt.id}" is already contributed by extension "${existing.extensionId}"`;
          this.recordIncompatible(entry, new Error(reason));
          this.rollbackContributions(id, addedCommandNames);
          return { ok: false, reason };
        }
        try {
          this.documentTypeRegistry.register(dt, id);
        } catch (err) {
          const reason = `documentType "${dt.id}" could not be registered by "${id}": ${err instanceof Error ? err.message : String(err)}`;
          this.recordIncompatible(entry, err instanceof Error ? err : new Error(reason));
          this.rollbackContributions(id, addedCommandNames);
          return { ok: false, reason };
        }
      }
    }
    if (manifest.contributes?.sheets) {
      for (const sh of manifest.contributes.sheets) {
        try {
          this.sheetRegistry.register(sh, id);
        } catch (err) {
          if (err instanceof SheetOwnerConflict) {
            // The previous default has been restored by unregisterAll; let
            // the registration proceed if the owner matches this extension.
            const ownerId =
              this.documentTypeRegistry.get(sh.documentType)?.extensionId;
            if (ownerId === id) continue;
          }
          const reason = `sheet for "${sh.documentType}" could not be registered by "${id}": ${err instanceof Error ? err.message : String(err)}`;
          this.recordIncompatible(entry, err instanceof Error ? err : new Error(reason));
          this.rollbackContributions(id, addedCommandNames);
          return { ok: false, reason };
        }
      }
    }
    return { ok: true, extensionId: id };
  }

  private recordIncompatible(entry: ExtensionEntry, err: Error): void {
    const record: ExtensionRecord = {
      id: entry.manifest?.id ?? "unknown",
      state: "Incompatible",
      entry,
      effectiveEvents: [],
      error: err,
    };
    this.extensions.set(record.id, record);
  }

  private rollbackContributions(extensionId: string, addedCommandNames: Set<string>): void {
    for (const name of addedCommandNames) {
      this.contributedCommands.delete(name);
    }
    this.documentTypeRegistry.unregisterAll(extensionId);
    this.sheetRegistry.unregisterAll(extensionId);
  }

  private clearContributions(extensionId: string): void {
    for (const [name, meta] of this.contributedCommands.entries()) {
      if (meta.extensionId === extensionId) {
        this.contributedCommands.delete(name);
      }
    }
    this.documentTypeRegistry.unregisterAll(extensionId);
    this.migrationRegistry.unregisterAll(extensionId);
    this.sheetRegistry.unregisterAll(extensionId);
  }

  private async runEagerMigrations(ext: ExtensionRecord): Promise<void> {
    const db = this.getDocumentDb?.();
    const store = this.getDocumentStore?.();
    if (!db || !store) return;

    const chains = this.migrationRegistry.list().filter(
      (c) => c.extensionId === ext.id,
    );
    for (const reg of chains) {
      // Paso 18: un documentType con scope "compendium" NO se migra al
      // activar. Un pack son miles de entradas y §12 las quiere lazy (al
      // abrir cada una). Sus documentos migran vía migrateIfStale, que es
      // idempotente: el eager no aportaría nada, sólo movería el coste al
      // arranque, que es justo lo que §12 quiere evitar.
      if (this.documentTypeRegistry.get(reg.type)?.type.scope === "compendium") {
        continue;
      }
      const docs = (store.getByType as (t: string) => Array<any>)(reg.type);
      for (const doc of docs) {
        //  Fast path ONLY — an optimization, not a correctness gate. The
        //  authoritative staleness check happens inside migrateDocument,
        //  under the lock. This check reads a snapshot taken outside the
        //  lock, so a concurrent lazy read (migrateIfStale) could migrate
        //  this document after we read it; deciding from this stale
        //  snapshot and then running the chain on a stale document is the
        //  double-migration bug that lazy migration made reachable.
        if (doc.schemaVersion >= reg.targetVersion) continue;
        const result = await this.migrateDocument(doc.id);
        if (!result.ok) {
          console.warn(
            `[migrations] ext=${ext.id} doc=${doc.id} type=${reg.type} v${result.atFrom}->v${result.atTo} blocked: ${result.error}`,
          );
        }
      }
    }
  }

  getExtension(id: string): ExtensionRecord | undefined {
    return this.extensions.get(id);
  }

  list(): ExtensionRecord[] {
    return Array.from(this.extensions.values());
  }

  getContributedCommand(name: string): ContributedCommandMeta | undefined {
    return this.contributedCommands.get(name.toLowerCase());
  }

  canInvoke(commandName: string, role: UserRole): boolean {
    const meta = this.contributedCommands.get(commandName.toLowerCase());
    if (!meta) return true;
    if (meta.requiredPermission === "GM" && !isGmRole(role)) {
      return false;
    }
    return true;
  }

  async ensureActivated(id: string, visiting: Set<string> = new Set()): Promise<void> {
    const ext = this.extensions.get(id);
    if (!ext) {
      throw new Error(`Unknown extension "${id}"`);
    }
    if (ext.state === "Active") {
      return;
    }
    if (ext.state === "Errored") {
      throw new Error(`Extension "${id}" is in Errored state`);
    }
    if (visiting.has(id)) {
      throw new Error(`Circular extension dependency involving "${id}"`);
    }

    const deps = ext.entry.manifest.dependencies ?? [];
    if (deps.length > 0) {
      const nextVisiting = new Set(visiting);
      nextVisiting.add(id);
      for (const depId of deps) {
        await this.ensureActivated(depId, nextVisiting);
      }
    }

    const existingPromise = this.activationPromises.get(id);
    if (existingPromise) {
      return existingPromise;
    }

    const p = this.doActivate(ext);
    this.activationPromises.set(id, p);
    try {
      await p;
    } finally {
      this.activationPromises.delete(id);
    }
  }

  async invokeRpc(
    extensionId: string,
    method: string,
    input: unknown,
    ctx: RpcHandlerCtx,
  ): Promise<unknown> {
    const handler = this.rpcHandlers.get(extensionId)?.get(method);
    if (!handler) {
      throw new RpcNotFoundError(extensionId, method);
    }
    return await handler(input, ctx);
  }

  private async doActivate(ext: ExtensionRecord): Promise<void> {
    const currentGen = (this.generations.get(ext.id) ?? 0) + 1;
    this.generations.set(ext.id, currentGen);

    const isGenerationValid = () =>
      this.generations.get(ext.id) === currentGen &&
      ext.state !== "Errored" &&
      ext.state !== "Inactive";

    const scopedApi = this.createScopedAPI(ext.id, isGenerationValid);

    let timer: NodeJS.Timeout | null = null;
    const timeoutPromise = new Promise<never>((_, reject) => {
      timer = setTimeout(() => {
        reject(new Error(`Extension "${ext.id}" activation timed out after ${this.timeoutMs}ms`));
      }, this.timeoutMs);
    });

    try {
      if (ext.entry.activate) {
        await Promise.race([
          Promise.resolve(ext.entry.activate(scopedApi)),
          timeoutPromise,
        ]);
      }
      if (timer) clearTimeout(timer);
      // Eager migration runs after activate() so the extension can call
      // api.documents.registerMigrations during activation. Per Paso 15
      // design: blocked docs do not fail activation — only activate()
      // throwing or chain-shape errors escalate to Errored.
      await this.runEagerMigrations(ext);
      ext.state = "Active";
      ext.error = undefined;
    } catch (err: any) {
      if (timer) clearTimeout(timer);
      ext.state = "Errored";
      ext.error = err instanceof Error ? err : new Error(String(err));
      this.generations.set(ext.id, currentGen + 1); // invalidate generation
      this.hooks.clear(ext.id);
      this.commandRegistry.unregisterAll(ext.id);
      this.exposedApis.delete(ext.id);
      this.rpcHandlers.delete(ext.id);
      throw err;
    }
  }

  async retryExtension(id: string): Promise<void> {
    const ext = this.extensions.get(id);
    if (!ext) {
      throw new Error(`Unknown extension "${id}"`);
    }
    // Re-apply declarative contributions cleared by deactivate so the
    // extension can registerMigrations against its own types again. Runtime
    // state (hooks, commands) stays clear until activate() re-populates it.
    const reapplied = this.applyContributions(ext.entry.manifest, ext.entry);
    if (!reapplied.ok) {
      ext.state = "Incompatible";
      ext.error = new Error(reapplied.reason);
      throw new Error(reapplied.reason);
    }
    ext.state = "Registered";
    ext.error = undefined;
    await this.ensureActivated(id);
  }

  listExtensionSummaries(): Array<{
    id: string;
    name: string;
    version: string;
    kind: string;
    description: string;
    state: ExtensionState;
    builtin: boolean;
    error?: string;
  }> {
    return [...this.extensions.values()].map((ext) => ({
      id: ext.id,
      name: ext.entry.manifest.name,
      version: ext.entry.manifest.version,
      kind: ext.entry.manifest.kind ?? "module",
      description: ext.entry.manifest.description ?? "",
      state: ext.state,
      builtin: Boolean(ext.entry.manifest.builtin),
      ...(ext.error ? { error: ext.error.message } : {}),
    }));
  }

  async reloadExtension(id: string): Promise<void> {
    const ext = this.extensions.get(id);
    if (!ext) throw new Error(`Unknown extension "${id}"`);
    await this.deactivateExtension(id);
    await this.retryExtension(id);
  }

  async deactivateExtension(id: string): Promise<void> {
    const ext = this.extensions.get(id);
    if (!ext) return;

    const currentGen = (this.generations.get(id) ?? 0) + 1;
    this.generations.set(id, currentGen); // invalidate generation

    try {
      if (ext.entry.deactivate) {
        await ext.entry.deactivate();
      }
    } catch (err) {
      console.error(`[ExtensionManager] Error deactivating extension "${id}":`, err);
    } finally {
      ext.state = "Inactive";
      this.hooks.clear(id);
      this.commandRegistry.unregisterAll(id);
      this.exposedApis.delete(id);
      this.rpcHandlers.delete(id);
      for (const [docType, entry] of this.documentCreators.entries()) {
        if (entry.extensionId === id) this.documentCreators.delete(docType);
      }
      this.clearContributions(id);
    }
  }

  async dispatchActivationEvent(event: string): Promise<void> {
    const activations: Promise<void>[] = [];
    for (const ext of this.extensions.values()) {
      if (ext.effectiveEvents.includes(event)) {
        activations.push(this.ensureActivated(ext.id));
      }
    }
    await Promise.allSettled(activations);
  }

  private createScopedAPI(
    extensionId: string,
    isGenerationValid: () => boolean
  ): ServerExtensionAPI {
    const hooks: ServerExtensionAPI["hooks"] = {
      on: (evt, handler) => {
        if (!isGenerationValid()) return () => {};
        return this.hooks.on(evt, handler, { ownerId: extensionId });
      },
      filter: (evt, handler, opts) => {
        if (!isGenerationValid()) return () => {};
        return this.hooks.filter(evt, handler, {
          priority: opts?.priority ?? 0,
          ownerId: extensionId,
        });
      },
      off: (evt, handler) => {
        this.hooks.off(evt, handler);
      },
    };

    const chat: ServerExtensionAPI["chat"] = {
      send: async (msg, opts) => {
        if (!this.getChatSendHandler) return null;
        const namespacedOpts = opts
          ? {
              ...opts,
              ...(opts.flags
                ? { flags: { [extensionId]: { ...opts.flags } } }
                : {}),
            }
          : undefined;
        const sent = await this.getChatSendHandler()(msg, namespacedOpts as any);
        return sent ?? null;
      },
      get: async (id) => {
        const chatStore = this.getChatStore ? this.getChatStore() : null;
        if (!chatStore) return null;
        return chatStore.getById(id);
      },
      update: async (id, patch) => {
        const chatStore = this.getChatStore ? this.getChatStore() : null;
        if (!chatStore) return null;
        const existing = chatStore.getById(id);
        if (!existing) return null;
        if (patch.card !== undefined && existing.card && existing.card.extensionId !== extensionId) {
          throw new CommandRejection(
            `Extension "${extensionId}" cannot modify chat card owned by "${existing.card.extensionId}"`,
          );
        }
        const updatePatch: Parameters<ChatStore["update"]>[1] = {};
        if (patch.text !== undefined) updatePatch.text = patch.text;
        if (patch.card !== undefined) updatePatch.card = patch.card;
        if (patch.rollMode !== undefined) updatePatch.rollMode = patch.rollMode;
        if (patch.flags !== undefined) {
          updatePatch.flags = mergeNamespacedFlags(existing.flags, extensionId, patch.flags);
        }
        const updated = chatStore.update(id, updatePatch);
        if (updated) {
          this.getEmitChatUpdate?.()(updated);
        }
        return updated;
      },
      delete: async (id) => {
        const chatStore = this.getChatStore ? this.getChatStore() : null;
        if (!chatStore) return false;
        const existing = chatStore.getById(id);
        if (!existing) return false;
        if (existing.card?.extensionId !== extensionId) {
          throw new CommandRejection(
            `Extension "${extensionId}" can only delete chat messages carrying its own card`,
          );
        }
        const deleted = chatStore.delete(id);
        if (deleted) {
          this.getEmitChatDelete?.()(id);
        }
        return deleted;
      },
      registerCommand: (cmd) => {
        if (!isGenerationValid()) return;
        this.commandRegistry.register({
          name: cmd.name,
          description: cmd.description,
          handler: cmd.handler,
          requiredPermission: cmd.requiredPermission ?? "Player",
          extensionId,
        });
      },
    };

    const dice = createDiceAPI(this.hooks, extensionId, this.getDocumentStore);

    const users: ServerExtensionAPI["users"] = {
      findByName: (name) => {
        if (this.getUsersAPI) {
          return this.getUsersAPI().findByName(name);
        }
        return null;
      },
      getById: (id) => {
        const usersApi = this.getUsersAPI?.();
        return usersApi?.getById ? usersApi.getById(id) : null;
      },
      listOnline: () => {
        const usersApi = this.getUsersAPI?.();
        return usersApi?.listOnline ? usersApi.listOnline() : [];
      },
    };

    const documents: ServerExtensionAPI["documents"] = {
      // Lazy migration on read (§12): a compendium entry is migrated when
      // it is first inspected/imported, not when the extension activates.
      get: async <T extends Document = Document>(id: string): Promise<T | null> => {
        if (this.getDocumentStore) {
          return (await this.migrateIfStale<T>(id)) ?? null;
        }
        return this.getDocumentsAPI ? this.getDocumentsAPI().get<T>(id) : null;
      },
      list: async <T extends Document = Document>(
        type: string,
        opts?: { limit?: number; offset?: number },
      ): Promise<DocumentListResult<T>> => {
        const store = this.getDocumentStore ? this.getDocumentStore() : null;
        if (!store) throw new Error("Document API not available");
        const all = store.getByType(type) as T[];
        const limit = opts?.limit ?? 100;
        const offset = opts?.offset ?? 0;
        const total = all.length;
        const items = all.slice(offset, offset + limit);
        const hasMore = offset + limit < total;
        return { items, total, hasMore };
      },
      listChildren: async <T extends Document = Document>(
        parentId: string,
        opts?: { type?: string; limit?: number; offset?: number },
      ): Promise<DocumentListResult<T>> => {
        const store = this.getDocumentStore ? this.getDocumentStore() : null;
        if (!store) throw new Error("Document API not available");
        const all = store.getByParent(parentId, opts?.type) as T[];
        const limit = opts?.limit ?? 100;
        const offset = opts?.offset ?? 0;
        const total = all.length;
        const items = all.slice(offset, offset + limit);
        const hasMore = offset + limit < total;
        return { items, total, hasMore };
      },
      query: async <T extends Document = Document>(
        type: string,
        filter: (doc: T) => boolean,
        opts?: { limit?: number },
      ): Promise<DocumentListResult<T>> => {
        const store = this.getDocumentStore ? this.getDocumentStore() : null;
        if (!store) throw new Error("Document API not available");
        const all = (store.getByType(type) as T[]).filter(filter);
        const limit = opts?.limit ?? 100;
        const total = all.length;
        const items = all.slice(0, limit);
        const hasMore = limit < total;
        return { items, total, hasMore };
      },
      create: async (input) => {
        if (!this.getDocumentsAPI && !this.getDocumentStore) throw new Error("Document API not available");
        // Paso 15 gate: writes for a contributed type are blocked while the
        // contributing extension isn't Active. Throwing with a typed Error
        // so extensions can catch and surface the reason.
        if (!this.isTypeReady(input.type)) {
          throw new DocumentGateError("extension-not-ready", input.type);
        }
        const store = this.getDocumentStore ? this.getDocumentStore() : null;
        if (store) {
          return saveDocumentWithHooks(input as any, {
            store,
            io: this.getSocketIO ? (this.getSocketIO() ?? undefined) : undefined,
            hooks: this.hooks,
            changedBy: { kind: "extension", extensionId },
          }) as any;
        }
        return this.getDocumentsAPI!().create(input);
      },
      update: async (id, patch) => {
        if (!this.getDocumentsAPI && !this.getDocumentStore) throw new Error("Document API not available");
        const existing = await documents.get(id);
        if (!existing) throw new Error(`Document ${id} not found`);
        if (!this.isTypeReady(existing.type)) {
          throw new DocumentGateError("extension-not-ready", existing.type);
        }
        if (existing.migrationStatus === "blocked") {
          throw new DocumentGateError("migration-blocked", existing.type, id);
        }
        const store = this.getDocumentStore ? this.getDocumentStore() : null;
        if (store) {
          const draft = JSON.parse(JSON.stringify(existing)) as Document;
          for (const [path, value] of Object.entries(patch)) {
            setInPath(draft as unknown as Record<string, unknown>, path, value);
          }
          return updateDocumentWithHooks(draft as any, existing._rev, existing as any, {
            store,
            io: this.getSocketIO ? (this.getSocketIO() ?? undefined) : undefined,
            hooks: this.hooks,
            changedBy: { kind: "extension", extensionId },
          }) as any;
        }
        return this.getDocumentsAPI!().update(id, patch);
      },
      delete: async (id) => {
        if (!this.getDocumentsAPI && !this.getDocumentStore) throw new Error("Document API not available");
        const store = this.getDocumentStore ? this.getDocumentStore() : null;
        if (store) {
          await deleteDocumentWithCascade(id, {
            store,
            sceneState: this.getSceneState ? (this.getSceneState() ?? undefined) : undefined,
            io: this.getSocketIO ? (this.getSocketIO() ?? undefined) : undefined,
            hooks: this.hooks,
            changedBy: { kind: "extension", extensionId },
          });
          return;
        }
        return this.getDocumentsAPI!().delete(id);
      },
      registerMigrations: (documentType, chain) => {
        if (!isGenerationValid()) {
          return { ok: false, reason: "extension-not-active" };
        }
        // Ownership: chain must be for a type this extension contributed.
        // This prevents one extension from registering migrations for a
        // competitor's documentType.
        const owner = this.documentTypeRegistry.get(documentType)?.extensionId;
        if (owner !== extensionId) {
          return {
            ok: false,
            reason:
              owner === undefined
                ? `documentType "${documentType}" is not contributed by this extension`
                : `documentType "${documentType}" is owned by "${owner}", not "${extensionId}"`,
          };
        }
        const target = this.documentTypeRegistry.get(documentType)?.type.schemaVersion;
        if (target === undefined) {
          return { ok: false, reason: `documentType "${documentType}" has no schemaVersion` };
        }
        return this.migrationRegistry.register(documentType, chain as any, target, extensionId);
      },
      registerCreator: (documentType, creator) => {
        if (!isGenerationValid()) {
          return { ok: false, reason: "extension-not-active" };
        }
        const owner = this.documentTypeRegistry.get(documentType)?.extensionId;
        if (owner !== extensionId) {
          return {
            ok: false,
            reason:
              owner === undefined
                ? `documentType "${documentType}" is not contributed by this extension`
                : `documentType "${documentType}" is owned by "${owner}", not "${extensionId}"`,
          };
        }
        this.documentCreators.set(documentType, {
          extensionId,
          fn: creator as DocumentCreator,
        });
        return { ok: true };
      },
    };

    const tokens: ServerTokensAPI = {
      listInScene: async (sceneId: string) => {
        const sceneState = this.getSceneState ? this.getSceneState() : null;
        if (!sceneState) return [];
        return sceneState.getSceneTokens(sceneId);
      },
      create: async (sceneId, input) => {
        const sceneState = this.getSceneState ? this.getSceneState() : null;
        if (!sceneState) throw new Error("SceneState not available");
        const id = input.id ?? randomUUID();
        const created = sceneState.createToken(
          id,
          sceneId,
          input.x,
          input.y,
          input.w,
          input.h,
          input.ownership,
        );
        const patch: Parameters<SceneState["updateToken"]>[1] = {};
        if (input.actorId !== undefined) patch.actorId = input.actorId;
        if (input.name !== undefined) patch.name = input.name;
        if (input.img !== undefined) patch.img = input.img;
        if (input.bars !== undefined) patch.bars = input.bars;
        if (input.hidden !== undefined) patch.hidden = input.hidden;
        if (input.conditions !== undefined) patch.conditions = input.conditions;
        if (input.vision !== undefined) patch.vision = input.vision;
        if (input.flags !== undefined) patch.flags = input.flags;
        const finalToken =
          Object.keys(patch).length > 0
            ? (sceneState.updateToken(id, patch) ?? created)
            : created;
        const io = this.getSocketIO?.();
        if (io) {
          io.to(`scene:${sceneId}`).emit("tokenCreated", finalToken);
        }
        return finalToken;
      },
      update: async (sceneId, tokenId, patch) => {
        const sceneState = this.getSceneState ? this.getSceneState() : null;
        if (!sceneState) throw new Error("SceneState not available");
        const updated = sceneState.updateToken(tokenId, patch as Parameters<SceneState["updateToken"]>[1]);
        if (!updated) throw new Error(`Token "${tokenId}" not found`);
        const io = this.getSocketIO?.();
        if (io) {
          const ev: TokenUpdatedEvent = {
            type: "TokenUpdated",
            sceneId: updated.sceneId || sceneId,
            tokenId,
            patch: patch as TokenUpdatedEvent["patch"],
            _rev: updated._rev,
          };
          const sceneKey = `scene:${updated.sceneId}`;
          if (updated.hidden) {
            const room = io.sockets.adapter.rooms.get(sceneKey);
            if (room) {
              for (const sid of room) {
                const sock = io.sockets.sockets.get(sid);
                if (sock && isGmRole(sock.data.role)) {
                  sock.emit("event", ev);
                }
              }
            }
          } else {
            io.to(sceneKey).emit("event", ev);
          }
        }
        return updated;
      },
      delete: async (sceneId, tokenId) => {
        const sceneState = this.getSceneState ? this.getSceneState() : null;
        if (!sceneState) throw new Error("SceneState not available");
        const existing = sceneState.getToken(tokenId);
        if (!existing) throw new Error(`Token "${tokenId}" not found`);
        sceneState.deleteToken(tokenId);
        const io = this.getSocketIO?.();
        if (io) {
          const ev: TokenDeletedEvent = {
            type: "TokenDeleted",
            sceneId: existing.sceneId || sceneId,
            tokenId,
          };
          io.to(`scene:${existing.sceneId}`).emit("event", ev);
        }
      },
    };

    const rpc: ServerRpcAPI = {
      register: (method, handler) => {
        if (!isGenerationValid()) return;
        let map = this.rpcHandlers.get(extensionId);
        if (!map) {
          map = new Map();
          this.rpcHandlers.set(extensionId, map);
        }
        map.set(method, handler as RpcHandler<any, any>);
      },
    };

    const worldSettings: ServerWorldSettingsAPI = {
      get: async <T = unknown>(key: string): Promise<T | undefined> => {
        const store = this.getExtensionSettingsStore?.();
        if (!store) return undefined;
        return store.getWorld(extensionId, key) as T | undefined;
      },
      set: async <T = unknown>(key: string, value: T): Promise<void> => {
        const store = this.getExtensionSettingsStore?.();
        if (!store) throw new Error("ExtensionSettingsStore not available");
        store.setWorld(extensionId, key, value);
        this.getSocketIO?.()?.emit("worldSettingsUpdated", { extensionId, key, value });
      },
      getAll: async (): Promise<Record<string, unknown>> => {
        const store = this.getExtensionSettingsStore?.();
        if (!store) return {};
        return store.getWorldAll(extensionId);
      },
    };

    const extensions: ExtensionsRegistryAPI = {
      expose: (publicApi) => {
        if (!isGenerationValid()) return;
        this.exposedApis.set(extensionId, deepFreeze(publicApi));
      },
      get: <T extends object = Record<string, unknown>>(targetId: string): T | null => {
        return (this.exposedApis.get(targetId) as T | undefined) ?? null;
      },
    };

    const migrations: ServerExtensionAPI["migrations"] = {
      listBlocked: async () => {
        const db = this.getDocumentDb?.();
        if (!db) return [];
        return db
          .prepare(
            `SELECT doc_id as docId, doc_type as docType, prev_version as prevVersion, created_at as createdAt
             FROM document_migration_snapshots
             WHERE status = 'failed'
             ORDER BY created_at DESC
             LIMIT 50`,
          )
          .all() as Array<{
            docId: string;
            docType: string;
            prevVersion: number;
            createdAt: number;
          }>;
      },
      retry: async (docId) => this.migrateDocument(docId, {}),
      review: async (docId, patch) =>
        this.migrateDocument(docId, {
          skipSteps: new Set(patch.skipSteps),
          ...(patch.systemOverride !== undefined
            ? { systemOverride: patch.systemOverride }
            : {}),
        }),
    };

    const templates: ServerTemplatesAPI = {
      list: async (sceneId) => {
        const sceneState = this.getSceneState ? this.getSceneState() : null;
        const scene = sceneState?.getScene(sceneId);
        return scene?.system.templates ? [...scene.system.templates] : [];
      },
      create: async (sceneId, input) => {
        const sceneState = this.getSceneState ? this.getSceneState() : null;
        if (!sceneState) throw new Error("SceneState not available");
        const scene = sceneState.getScene(sceneId);
        if (!scene) throw new Error(`Scene "${sceneId}" not found`);
        const id = input.id?.trim() || `tpl-${randomUUID()}`;
        const existingList = scene.system.templates ?? [];
        const created: SceneTemplate = {
          id,
          kind: input.kind,
          x: input.x,
          y: input.y,
          angle: input.angle,
          distance: input.distance,
          color: input.color,
          ...(input.width !== undefined ? { width: input.width } : {}),
          ...(input.coneAngle !== undefined ? { coneAngle: input.coneAngle } : {}),
          ...(input.hidden !== undefined ? { hidden: input.hidden } : {}),
          ...(input.authorId !== undefined ? { authorId: input.authorId } : {}),
          ...(input.flags !== undefined
            ? { flags: mergeNamespacedFlags(undefined, extensionId, input.flags) }
            : {}),
        };
        const updatedScene = sceneState.patchSceneSystem(sceneId, {
          templates: [...existingList.filter((t) => t.id !== id), created],
        });
        if (updatedScene) emitSceneUpdated(this.getSocketIO?.(), updatedScene);
        return created;
      },
      update: async (sceneId, templateId, patch) => {
        const sceneState = this.getSceneState ? this.getSceneState() : null;
        if (!sceneState) throw new Error("SceneState not available");
        const scene = sceneState.getScene(sceneId);
        if (!scene) throw new Error(`Scene "${sceneId}" not found`);
        const existingList = scene.system.templates ?? [];
        const idx = existingList.findIndex((t) => t.id === templateId);
        if (idx < 0) throw new Error(`Template "${templateId}" not found`);
        const prev = existingList[idx]!;
        const next: SceneTemplate = {
          ...prev,
          ...(patch.kind !== undefined ? { kind: patch.kind } : {}),
          ...(patch.x !== undefined ? { x: patch.x } : {}),
          ...(patch.y !== undefined ? { y: patch.y } : {}),
          ...(patch.angle !== undefined ? { angle: patch.angle } : {}),
          ...(patch.distance !== undefined ? { distance: patch.distance } : {}),
          ...(patch.color !== undefined ? { color: patch.color } : {}),
          ...(patch.width !== undefined ? { width: patch.width } : {}),
          ...(patch.coneAngle !== undefined ? { coneAngle: patch.coneAngle } : {}),
          ...(patch.hidden !== undefined ? { hidden: patch.hidden } : {}),
          ...(patch.authorId !== undefined ? { authorId: patch.authorId } : {}),
          ...(patch.flags !== undefined
            ? { flags: mergeNamespacedFlags(prev.flags, extensionId, patch.flags) }
            : {}),
        };
        const nextList = [...existingList];
        nextList[idx] = next;
        const updatedScene = sceneState.patchSceneSystem(sceneId, { templates: nextList });
        if (updatedScene) emitSceneUpdated(this.getSocketIO?.(), updatedScene);
        return next;
      },
      delete: async (sceneId, templateId) => {
        const sceneState = this.getSceneState ? this.getSceneState() : null;
        if (!sceneState) throw new Error("SceneState not available");
        const scene = sceneState.getScene(sceneId);
        if (!scene) return false;
        const existingList = scene.system.templates ?? [];
        const nextList = existingList.filter((t) => t.id !== templateId);
        if (nextList.length === existingList.length) return false;
        const updatedScene = sceneState.patchSceneSystem(sceneId, { templates: nextList });
        if (updatedScene) emitSceneUpdated(this.getSocketIO?.(), updatedScene);
        return true;
      },
    };

    const events: ServerEventsAPI = {
      emit: (event, payload, opts) => {
        if (!event || typeof event !== "string") return;
        this.getEmitExtensionEvent?.()({ extensionId, event, payload }, opts?.to);
      },
    };

    const audio: ServerAudioAPI = {
      sfx: (url, opts) => {
        if (!url || typeof url !== "string") return;
        this.getEmitSfx?.()(
          {
            type: "AudioSfx",
            url,
            name: opts?.name ?? url,
            volume: typeof opts?.volume === "number" ? opts.volume : 1,
          },
          opts?.to,
        );
      },
    };

    const combat: ServerCombatAPI = {
      getActive: async (sceneId) => {
        const store = this.getDocumentStore ? (this.getDocumentStore() as DocumentStore | null) : null;
        if (!store) return null;
        const all = store.getByType<CombatSystem>("Combat");
        return (
          all.find(
            (c) =>
              c.system.active && (sceneId === undefined || c.system.sceneId === sceneId),
          ) ?? null
        );
      },
      updateCombatant: async (combatId, combatantId, patch) => {
        const store = this.getDocumentStore ? (this.getDocumentStore() as DocumentStore | null) : null;
        if (!store) return null;
        const existing = store.getById<CombatSystem>(combatId);
        if (!existing || existing.type !== "Combat") return null;
        const idx = existing.system.combatants.findIndex((c) => c.id === combatantId);
        if (idx < 0) return null;
        const prev = existing.system.combatants[idx]!;
        const nextCombatant = {
          ...prev,
          ...(patch.initiative !== undefined ? { initiative: patch.initiative } : {}),
          ...(patch.hidden !== undefined ? { hidden: patch.hidden } : {}),
          ...(patch.name !== undefined ? { name: patch.name } : {}),
          ...(patch.img !== undefined ? { img: patch.img } : {}),
          ...(patch.flags !== undefined
            ? { flags: mergeNamespacedFlags(prev.flags, extensionId, patch.flags) }
            : {}),
        };
        const nextCombatants = [...existing.system.combatants];
        nextCombatants[idx] = nextCombatant;
        const updatedDoc: CombatDoc = {
          ...existing,
          system: { ...existing.system, combatants: nextCombatants },
        };
        return updateDocumentWithHooks<CombatSystem>(updatedDoc, existing._rev, existing, {
          store,
          sceneState: this.getSceneState?.() ?? undefined,
          hooks: this.hooks,
          io: this.getSocketIO?.() ?? undefined,
          changedBy: { kind: "extension", extensionId },
        });
      },
      updateFlags: async (combatId, flags) => {
        const store = this.getDocumentStore ? (this.getDocumentStore() as DocumentStore | null) : null;
        if (!store) return null;
        const existing = store.getById<CombatSystem>(combatId);
        if (!existing || existing.type !== "Combat") return null;
        const updatedDoc: CombatDoc = {
          ...existing,
          flags: mergeNamespacedFlags(existing.flags, extensionId, flags),
        };
        return updateDocumentWithHooks<CombatSystem>(updatedDoc, existing._rev, existing, {
          store,
          sceneState: this.getSceneState?.() ?? undefined,
          hooks: this.hooks,
          io: this.getSocketIO?.() ?? undefined,
          changedBy: { kind: "extension", extensionId },
        });
      },
    };

    const api: ServerExtensionAPI = {
      documents,
      tokens,
      hooks,
      chat,
      dice,
      users,
      migrations,
      context: { extensionId },
      errors: { CommandRejection },
      rpc,
      worldSettings,
      extensions,
      templates,
      events,
      audio,
      combat,
    };

    return freezeServerAPI(api);
  }

  // Exposed publicly so documentsGate.ts can delegate to this single source
  // of truth. Both the extension API path (createScopedAPI) and the HTTP
  // route path (documentRoutes via documentsGate) use the same check.
  isTypeReady(type: string): boolean {
    const ownerId = this.documentTypeRegistry.get(type)?.extensionId;
    if (!ownerId) return true;
    return this.extensions.get(ownerId)?.state === "Active";
  }

  //  Shared body of retry/review/inspect. Serialized per-DOCUMENT via
  //  MigrationLock (§12) so a manual retry from /migrations, the eager loop
  //  and a lazy read can't interleave on the same doc — and so two users
  //  opening the same compendium entry share one migration instead of
  //  duplicating the work. Different documents run in parallel.
  //
  //  The read happens INSIDE the lock, and that is load-bearing: a caller
  //  that read the document before queueing is holding a snapshot that
  //  another caller may have just migrated. Passing that stale snapshot to
  //  runDocumentMigrations makes its "already at target?" check see the old
  //  version and re-run the whole chain over the fresh data — which is
  //  exactly the double migration the lock exists to prevent. The Paso 15
  //  code had this read outside the lock; it only became observable once a
  //  second concurrent path (lazy read) existed.
  getDocumentCreator(documentType: string): DocumentCreator | undefined {
    return this.documentCreators.get(documentType)?.fn;
  }

  async migrateDocument(
    docId: string,
    opts: { skipSteps?: Set<number>; systemOverride?: unknown } = {},
  ): Promise<MigrationResult> {
    const db = this.getDocumentDb?.();
    const store = this.getDocumentStore?.() as DocumentStore | undefined;
    if (!db || !store) {
      return { ok: false, atFrom: 0, atTo: 0, error: "document store unavailable" };
    }
    let result: RunMigrationsResult | undefined;
    // Early exits have to cross the lock boundary, so they travel as flags
    // resolved after it rather than as returns from inside the critical
    // section.
    let missing = false;
    let noChain: { version: number; type: string } | undefined;

    await this.migrationLock.runExclusive(docId, async () => {
      const doc = store.getById(docId);
      if (!doc) {
        missing = true;
        return;
      }
      const reg = this.migrationRegistry.get(doc.type);
      if (!reg) {
        noChain = { version: doc.schemaVersion, type: doc.type };
        return;
      }
      // Same cast and the same reasoning as the eager loop: the chain was
      // registered by an extension that typed it against ITS TSystem, and the
      // registry erases that at runtime. It is sound because the extension
      // owns the documentType, and registerMigrations refuses a chain for a
      // type it does not own.
      result = await runDocumentMigrations(
        db,
        doc as any,
        reg.chain as any,
        reg.targetVersion,
        opts,
      );
    });

    if (missing) {
      return { ok: false, atFrom: 0, atTo: 0, error: `Document ${docId} not found` };
    }
    if (noChain) {
      return {
        ok: false,
        atFrom: noChain.version,
        atTo: noChain.version,
        error: `No migration chain registered for documentType "${noChain.type}"`,
      };
    }
    if (!result) {
      const v = store.getById(docId)?.schemaVersion ?? 0;
      return { ok: false, atFrom: v, atTo: v, error: "lock failed" };
    }
    if (result.ok) {
      return { ok: true, fromVersion: result.fromVersion, toVersion: result.toVersion };
    }
    return {
      ok: false,
      atFrom: result.atFrom,
      atTo: result.atTo,
      error: result.error.message,
    };
  }

  //  The declared schemaVersion of a documentType — the single source of
  //  truth for "current", per §12 ("no está hardcodeada en ningún otro
  //  sitio — es el schemaVersion que la extensión ya declara en
  //  contributes.documentTypes"). DocumentStore's resolver and the import
  //  route both read it from here instead of touching the registry
  //  themselves, so there is one definition, not two that can drift.
  currentSchemaVersion(type: string): number | undefined {
    return this.documentTypeRegistry.get(type)?.type.schemaVersion;
  }

  //  Lazy migration trigger (§12): "entradas de compendio: lazy, al abrir
  //  cada una". Called from the two read paths that mean "the user is about
  //  to look at this document" — api.documents.get and GET /:id — plus the
  //  import route, which needs the source at its target version.
  //
  //  Returns the document to serve, NOT a MigrationResult: a failed
  //  migration is not an error for the reader. §15/Paso 15 fix that a broken
  //  chain blocks the document (migration_status='blocked' + snapshot) and
  //  leaves the extension Active; the reader gets the partially-migrated doc
  //  with that flag, and writes stay blocked by the existing 409 gate. Only
  //  a missing document is null.
  async migrateIfStale<T extends Document = Document>(
    docId: string,
  ): Promise<T | null> {
    const store = this.getDocumentStore?.() as DocumentStore | undefined;
    if (!store) return null;
    const before = store.getById(docId) as T | null;
    if (!before) return null;
    // No chain registered (base types like "Actor") → nothing to migrate.
    const reg = this.migrationRegistry.get(before.type);
    if (!reg) return before;
    if (before.schemaVersion >= reg.targetVersion) return before;
    await this.migrateDocument(docId);
    // Re-read: the runner writes the migrated system + version straight to
    // SQLite, so the pre-migration snapshot we started from is stale.
    return (store.getById(docId) as T | null) ?? before;
  }
}

//  typed error so the extension / route layer can distinguish gate
// failures from programmer errors. Reason + offending type or id flows
// through to whichever consumer called into the API.
export class DocumentGateError extends Error {
  constructor(
    public readonly reason: "extension-not-ready" | "migration-blocked",
    public readonly docType: string,
    public readonly docId?: string,
  ) {
    super(reason);
    this.name = "DocumentGateError";
  }
}
