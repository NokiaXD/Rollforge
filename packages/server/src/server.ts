import express, { type Express } from "express";
import { createServer, type Server as HttpServer } from "node:http";
import { randomBytes } from "node:crypto";
import { existsSync, readFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { Server as SocketIOServer } from "socket.io";
import { attachSync, type SyncDeps } from "./sync/socket";
import { SceneState } from "./sync/sceneState";
import { DocumentStore } from "./db/documentStore";
import { ChatStore, redactBlindRoll } from "./db/chatStore";
import { openWorldDb } from "./db/connection";
import { UsersStore } from "./auth/usersStore";
import { SessionsStore, SESSION_COOKIE, resolveSession } from "./auth/sessions";
import { LoginRateLimiter } from "./auth/rateLimit";
import { authMiddleware, parseCookies, requireAuth, requireGm } from "./auth/middleware";
import { createAuthRouter } from "./auth/routes";
import { createAssetsRouter, createUploadsRouter, rejectOversizedUpload } from "./uploads";
import { rejectDangerousJson } from "./security/inputGuard";
import { VERSION } from "./version";
import { createDocumentRouter } from "./db/documentRoutes";
import { emitDocumentEvent } from "./db/documentOperations";
import { createDocumentTypesRouter } from "./db/documentTypesRoute";
import { createExtensionSourcesRouter } from "./db/extensionSourcesRouter";
import { createExtensionAssetsRouter } from "./db/extensionAssetsRouter";
import { ExtensionSettingsStore } from "./db/extensionSettingsStore";
import { createExtensionSettingsRouter, createWorldSettingsRouter } from "./db/extensionSettingsRouter";
import { createExtensionRpcRouter } from "./extensions/rpcRouter";
import { createExtensionManageRouter } from "./extensions/manageRouter";
import { createExtensionLibsRouter, injectProductionImportMap } from "./db/extensionLibsRouter";
import { createWorldsRouter } from "./db/worldsRouter";
import { packWorldArchive, parseWorldArchive, writeUnpackedWorld } from "./db/worldArchive";
import type { Database as DB } from "better-sqlite3";
import { ExtensionManager, type ExtensionEntry } from "./extensions/manager";
import { loadExtensions, type WorldExtensionFilter } from "./extensions/loader";
import { ChatCommandRegistry } from "./extensions/registry";
import * as chatDice from "./extensions/builtins/chatDice";
import * as migrationsBuiltin from "./extensions/builtins/migrations";
import { HooksEngine, type ChatSendOptions, type EventAudience } from "@rollforge/extension-api";
import { createNodeRecursionTracker } from "./extensions/recursionTracker";
import { invocationStorage } from "./sync/invocationContext";
import {
  isGmRole,
  normalizeWorldPermissions,
  type ChatMessageEvent,
  type Document,
  type ExtensionRealtimeEvent,
  type RollActor,
  type UserRole,
} from "@rollforge/protocol";

function emitToAudience(
  io: SocketIOServer,
  eventName: string,
  payload: unknown,
  to: EventAudience = "world",
): void {
  if (to === "world") {
    io.to("world").emit(eventName, payload);
    return;
  }
  if (to === "gm" || to === "players") {
    for (const s of io.sockets.sockets.values()) {
      const d = s.data as { role?: UserRole | null };
      const gm = isGmRole(d.role);
      if ((to === "gm" && gm) || (to === "players" && !gm)) {
        s.emit(eventName, payload);
      }
    }
    return;
  }
  if ("sceneId" in to) {
    io.to(`scene:${to.sceneId}`).emit(eventName, payload);
    return;
  }
  const uniqueUsers = [...new Set(to.users.filter((u) => typeof u === "string" && u.length > 0))];
  if (uniqueUsers.length === 0) return;
  let emitter = io.to(`user:${uniqueUsers[0]}`);
  for (let i = 1; i < uniqueUsers.length; i++) {
    emitter = emitter.to(`user:${uniqueUsers[i]}`);
  }
  emitter.emit(eventName, payload);
}

function emitChatEventToAudience(
  io: SocketIOServer,
  eventName: "chatMessage" | "chatMessageUpdated",
  ev: ChatMessageEvent,
): void {
  const rollMode = ev.rollMode ?? "public";
  if (rollMode === "public") {
    io.to("world").emit(eventName, ev);
    return;
  }
  if (rollMode === "self") {
    io.to(`user:${ev.userId}`).emit(eventName, ev);
    return;
  }
  // gm or blind: deliver full message to GMs; sender gets full for gm, redacted for blind.
  for (const s of io.sockets.sockets.values()) {
    const d = s.data as { userId?: string; role?: UserRole | null };
    if (isGmRole(d.role)) {
      s.emit(eventName, ev);
    } else if (d.userId === ev.userId) {
      s.emit(eventName, rollMode === "blind" ? redactBlindRoll(ev) : ev);
    }
  }
}

export interface AuthOpts {
  users?: UsersStore | null;
  sessions?: SessionsStore | null;
  rateLimiter?: LoginRateLimiter;
  cookieSecure?: boolean;
  setupToken?: string | null;
  sync?: Partial<SyncDeps>;
}

export interface RollforgeServerOpts {
  sync?: Partial<SyncDeps>;
  store?: DocumentStore | null;
  chatStore?: ChatStore | null;
  users?: UsersStore | null;
  auth?: AuthOpts | null;
  dataDir?: string;
  /**
   *  Where uploaded images land. Defaults to `<dataDir>/uploads` (process-global).
   *  main.ts passes `<dataDir>/worlds/<id>/assets` so a campaign's images travel
   *  with its .db. URLs are `/uploads/<hash>.<ext>` either way, so no document has
   *  to be rewritten when this moves.
   */
  uploadsDir?: string;
  dbPath?: string;
  clientDistDir?: string | null;
  registerBuiltins?: boolean;
  extensionsDir?: string;
  activationTimeoutMs?: number;
  worldId?: string;
  worldFilter?: WorldExtensionFilter;
  onLaunchWorld?: (worldId: string) => Promise<void> | void;
}

export interface RollforgeServer {
  app: Express;
  http: HttpServer;
  io: SocketIOServer;
  state: SceneState;
  store: DocumentStore | null;
  chatStore: ChatStore | null;
  users: UsersStore | null;
  sessions: SessionsStore | null;
  extensions: ExtensionManager;
  hooks: HooksEngine;
  close: () => Promise<void>;
}

const BUILTINS: ExtensionEntry[] = [chatDice, migrationsBuiltin];

export function createRollforgeServer(opts: RollforgeServerOpts = {}): RollforgeServer {
  const app = express();
  const http = createServer(app);
  const io = new SocketIOServer(http, { cors: { origin: true, credentials: true } });

  // Must run before express.json: the point is to refuse oversized bodies before
  // they are buffered.
  app.use("/api/uploads", rejectOversizedUpload);
  app.use(express.json({ limit: "12mb" }));
  app.use(rejectDangerousJson);

  const authEnabled = opts.auth !== null;
  const authCfg = opts.auth ?? {};
  const dataDir = opts.dataDir ?? "data";
  const uploadsDir = opts.uploadsDir ?? join(dataDir, "uploads");
//  nosniff is the layer that survives a bug in our own sniffing: it stops the
//  browser from guessing a type for these bytes.
const staticUploads = express.static(uploadsDir, {
  maxAge: "365d",
  immutable: true,
  setHeaders: (res) => res.setHeader("X-Content-Type-Options", "nosniff"),
});

  let worldDb: DB | null = null;
  let store: DocumentStore | null;
  let chatStore: ChatStore | null;

  const autoBuild = opts.store === undefined && opts.chatStore === undefined;
  if (autoBuild) {
    const dbPath = join(dataDir, "world.db");
    worldDb = openWorldDb(dbPath);
    store = new DocumentStore(worldDb);
    chatStore = new ChatStore(worldDb);
  } else {
    store = opts.store ?? null;
    chatStore = opts.chatStore ?? null;
  }

  const activeDb = worldDb ?? store?.getDb() ?? null;
  const extensionSettingsStore = activeDb ? new ExtensionSettingsStore(activeDb) : null;
  const state = new SceneState({ store: store ?? undefined });

  const users: UsersStore | null = authEnabled
    ? (authCfg.users ?? new UsersStore(`${dataDir}/users.db`))
    : (opts.users ?? null);

  // Sessions live in their own db because users are global to the install, not
  // per-world. Revoking is a DELETE, which a stateless JWT cannot do.
  const sessions: SessionsStore | null = authEnabled
    ? (authCfg.sessions ?? new SessionsStore(`${dataDir}/sessions.db`))
    : null;

  const hooks = new HooksEngine({ recursionTracker: createNodeRecursionTracker() });
  const commandRegistry = new ChatCommandRegistry();

  const extensions = new ExtensionManager({
    hooks,
    commandRegistry,
    activationTimeoutMs: opts.activationTimeoutMs,
    getDocumentDb: () => worldDb,
    getSceneState: () => state,
    getSocketIO: () => io,
    getUsersAPI: () => ({
      findByName: (name: string) => {
        const target = name.trim().toLowerCase();
        if (!target) return null;
        const matches = new Map<string, string>();
        for (const s of io.sockets.sockets.values()) {
          const d = s.data as { userId?: string; username?: string };
          if (d.username && d.userId && d.username.toLowerCase() === target) {
            matches.set(d.userId, d.username);
          }
        }
        if (matches.size === 1) {
          const [id, username] = matches.entries().next().value!;
          return { id, name: username };
        }
        return null;
      },
      getById: (id: string) => {
        if (!id) return null;
        for (const s of io.sockets.sockets.values()) {
          const d = s.data as { userId?: string; username?: string; role?: UserRole | null };
          if (d.userId === id) {
            return {
              id: d.userId,
              name: d.username ?? d.userId,
              role: d.role ?? null,
            };
          }
        }
        return null;
      },
      listOnline: () => {
        const byId = new Map<string, { id: string; name: string; role: UserRole | null }>();
        for (const s of io.sockets.sockets.values()) {
          const d = s.data as { userId?: string; username?: string; role?: UserRole | null };
          if (d.userId && !byId.has(d.userId)) {
            byId.set(d.userId, {
              id: d.userId,
              name: d.username ?? d.userId,
              role: d.role ?? null,
            });
          }
        }
        return [...byId.values()];
      },
    }),
    getDocumentsAPI: () => ({
      get: async <T extends Document = Document>(id: string) =>
        (store ? ((store.getById(id) as T | null) ?? null) : null),
      // Extension writes must reach connected clients the same way the HTTP
      // routes do — /compendio load goes through here, and without the emit
      // the panel stays empty until the next full reload.
      create: async <T extends Document>(input: Omit<T, "_rev">) => {
        if (!store) throw new Error("DocumentStore unavailable");
        const doc = store.save(input as any) as any;
        emitDocumentEvent(io, "created", doc, undefined, (pid) => store.getById(pid));
        return doc;
      },
      update: async <T extends Document>(id: string, patch: Partial<T>) => {
        if (!store) throw new Error("DocumentStore unavailable");
        const existing = store.getById(id);
        if (!existing) throw new Error(`Document ${id} not found`);
        const doc = store.update({ ...existing, ...patch } as any, existing._rev) as any;
        emitDocumentEvent(io, "updated", doc, existing, (pid) => store.getById(pid));
        return doc;
      },
      delete: async (id: string) => {
        if (!store) throw new Error("DocumentStore unavailable");
        const existing = store.getById(id);
        store.delete(id);
        if (existing) {
          emitDocumentEvent(io, "deleted", existing, existing, (pid) => store.getById(pid));
        }
      },
    }),
    getDocumentStore: () => store,
    getChatStore: () => chatStore,
    getExtensionSettingsStore: () => extensionSettingsStore,
    getEmitExtensionEvent: () => (ev: ExtensionRealtimeEvent, to?: EventAudience) => {
      emitToAudience(io, "extensionEvent", ev, to);
    },
    getEmitSfx: () => (
      payload: { type: "AudioSfx"; url: string; name: string; volume: number },
      to?: EventAudience,
    ) => {
      emitToAudience(io, "event", payload, to);
    },
    getEmitChatUpdate: () => (ev: ChatMessageEvent) => {
      emitChatEventToAudience(io, "chatMessageUpdated", ev);
    },
    getEmitChatDelete: () => (id: string) => {
      io.to("world").emit("chatMessageDeleted", { type: "ChatMessageDeleted", id });
    },
    getChatSendHandler: () => async (message: string, chatOpts?: ChatSendOptions) => {
      const current = invocationStorage.getStore();
      const senderUserId = current?.userId ?? "system";
      const senderUsername = current?.username ?? "System";
      const senderRole = current?.role ?? "GM";
      const now = Date.now();
      const flags = chatOpts?.flags as Record<string, Record<string, unknown>> | undefined;

      if (chatOpts?.kind === "whisper") {
        let recipientUsername: string | undefined;
        if (chatOpts.to) {
          for (const s of io.sockets.sockets.values()) {
            const d = s.data as { userId?: string; username?: string };
            if (d.userId === chatOpts.to || d.username === chatOpts.to) {
              recipientUsername = d.username ?? d.userId;
              break;
            }
          }
        }
        const whisperToName = recipientUsername ?? chatOpts.to;
        let ev: ChatMessageEvent;
        if (chatStore) {
          ev = chatStore.append({
            userId: senderUserId,
            username: senderUsername,
            role: senderRole,
            kind: "chat",
            text: message,
            ...(whisperToName ? { whisperTo: whisperToName } : {}),
            ...(chatOpts.card ? { card: chatOpts.card } : {}),
            ...(flags ? { flags } : {}),
            createdAt: now,
          });
        } else {
          ev = {
            type: "ChatMessage",
            seq: 0,
            id: `w-${now}-${senderUserId}`,
            userId: senderUserId,
            username: senderUsername,
            role: senderRole,
            kind: "chat",
            text: message,
            createdAt: now,
            ...(whisperToName ? { whisperTo: whisperToName } : {}),
            ...(chatOpts.card ? { card: chatOpts.card } : {}),
            ...(flags ? { flags } : {}),
          };
        }
        let emitter = io.to(`user:${senderUserId}`);
        if (chatOpts.to) {
          emitter = emitter.to(`user:${chatOpts.to}`);
        }
        if (whisperToName && whisperToName !== chatOpts.to) {
          emitter = emitter.to(`user:${whisperToName}`);
        }
        emitter.emit("chatMessage", ev);
        return ev;
      }

      if (chatOpts?.kind === "roll") {
        if (!chatStore) return null;
        let rollActor: RollActor;
        if (chatOpts.actor) {
          rollActor = chatOpts.actor;
        } else if (current?.actor?.type === "character") {
          const charDoc = store ? store.getById(current.actor.characterId) : null;
          rollActor = {
            type: "character",
            characterId: current.actor.characterId,
            name: charDoc?.name ?? "(unknown)",
          };
        } else {
          rollActor = {
            type: "user",
            userId: senderUserId,
            name: senderUsername,
          };
        }

        const rollMode = chatOpts.rollMode ?? "public";
        const ev = chatStore.append({
          userId: senderUserId,
          username: senderUsername,
          role: senderRole,
          kind: "roll",
          text: message,
          rolls: chatOpts.rolls ?? chatOpts.result?.terms?.map((t: any) => t.roll),
          result: chatOpts.result,
          actor: rollActor,
          rollMode,
          ...(chatOpts.card ? { card: chatOpts.card } : {}),
          ...(flags ? { flags } : {}),
          createdAt: now,
        });
        emitChatEventToAudience(io, "chatMessage", ev);
        return ev;
      }

      if (!chatStore) return null;
      const ev = chatStore.append({
        userId: senderUserId,
        username: senderUsername,
        role: senderRole,
        kind: "chat",
        text: message,
        ...(chatOpts?.card ? { card: chatOpts.card } : {}),
        ...(flags ? { flags } : {}),
        createdAt: now,
      });
      emitChatEventToAudience(io, "chatMessage", ev);
      return ev;
    },
  });

  //  Single wiring point for "what is the current schemaVersion of a type".
  //  It has to happen after the manager exists (the manager owns the
  //  registry) but before any document is written, and it covers both
  //  construction paths: the store this server built at :85 and the one
  //  main.ts hands in. §12: the number comes from the extension's
  //  contributes.documentTypes, nowhere else.
  if (store) {
    store.setSchemaVersionResolver((type) => extensions.currentSchemaVersion(type));
  }

  const shouldRegisterBuiltins = opts.registerBuiltins ?? true;
  if (shouldRegisterBuiltins) {
    for (const b of BUILTINS) {
      const r = extensions.registerExtension(b);
      if (!r.ok) {
        console.error(`[extensions] builtin "${b.manifest.id}" rejected: ${r.reason}`);
      }
    }
  }

  // /migrations is a builtin (packages/server/src/extensions/builtins/migrations.ts)
  // — it consumes the narrow api.migrations surface (listBlocked/retry/review)
  // and goes through the normal register → activate lifecycle so the builtins
  // lint boundary keeps privileged code inside the same fence as everything
  // else.

  // Disk extensions must be registered before the first activation dispatch,
  // otherwise an `onReady` extension is never seen.
  const extensionsDir =
    opts.extensionsDir ?? process.env.ROLLFORGE_EXTENSIONS ?? join(dataDir, "extensions");
  void loadExtensions(extensions, extensionsDir, opts.worldFilter)
    .then((r) => {
      if (r.loaded.length || r.failed.length) {
        console.log(
          `[extensions] ${extensionsDir}: ${r.loaded.length} loaded, ${r.failed.length} failed`,
        );
      }
    })
    .then(() => extensions.dispatchActivationEvent("onReady"));

  if (authEnabled && users && sessions) {
    const limiter = authCfg.rateLimiter ?? new LoginRateLimiter();
    let setupToken: string | null =
      authCfg.setupToken !== undefined
        ? authCfg.setupToken
        : process.env.ROLLFORGE_SETUP_TOKEN ?? null;
    if (
      authCfg.setupToken === undefined &&
      !setupToken &&
      process.env.NODE_ENV === "production" &&
      users.isFirstUser()
    ) {
      setupToken = randomBytes(16).toString("hex");
      console.log(`[rollforge/auth] One-time setup token for initial GM: ${setupToken}`);
    }

    const onUserRoleChanged = (username: string, role: UserRole) => {
      const gm = isGmRole(role);
      const activeSceneId = state.getActiveSceneId();
      for (const s of io.sockets.sockets.values()) {
        const d = s.data as {
          authSession?: { sub: string; role: UserRole };
          userId?: string;
          role?: UserRole | null;
          username?: string;
        };
        if (d.authSession?.sub !== username) continue;
        d.authSession.role = role;
        d.role = role;
        s.emit("you", {
          userId: d.userId ?? username,
          role,
          username: d.username ?? username,
          coreVersion: VERSION,
        });
        if (!gm) {
          for (const room of s.rooms) {
            if (room.startsWith("scene:") && room !== `scene:${activeSceneId}`) {
              s.leave(room);
            }
          }
          s.emit("event", { type: "ActiveSceneChanged", sceneId: activeSceneId });
        }
      }
    };

    const onUserRevoked = (username: string, reason: "password-changed" | "deleted") => {
      for (const s of io.sockets.sockets.values()) {
        const d = s.data as { authSession?: { sub: string } };
        if (d.authSession?.sub !== username) continue;
        s.emit("sessionRevoked", { reason });
        s.disconnect(true);
      }
    };

    app.use(authMiddleware(users, sessions));
    app.use(
      "/api/auth",
      createAuthRouter({
        users,
        sessions,
        rateLimiter: limiter,
        cookieSecure: authCfg.cookieSecure,
        setupToken,
        onUserRoleChanged,
        onUserRevoked,
      }),
    );

    app.use("/uploads", staticUploads);
    app.use("/api/uploads", createUploadsRouter({ dir: uploadsDir }));
    app.use("/api/assets", createAssetsRouter({ dir: uploadsDir }));
    app.use("/api/documents", createDocumentRouter({ store, io, extensionManager: extensions, sceneState: state, hooks, gateSceneActive: true }));
    app.use("/api/document-types", createDocumentTypesRouter({ extensionManager: extensions }));
    app.use("/api/extension-sources", createExtensionSourcesRouter({ extensionManager: extensions }));
    app.use("/api/extension-assets", createExtensionAssetsRouter({ extensionManager: extensions }));
    app.use("/api/extension-settings", createExtensionSettingsRouter({ store: extensionSettingsStore }));
    app.use("/api/world-settings", createWorldSettingsRouter({ store: extensionSettingsStore, io }));
    app.use("/api/extensions", createExtensionRpcRouter({ extensionManager: extensions }));
    app.use("/api/extensions-manage", createExtensionManageRouter({ extensionManager: extensions }));
    app.use("/api/extension-libs", createExtensionLibsRouter());
    app.use(
      "/api/worlds",
      createWorldsRouter({
        dataDir,
        extensionsDir,
        getActiveWorldId: () => opts.worldId ?? "default",
        onLaunchWorld: opts.onLaunchWorld,
      }),
    );

    io.use((socket, next) => {
      const cookies = parseCookies(socket.handshake.headers.cookie);
      const session = resolveSession(sessions, users, cookies[SESSION_COOKIE]);
      socket.data.authSession = session;
      socket.data.role = session?.role ?? null;
      socket.data.username = session?.sub ?? null;
      next();
    });

    attachSync(io, {
      state,
      resolveUserId: (socket) => socket.data.authSession?.sub ?? `user-${socket.id}`,
      resolveRole: (socket) => socket.data.role ?? null,
      resolveUsername: (socket) =>
        socket.data.username ?? socket.data.authSession?.sub ?? `user-${socket.id}`,
      gateSceneActive: true,
      chatStore,
      users,
      documents: store,
      extensionManager: extensions,
      hooks,
      getWorldPermissions: () =>
        normalizeWorldPermissions(extensionSettingsStore?.getWorld("core", "worldPermissions")),
      ...authCfg.sync,
    });
  } else {
    app.use("/uploads", staticUploads);
    app.use("/api/uploads", createUploadsRouter({ dir: uploadsDir }));
    app.use("/api/assets", createAssetsRouter({ dir: uploadsDir }));
    app.use("/api/documents", createDocumentRouter({ store, io, extensionManager: extensions, sceneState: state, hooks }));
    app.use("/api/document-types", createDocumentTypesRouter({ extensionManager: extensions }));
    app.use("/api/extension-sources", createExtensionSourcesRouter({ extensionManager: extensions }));
    app.use("/api/extension-assets", createExtensionAssetsRouter({ extensionManager: extensions }));
    app.use("/api/extension-settings", createExtensionSettingsRouter({ store: extensionSettingsStore }));
    app.use("/api/world-settings", createWorldSettingsRouter({ store: extensionSettingsStore, io }));
    app.use("/api/extensions", createExtensionRpcRouter({ extensionManager: extensions }));
    app.use("/api/extensions-manage", createExtensionManageRouter({ extensionManager: extensions }));
    app.use("/api/extension-libs", createExtensionLibsRouter());
    app.use(
      "/api/worlds",
      createWorldsRouter({
        dataDir,
        extensionsDir,
        getActiveWorldId: () => opts.worldId ?? "default",
        onLaunchWorld: opts.onLaunchWorld,
      }),
    );
    attachSync(io, {
      state,
      users,
      documents: store,
      chatStore,
      extensionManager: extensions,
      hooks,
      getWorldPermissions: () =>
        normalizeWorldPermissions(extensionSettingsStore?.getWorld("core", "worldPermissions")),
      ...opts.sync,
    });
  }

  app.get("/api/world/export", requireAuth, requireGm, async (_req, res) => {
    const activeDb = worldDb ?? store?.getDb() ?? null;
    if (!activeDb) {
      res.status(503).json({ error: "world-db-unavailable" });
      return;
    }
    try {
      const archive = await packWorldArchive(activeDb, uploadsDir);
      res.setHeader("Content-Type", "application/gzip");
      res.setHeader("Content-Disposition", 'attachment; filename="rollforge-world.tar.gz"');
      res.send(archive);
    } catch (err) {
      res.status(500).json({ error: err instanceof Error ? err.message : "export-failed" });
    }
  });

  app.post(
    "/api/world/import",
    requireAuth,
    requireGm,
    express.raw({ type: ["application/gzip", "application/x-gzip", "application/octet-stream"], limit: "100mb" }),
    (req, res) => {
      if (!Buffer.isBuffer(req.body) || req.body.length === 0) {
        res.status(400).json({ error: "missing-archive" });
        return;
      }
      const targetDbPath = opts.dbPath ?? join(dataDir, "world.db");
      try {
        const unpacked = parseWorldArchive(req.body);
        // Close open DB handles before replacing the file on disk (prevents EBUSY on Windows).
        const activeDb = worldDb ?? store?.getDb() ?? null;
        if (activeDb && activeDb.open) {
          activeDb.close();
        }
        writeUnpackedWorld(unpacked, targetDbPath, uploadsDir);
        const reopened = openWorldDb(targetDbPath);
        if (worldDb) worldDb = reopened;
        if (store) store.reattach(reopened);
        if (chatStore) chatStore.reattach(reopened);
        state.reloadFromStore?.();
        res.json({ ok: true, assetsCount: unpacked.assets.length });
      } catch (err) {
        res.status(400).json({ error: err instanceof Error ? err.message : "import-failed" });
      }
    },
  );

  app.get("/api/health", (_req, res) => {
    res.json({ ok: true });
  });

  // Production client static serving (when packages/client/dist is built).
  const defaultDist = resolve(dirname(fileURLToPath(import.meta.url)), "../../client/dist");
  const distDir = opts.clientDistDir === undefined ? defaultDist : opts.clientDistDir;
  if (distDir && existsSync(join(distDir, "index.html"))) {
    const rawHtml = readFileSync(join(distDir, "index.html"), "utf8");
    const prodHtml = injectProductionImportMap(rawHtml);
    app.use(express.static(distDir, { index: false }));
    app.get("*", (req, res, next) => {
      if (req.path.startsWith("/api/") || req.path.startsWith("/uploads/") || req.path.startsWith("/socket.io/")) {
        next();
        return;
      }
      res.setHeader("Content-Type", "text/html; charset=utf-8");
      res.send(prodHtml);
    });
  }

  return {
    app,
    http,
    io,
    state,
    store,
    chatStore,
    users,
    sessions,
    extensions,
    hooks,
    close: async () => {
      const allExts = Array.from(extensions["extensions"].keys());
      for (const id of allExts) {
        await extensions.deactivateExtension(id);
      }
      return new Promise<void>((resolve) => {
        io.close();
        http.close(() => {
          users?.close();
          sessions?.close();
          opts.store?.close();
          opts.chatStore?.close();
          worldDb?.close();
          resolve();
        });
      });
    },
  };
}

export function listen(server: RollforgeServer, port: number): Promise<number> {
  return new Promise((resolve) => {
    server.http.listen(port, () => {
      const addr = server.http.address();
      const actual = typeof addr === "object" && addr ? addr.port : port;
      resolve(actual);
    });
  });
}
