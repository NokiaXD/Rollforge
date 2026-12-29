import { randomUUID } from "node:crypto";
import type { Server as SocketIOServer, Socket } from "socket.io";
import {
  isGmRole,
  type ActiveSceneChangedEvent,
  ChatHistoryEvent,
  ChatMessageEvent,
  Document,
  DragLockAcquiredEvent,
  DragLockReleasedEvent,
  FolderCreatedEvent,
  FolderDeletedEvent,
  FolderUpdatedEvent,
  Intent,
  type IntentAck,
  OwnershipLevel,
  SceneCreatedEvent,
  SceneDeletedEvent,
  SceneUpdatedEvent,
  TargetsUpdatedEvent,
  TokenPositionDiff,
  TokenDeletedEvent,
  TokenUpdatedEvent,
  TokenBar,
  RollActorRef,
  PreChatMessagePayload,
  UserRole,
  type WorldPermissions,
} from "@rollforge/protocol";
import type { SceneState, TokenRecord } from "./sceneState";
import type { ChatStore } from "../db/chatStore";
import type { DocumentStore } from "../db/documentStore";
import { updateDocumentWithHooks } from "../db/documentOperations";
import {
  authorizeAction,
  canRollAsCharacter,
  levelSatisfies,
  requiredLevelFor,
  type ActionType,
} from "../security/authorize";
import {
  effectiveTokenOwnershipLevel,
  emitFolderEventToWorld,
  emitSceneEventToWorld,
  emitTokenCreatedToScene,
  emitTokenUpdatedToScene,
  redactCombatDocForRecipient,
  redactSceneSystemForRecipient,
  redactTokenForRecipient,
} from "../security/redaction";
import type { CombatDoc, CombatSystem } from "@rollforge/protocol";
import { resolveChatMessage } from "../chat/resolve";
import { MAX_LEN_MESSAGE, HISTORY_PAGE } from "../dice/adapter";
import type { UsersStore } from "../auth/usersStore";
import type { ExtensionManager } from "../extensions/manager";
import { CommandRejection, type HooksEngine } from "@rollforge/extension-api";
import { invocationStorage } from "./invocationContext";
import { handleCombatIntent } from "./combatHandlers";
import { handleSceneLayerIntent } from "./sceneLayerHandlers";
import { createAudioState, handleCampaignIntent } from "./campaignHandlers";
import { movementBlockedByWall } from "./wallCollision";
import { nextNpcTokenName } from "./tokenNaming";
import { findDangerousPayloadIssue } from "../security/inputGuard";
import { VERSION } from "../version";

export interface SyncDeps {
  state: SceneState;
  resolveUserId?: (socket: Socket) => string;
  resolveRole?: (socket: Socket) => UserRole | null;
  resolveUsername?: (socket: Socket) => string;
  moveHzCap?: number;
  gateSceneActive?: boolean;
  chatStore: ChatStore | null;
  users?: UsersStore | null;
  documents?: DocumentStore | null;
  extensionManager?: ExtensionManager;
  hooks?: HooksEngine;
  getWorldPermissions?: (() => WorldPermissions) | undefined;
}

interface ClientMoveBucket {
  windowStart: number;
  count: number;
}

interface ChatBucket {
  tokens: number;
  lastRefill: number;
}

const CHAT_RATE_CAP = 5;
const CHAT_RATE_INTERVAL_MS = 1000;

function consumeChatToken(buckets: Map<string, ChatBucket>, userId: string, now: number): boolean {
  let b = buckets.get(userId);
  if (!b) {
    b = { tokens: CHAT_RATE_CAP, lastRefill: now };
    buckets.set(userId, b);
  }
  const elapsed = now - b.lastRefill;
  if (elapsed >= CHAT_RATE_INTERVAL_MS) {
    b.tokens = CHAT_RATE_CAP;
    b.lastRefill = now;
  }
  if (b.tokens <= 0) return false;
  b.tokens -= 1;
  return true;
}

export function attachSync(io: SocketIOServer, deps: SyncDeps): void {
  const {
    state,
    resolveUserId,
    resolveRole,
    resolveUsername,
    moveHzCap = 0,
    gateSceneActive = false,
    chatStore,
    users = null,
    documents = null,
    extensionManager,
    hooks,
    getWorldPermissions,
  } = deps;
  const moveBuckets = new Map<string, ClientMoveBucket>();
  const chatBuckets = new Map<string, ChatBucket>();
  const audioState = createAudioState();

  io.on("connection", (socket) => {
    const userId = resolveUserId ? resolveUserId(socket) : `user-${socket.id}`;
    const role = resolveRole ? resolveRole(socket) : (socket.data.role ?? null);
    const isGM = isGmRole(role);
    const username = resolveUsername ? resolveUsername(socket) : userId;
    socket.data.userId = userId;
    socket.data.role = role;
    socket.data.username = username;

    socket.join("world");
    socket.join(`user:${userId}`);
    socket.join(`user:${username}`);

    if (chatStore) {
      const messages = chatStore.recent(HISTORY_PAGE, {
        forUser: { userId, username, isGM },
      });
      const history: ChatHistoryEvent = { type: "ChatHistory", messages };
      socket.emit("chatHistory", history);
    }
    socket.emit("you", { userId, role, username, coreVersion: VERSION });
    socket.emit("event", {
      type: "ActiveSceneChanged",
      sceneId: state.getActiveSceneId(),
    } satisfies ActiveSceneChangedEvent);
    for (const folder of state.listFolders()) {
      if (gateSceneActive && !isGM && folder.system.scope === "Scene") continue;
      socket.emit("event", {
        type: "FolderCreated",
        folderId: folder.id,
        name: folder.name,
        ...(folder.system.scope !== undefined ? { scope: folder.system.scope } : {}),
        ...(folder.system.parent !== undefined ? { parent: folder.system.parent } : {}),
        _rev: folder._rev,
      } satisfies FolderCreatedEvent);
    }
    if (audioState.ambient) {
      socket.emit("event", {
        type: "AudioState",
        state: { ambient: { ...audioState.ambient } },
      });
    }
    const activeSceneId = state.getActiveSceneId();
    for (const scene of state.listScenes()) {
      if (gateSceneActive && !isGM && scene.id !== activeSceneId) continue;
      socket.emit("event", {
        type: "SceneCreated",
        sceneId: scene.id,
        name: scene.name,
        system: redactSceneSystemForRecipient(scene.system, isGM),
        ...(scene.img !== undefined ? { img: scene.img } : {}),
        ...(scene.system.folder !== undefined && scene.system.folder !== null ? { folder: scene.system.folder } : {}),
        _rev: scene._rev,
      } satisfies SceneCreatedEvent);
    }

    socket.on(
      "joinScene",
      (
        sceneId: string,
        ack?: (payload: {
          tokens: ReturnType<SceneState["getSceneTokens"]>;
          targets: Record<string, string[]>;
        }) => void,
      ) => {
        if (typeof sceneId !== "string" || !sceneId) return;
        if (gateSceneActive && !isGM && sceneId !== state.getActiveSceneId()) {
          ack?.({ tokens: [], targets: {} });
          return;
        }
        socket.join(`scene:${sceneId}`);
        const getDoc = documents ? (pid: string) => documents.getById(pid) : undefined;
        const rawTokens = state.getSceneTokens(sceneId, isGM);
        const visibleTokens = rawTokens
          .map((t) => redactTokenForRecipient(t, { userId, isGM }, getDoc))
          .filter((t): t is TokenRecord => t !== null);
        ack?.({
          tokens: visibleTokens,
          targets: state.getSceneTargets(sceneId, isGM),
        });
      },
    );

    socket.on("leaveScene", (sceneId: string) => {
      if (typeof sceneId !== "string") return;
      socket.leave(`scene:${sceneId}`);
      for (const cleared of state.clearUserTargets(userId, sceneId)) {
        const ev: TargetsUpdatedEvent = {
          type: "TargetsUpdated",
          sceneId: cleared.sceneId,
          userId: cleared.userId,
          tokenIds: [],
        };
        io.to(`scene:${cleared.sceneId}`).emit("event", ev);
      }
    });

    socket.on("createToken", (payload: { sceneId: string; x?: number; y?: number; w?: number; h?: number; actorId?: string }) => {
      if (!payload || typeof payload.sceneId !== "string") return;
      if (gateSceneActive && !isGM && payload.sceneId !== state.getActiveSceneId()) return;
      let actorDoc: Document | null = null;
      if (typeof payload.actorId === "string" && documents) {
        actorDoc = documents.getById(payload.actorId);
        if (!actorDoc || !canRollAsCharacter(userId, actorDoc, isGM, (pid) => documents.getById(pid))) {
          return;
        }
      }
      const id = `tok-${randomUUID()}`;
      let token = state.createToken(
        id,
        payload.sceneId,
        payload.x ?? 0,
        payload.y ?? 0,
        payload.w ?? 1,
        payload.h ?? 1,
        actorDoc ? { ...actorDoc.ownership } : undefined,
      );
      if (actorDoc) {
        const hasPlayerOwner = Object.entries(actorDoc.ownership ?? {}).some(
          ([k, v]) => k !== "default" && v === "OWNER",
        );
        const tokenName = hasPlayerOwner
          ? actorDoc.name
          : nextNpcTokenName(
              actorDoc.name,
              state
                .getSceneTokens(payload.sceneId, true)
                .filter((t) => t.id !== id && typeof t.name === "string")
                .map((t) => t.name as string),
            );
        token =
          state.updateToken(id, {
            actorId: actorDoc.id,
            name: tokenName,
            ...(actorDoc.img !== undefined ? { img: actorDoc.img } : {}),
          }) ?? token;
      }
      emitTokenCreatedToScene(io, payload.sceneId, token, {
        getDoc: documents ? (pid) => documents.getById(pid) : undefined,
      });
    });

    socket.on("intent", (intent: Intent, ack?: (res: IntentAck) => void) => {
      const reply = typeof ack === "function" ? ack : null;
      if (!intent || typeof intent !== "object" || typeof (intent as any).type !== "string") {
        reply?.({ ok: false, reason: "invalid" });
        return;
      }
      if (findDangerousPayloadIssue(intent)) {
        reply?.({ ok: false, reason: "invalid" });
        return;
      }
      if (intent.type === "SendChatMessage") {
        if (!chatStore) {
          reply?.({ ok: false, reason: "invalid" });
          return;
        }
        void processChat(
          io,
          socket,
          {
            userId,
            username,
            role: role ?? "Player",
            isGM,
          },
          chatStore,
          chatBuckets,
          users,
          documents,
          {
            text: intent.text,
            ...(intent.actor !== undefined ? { actor: intent.actor } : {}),
          },
          extensionManager,
          hooks
        );
        reply?.({ ok: true });
        return;
      }
      void handleCombatIntent(intent, {
        io,
        socket,
        userId,
        username,
        isGM,
        state,
        documents,
        chatStore,
        hooks,
      }).then((handled) => {
        if (handled) {
          reply?.({ ok: true });
          return;
        }
        if (
          handleSceneLayerIntent(intent, {
            io,
            socket,
            userId,
            role,
            isGM,
            state,
            gateSceneActive,
            getWorldPermissions,
          })
        ) {
          reply?.({ ok: true });
          return;
        }
        if (
          handleCampaignIntent(intent, {
            io,
            socket,
            userId,
            username,
            isGM,
            documents: documents ?? undefined,
            audioState,
          })
        ) {
          reply?.({ ok: true });
          return;
        }
        handleIntent(
          io,
          state,
          socket,
          userId,
          isGM,
          intent,
          moveBuckets,
          moveHzCap,
          gateSceneActive,
          documents,
          extensionManager
        );
        reply?.({ ok: true });
      });
    });

    if (chatStore) {
      socket.on("chatMessage", (payload: { text: string; actor?: RollActorRef }) => {
        void processChat(
          io,
          socket,
          {
            userId,
            username,
            role: role ?? "Player",
            isGM,
          },
          chatStore,
          chatBuckets,
          users,
          documents,
          payload,
          extensionManager,
          hooks
        );
      });
    }

    socket.on("disconnect", () => {
      const released = state.releaseAllFor(userId);
      for (const tokenId of released) {
        const ev: DragLockReleasedEvent = {
          type: "DragLockReleased",
          sceneId: state.getToken(tokenId)?.sceneId ?? "",
          tokenId,
        };
        io.emit("event", ev);
      }
      for (const cleared of state.clearUserTargets(userId)) {
        const ev: TargetsUpdatedEvent = {
          type: "TargetsUpdated",
          sceneId: cleared.sceneId,
          userId: cleared.userId,
          tokenIds: [],
        };
        io.to(`scene:${cleared.sceneId}`).emit("event", ev);
      }
      moveBuckets.delete(userId);
      chatBuckets.delete(userId);
    });
  });
}

interface ChatSender {
  userId: string;
  username: string;
  role: UserRole;
  isGM: boolean;
}

//defer extracting processChat to packages/server/src/chat/process.ts until 2+ command-dispatch paths exist or it exceeds ~180 lines.
async function processChat(
  io: SocketIOServer,
  socket: Socket,
  sender: ChatSender,
  chatStore: ChatStore,
  buckets: Map<string, ChatBucket>,
  _users: UsersStore | null,
  _documents: DocumentStore | null,
  payload: { text: string; actor?: RollActorRef },
  extensionManager?: ExtensionManager,
  hooks?: HooksEngine,
): Promise<void> {
  const rawText = typeof payload?.text === "string" ? payload.text : "";
  if (!authorizeAction(sender.userId, "SendChatMessage", sender.role)) {
    socket.emit("intentRejected", { intent: { type: "SendChatMessage", text: rawText }, reason: "forbidden" });
    return;
  }
  const now = Date.now();
  if (!consumeChatToken(buckets, sender.userId, now)) {
    socket.emit("intentRejected", { intent: { type: "SendChatMessage", text: rawText }, reason: "rate-limit" });
    return;
  }

  let text = rawText;
  if (hooks) {
    const prePayload: PreChatMessagePayload = {
      text: rawText,
      userId: sender.userId,
      isGM: sender.isGM,
    };
    const filtered = await hooks.runFilter("preChatMessage", prePayload);
    if (filtered === null) {
      return;
    }
    text = filtered.text;
  }

  const resolution = resolveChatMessage(text, { limits: { maxLen: MAX_LEN_MESSAGE } });
  if ("kind" in resolution) {
    socket.emit("intentRejected", { intent: { type: "SendChatMessage", text }, reason: resolution.reason });
    return;
  }

  if (resolution.command) {
    const cmdName = resolution.command;
    const contributed = extensionManager?.getContributedCommand(cmdName);
    const registered = extensionManager?.commandRegistry.get(cmdName);
    if (!contributed && !registered) {
      socket.emit("intentRejected", { intent: { type: "SendChatMessage", text }, reason: "not-a-command" });
      return;
    }

    if (extensionManager && !extensionManager.canInvoke(cmdName, sender.role)) {
      socket.emit("intentRejected", { intent: { type: "SendChatMessage", text }, reason: "forbidden" });
      return;
    }

    const extensionId = contributed?.extensionId ?? registered?.extensionId;
    if (extensionManager && extensionId) {
      try {
        await extensionManager.ensureActivated(extensionId);
      } catch {
        socket.emit("intentRejected", { intent: { type: "SendChatMessage", text }, reason: "extension-unavailable" });
        return;
      }
    }

    const activeCmd = extensionManager?.commandRegistry.get(cmdName);
    if (!activeCmd) {
      socket.emit("intentRejected", { intent: { type: "SendChatMessage", text }, reason: "extension-unavailable" });
      return;
    }

    try {
      await invocationStorage.run(
        {
          userId: sender.userId,
          username: sender.username,
          role: sender.role,
          isGM: sender.isGM,
          ...(payload.actor !== undefined ? { actor: payload.actor } : {}),
        },
        async () => {
          await activeCmd.handler(
            { args: resolution.args, rest: resolution.rest },
            { userId: sender.userId, isGM: sender.isGM }
          );
        }
      );
    } catch (err: any) {
      if (err instanceof CommandRejection) {
        socket.emit("intentRejected", { intent: { type: "SendChatMessage", text }, reason: err.reason });
      } else {
        console.error(`[extension:${activeCmd.extensionId}] command "${cmdName}" failed:`, err);
        socket.emit("intentRejected", { intent: { type: "SendChatMessage", text }, reason: "command-failed" });
      }
    }
    return;
  }

  const ev = chatStore.append({
    userId: sender.userId,
    username: sender.username,
    role: sender.role,
    kind: "chat",
    text: resolution.rest,
    createdAt: now,
  });
  io.to("world").emit("chatMessage", ev);
}

export function handleIntent(
  io: SocketIOServer,
  state: SceneState,
  socket: Socket,
  userId: string,
  isGM: boolean,
  intent: Intent,
  buckets: Map<string, ClientMoveBucket>,
  moveHzCap: number,
  gateSceneActive: boolean,
  documents?: DocumentStore | null,
  extensionManager?: ExtensionManager,
): void {
  switch (intent.type) {
    case "SetActiveScene": {
      if (!isGM) {
        socket.emit("intentRejected", { intent, reason: "forbidden" });
        return;
      }
      const nextScene = state.getScene(intent.sceneId);
      if (!nextScene) {
        socket.emit("intentRejected", { intent, reason: "not-found" });
        return;
      }
      const prevSceneId = state.getActiveSceneId();
      state.setActiveSceneId(intent.sceneId);
      const ev: ActiveSceneChangedEvent = {
        type: "ActiveSceneChanged",
        sceneId: intent.sceneId,
      };
      if (!gateSceneActive || prevSceneId === intent.sceneId) {
        io.emit("event", ev);
        return;
      }
      const getDoc = documents ? (pid: string) => documents.getById(pid) : undefined;
      const combats = documents ? documents.getByType<CombatSystem>("Combat") : [];
      const prevCombat = combats.find((c) => c.system.sceneId === prevSceneId && c.system.active) ?? null;
      const nextCombat = combats.find((c) => c.system.sceneId === intent.sceneId && c.system.active) ?? null;

      for (const sock of io.sockets.sockets.values()) {
        const sockIsGm = isGmRole(sock.data.role);
        const sockUserId = (sock.data.userId as string | undefined) ?? `user-${sock.id}`;
        if (sockIsGm) {
          sock.emit("event", ev);
          continue;
        }
        // Purge previous scene room, targets, map, and active combat for players
        sock.leave(`scene:${prevSceneId}`);
        for (const cleared of state.clearUserTargets(sockUserId, prevSceneId)) {
          io.to(`scene:${cleared.sceneId}`).emit("event", {
            type: "TargetsUpdated",
            sceneId: cleared.sceneId,
            userId: cleared.userId,
            tokenIds: [],
          } satisfies TargetsUpdatedEvent);
        }
        sock.emit("event", { type: "SceneDeleted", sceneId: prevSceneId } satisfies SceneDeletedEvent);
        sock.emit("event", {
          type: "SceneCreated",
          sceneId: nextScene.id,
          name: nextScene.name,
          system: redactSceneSystemForRecipient(nextScene.system, false),
          ...(nextScene.img !== undefined ? { img: nextScene.img } : {}),
          ...(nextScene.system.folder !== undefined && nextScene.system.folder !== null
            ? { folder: nextScene.system.folder }
            : {}),
          _rev: nextScene._rev,
        } satisfies SceneCreatedEvent);
        sock.emit("event", ev);
        if (prevCombat) {
          sock.emit("event", { type: "DocumentDeleted", id: prevCombat.id });
        }
        if (nextCombat) {
          const redactedCombat = redactCombatDocForRecipient(
            nextCombat as CombatDoc,
            { userId: sockUserId, isGM: false },
            {
              activeSceneId: intent.sceneId,
              gateSceneActive: true,
              getToken: (tid) => state.getToken(tid) ?? null,
              getDoc,
            },
          );
          if (redactedCombat) {
            sock.emit("event", { type: "DocumentCreated", document: redactedCombat });
          }
        }
      }
      return;
    }
    case "CreateScene": {
      if (!isGM) {
        socket.emit("intentRejected", { intent, reason: "forbidden" });
        return;
      }
      if (typeof intent.sceneId !== "string" || !intent.sceneId) {
        socket.emit("intentRejected", { intent, reason: "invalid" });
        return;
      }
      const name = typeof intent.name === "string" && intent.name.trim() ? intent.name.trim() : intent.sceneId;
      const created = state.createScene(
        intent.sceneId,
        name,
        intent.system,
        intent.img ?? null,
        intent.folder ?? null,
      );
      if (!created) {
        socket.emit("intentRejected", { intent, reason: "conflict" });
        return;
      }
      const ev: SceneCreatedEvent = {
        type: "SceneCreated",
        sceneId: created.id,
        name: created.name,
        system: created.system,
        ...(created.img !== undefined ? { img: created.img } : {}),
        ...(created.system.folder !== undefined && created.system.folder !== null ? { folder: created.system.folder } : {}),
        _rev: created._rev,
      };
      emitSceneEventToWorld(io, ev, { activeSceneId: state.getActiveSceneId(), gateSceneActive });
      return;
    }
    case "UpdateScene": {
      if (!isGM) {
        socket.emit("intentRejected", { intent, reason: "forbidden" });
        return;
      }
      if (typeof intent.sceneId !== "string" || !intent.sceneId) {
        socket.emit("intentRejected", { intent, reason: "invalid" });
        return;
      }
      const name = typeof intent.name === "string" && intent.name.trim() ? intent.name.trim() : intent.sceneId;
      const updated = state.updateScene(
        intent.sceneId,
        name,
        intent.system,
        intent.img,
        intent.folder ?? null,
      );
      if (!updated) {
        socket.emit("intentRejected", { intent, reason: "not-found" });
        return;
      }
      const ev: SceneUpdatedEvent = {
        type: "SceneUpdated",
        sceneId: updated.id,
        name: updated.name,
        system: updated.system,
        ...(updated.img !== undefined ? { img: updated.img } : {}),
        ...(updated.system.folder !== undefined && updated.system.folder !== null ? { folder: updated.system.folder } : {}),
        _rev: updated._rev,
      };
      emitSceneEventToWorld(io, ev, { activeSceneId: state.getActiveSceneId(), gateSceneActive });
      return;
    }
    case "DeleteScene": {
      if (!isGM) {
        socket.emit("intentRejected", { intent, reason: "forbidden" });
        return;
      }
      if (typeof intent.sceneId !== "string" || !intent.sceneId) {
        socket.emit("intentRejected", { intent, reason: "invalid" });
        return;
      }
      const wasActive = state.getActiveSceneId() === intent.sceneId;
      const deleted = state.deleteScene(intent.sceneId);
      if (!deleted) {
        socket.emit("intentRejected", { intent, reason: "not-found" });
        return;
      }
      const ev: SceneDeletedEvent = { type: "SceneDeleted", sceneId: intent.sceneId };
      io.emit("event", ev);
      if (wasActive) {
        state.setActiveSceneId("default");
        const fallback: ActiveSceneChangedEvent = { type: "ActiveSceneChanged", sceneId: "default" };
        io.emit("event", fallback);
      }
      return;
    }
    case "MoveScene": {
      if (!isGM) {
        socket.emit("intentRejected", { intent, reason: "forbidden" });
        return;
      }
      if (typeof intent.sceneId !== "string" || !intent.sceneId) {
        socket.emit("intentRejected", { intent, reason: "invalid" });
        return;
      }
      const folder = typeof intent.folder === "string" && intent.folder ? intent.folder : null;
      const updated = state.moveScene(intent.sceneId, folder, intent.index);
      if (!updated) {
        socket.emit("intentRejected", { intent, reason: "not-found" });
        return;
      }
      const ev: SceneUpdatedEvent = {
        type: "SceneUpdated",
        sceneId: updated.id,
        name: updated.name,
        system: updated.system,
        ...(updated.img !== undefined ? { img: updated.img } : {}),
        ...(updated.system.folder !== undefined && updated.system.folder !== null ? { folder: updated.system.folder } : {}),
        _rev: updated._rev,
      };
      emitSceneEventToWorld(io, ev, { activeSceneId: state.getActiveSceneId(), gateSceneActive });
      return;
    }
    case "CreateFolder": {
      if (!isGM) {
        socket.emit("intentRejected", { intent, reason: "forbidden" });
        return;
      }
      if (typeof intent.folderId !== "string" || !intent.folderId) {
        socket.emit("intentRejected", { intent, reason: "invalid" });
        return;
      }
      const name = typeof intent.name === "string" && intent.name.trim() ? intent.name.trim() : intent.folderId;
      let created;
      try {
        created = state.createFolder(intent.folderId, name, intent.scope, intent.parent);
      } catch {
        socket.emit("intentRejected", { intent, reason: "conflict" });
        return;
      }
      const ev: FolderCreatedEvent = {
        type: "FolderCreated",
        folderId: created.id,
        name: created.name,
        ...(created.system.scope !== undefined ? { scope: created.system.scope } : {}),
        ...(created.system.parent !== undefined ? { parent: created.system.parent } : {}),
        _rev: created._rev,
      };
      emitFolderEventToWorld(io, ev, { scope: created.system.scope, gateSceneActive });
      return;
    }
    case "UpdateFolder": {
      if (!isGM) {
        socket.emit("intentRejected", { intent, reason: "forbidden" });
        return;
      }
      if (typeof intent.folderId !== "string" || !intent.folderId) {
        socket.emit("intentRejected", { intent, reason: "invalid" });
        return;
      }
      const name = typeof intent.name === "string" && intent.name.trim() ? intent.name.trim() : intent.folderId;
      const updated = state.updateFolder(intent.folderId, name, intent.scope, intent.parent);
      if (!updated) {
        socket.emit("intentRejected", { intent, reason: "not-found" });
        return;
      }
      const ev: FolderUpdatedEvent = {
        type: "FolderUpdated",
        folderId: updated.id,
        name: updated.name,
        ...(updated.system.scope !== undefined ? { scope: updated.system.scope } : {}),
        ...(updated.system.parent !== undefined ? { parent: updated.system.parent } : {}),
        _rev: updated._rev,
      };
      emitFolderEventToWorld(io, ev, { scope: updated.system.scope, gateSceneActive });
      return;
    }
    case "DeleteFolder": {
      if (!isGM) {
        socket.emit("intentRejected", { intent, reason: "forbidden" });
        return;
      }
      if (typeof intent.folderId !== "string" || !intent.folderId) {
        socket.emit("intentRejected", { intent, reason: "invalid" });
        return;
      }
      const targetFolder = state.getFolder(intent.folderId);
      const { deletedFolders, reparentedFolders, orphanedScenes } = state.deleteFolder(intent.folderId);
      if (deletedFolders.length === 0) {
        socket.emit("intentRejected", { intent, reason: "not-found" });
        return;
      }
      for (const fid of deletedFolders) {
        const ev: FolderDeletedEvent = { type: "FolderDeleted", folderId: fid };
        emitFolderEventToWorld(io, ev, { scope: targetFolder?.system.scope, gateSceneActive });
      }
      for (const folder of reparentedFolders) {
        const ev: FolderUpdatedEvent = {
          type: "FolderUpdated",
          folderId: folder.id,
          name: folder.name,
          ...(folder.system.scope !== undefined ? { scope: folder.system.scope } : {}),
          ...(folder.system.parent !== undefined ? { parent: folder.system.parent } : {}),
          _rev: folder._rev,
        };
        emitFolderEventToWorld(io, ev, { scope: folder.system.scope, gateSceneActive });
      }
      for (const scene of orphanedScenes) {
        const ev: SceneUpdatedEvent = {
          type: "SceneUpdated",
          sceneId: scene.id,
          name: scene.name,
          system: scene.system,
          ...(scene.img !== undefined ? { img: scene.img } : {}),
          ...(scene.system.folder !== undefined && scene.system.folder !== null ? { folder: scene.system.folder } : {}),
          _rev: scene._rev,
        };
        emitSceneEventToWorld(io, ev, { activeSceneId: state.getActiveSceneId(), gateSceneActive });
      }
      if (documents && targetFolder?.system.scope !== "compendium") {
        const orphanedDocs = documents.getByFolder(intent.folderId);
        for (const doc of orphanedDocs) {
          const before = structuredClone(doc);
          const sys =
            doc.system && typeof doc.system === "object"
              ? (doc.system as Record<string, unknown>)
              : {};
          const nextDoc: Document = {
            ...doc,
            system: { ...sys, folder: null },
          };
          void updateDocumentWithHooks(nextDoc, doc._rev, before, {
            store: documents,
            io,
            hooks: extensionManager?.hooks,
            changedBy: { kind: "user", userId },
          }).catch((err) => {
            console.error("[sync] failed to clear deleted folder from document", doc.id, err);
          });
        }
      }
      return;
    }
    case "AcquireDragLock": {
      const token = state.getToken(intent.tokenId);
      if (!token) {
        socket.emit("intentRejected", { intent, reason: "not-found" });
        return;
      }
      if (gateSceneActive && !isGM && token.sceneId !== state.getActiveSceneId()) {
        socket.emit("intentRejected", { intent, reason: "not-in-active-scene" });
        return;
      }
      if (!authorizeTokenAction(userId, "AcquireDragLock", token, isGM, documents)) {
        socket.emit("intentRejected", { intent, reason: "forbidden" });
        return;
      }
      const lock = state.acquireLock(intent.tokenId, userId);
      if (!lock) {
        socket.emit("intentRejected", { intent, reason: "locked" });
        return;
      }
      const ev: DragLockAcquiredEvent = {
        type: "DragLockAcquired",
        sceneId: intent.sceneId,
        tokenId: intent.tokenId,
        ownerId: userId,
      };
      io.to(`scene:${intent.sceneId}`).emit("event", ev);
      return;
    }
    case "ReleaseDragLock": {
      const token = state.getToken(intent.tokenId);
      if (!token) return;
      if (gateSceneActive && !isGM && token.sceneId !== state.getActiveSceneId()) {
        socket.emit("intentRejected", { intent, reason: "not-in-active-scene" });
        return;
      }
      if (!authorizeTokenAction(userId, "ReleaseDragLock", token, isGM, documents)) {
        socket.emit("intentRejected", { intent, reason: "forbidden" });
        return;
      }
      if (!state.releaseLock(intent.tokenId, userId)) return;
      const ev: DragLockReleasedEvent = {
        type: "DragLockReleased",
        sceneId: intent.sceneId,
        tokenId: intent.tokenId,
      };
      io.to(`scene:${intent.sceneId}`).emit("event", ev);
      return;
    }
    case "MoveToken": {
      const token = state.getToken(intent.tokenId);
      if (!token) {
        socket.emit("intentRejected", { intent, reason: "not-found" });
        return;
      }
      if (gateSceneActive && !isGM && token.sceneId !== state.getActiveSceneId()) {
        socket.emit("intentRejected", { intent, reason: "not-in-active-scene" });
        return;
      }
      if (!authorizeTokenAction(userId, "MoveToken", token, isGM, documents)) {
        socket.emit("intentRejected", { intent, reason: "forbidden" });
        return;
      }
      if (!isGM && token.locked) {
        socket.emit("intentRejected", { intent, reason: "locked" });
        return;
      }
      if (!isGM) {
        const scene = state.getScene(token.sceneId);
        if (movementBlockedByWall(token.x, token.y, intent.x, intent.y, scene?.system.walls)) {
          socket.emit("intentRejected", { intent, reason: "blocked-by-wall" });
          return;
        }
      }
      if (moveHzCap > 0 && !consumeBucket(buckets, userId, moveHzCap)) {
        socket.emit("intentRejected", { intent, reason: "rate-limited" });
        return;
      }
      const updated = state.moveToken(intent.tokenId, userId, intent.x, intent.y, intent._rev);
      if (!updated) {
        socket.emit("intentRejected", { intent, reason: "stale-or-locked" });
        return;
      }
      const diff: TokenPositionDiff = {
        type: "TokenPositionDiff",
        sceneId: intent.sceneId,
        tokenId: intent.tokenId,
        x: intent.x,
        y: intent.y,
        _rev: updated._rev,
      };
      emitToScene(io, intent.sceneId, "event", diff, Boolean(updated.hidden));
      return;
    }
    case "DeleteToken": {
      //  GM-only: deletion is destructive, players never remove scene objects.
      if (!isGM) {
        socket.emit("intentRejected", { intent, reason: "forbidden" });
        return;
      }
      if (typeof intent.tokenId !== "string" || !intent.tokenId) {
        socket.emit("intentRejected", { intent, reason: "invalid" });
        return;
      }
      const token = state.getToken(intent.tokenId);
      if (!token) {
        socket.emit("intentRejected", { intent, reason: "not-found" });
        return;
      }
      //  broadcast to the token's own scene, not intent.sceneId — a stale
      //  sceneId from the client would delete in state but notify the wrong room.
      if (!state.deleteToken(intent.tokenId)) {
        socket.emit("intentRejected", { intent, reason: "not-found" });
        return;
      }
      const ev: TokenDeletedEvent = {
        type: "TokenDeleted",
        sceneId: token.sceneId,
        tokenId: intent.tokenId,
      };
      io.to(`scene:${token.sceneId}`).emit("event", ev);
      return;
    }
    case "LinkToken": {
      const token = state.getToken(intent.tokenId);
      if (!token) {
        socket.emit("intentRejected", { intent, reason: "not-found" });
        return;
      }
      if (gateSceneActive && !isGM && token.sceneId !== state.getActiveSceneId()) {
        socket.emit("intentRejected", { intent, reason: "not-in-active-scene" });
        return;
      }
      if (!authorizeTokenAction(userId, "MoveToken", token, isGM, documents)) {
        socket.emit("intentRejected", { intent, reason: "forbidden" });
        return;
      }

      let patch: { actorId?: string | null; bars?: TokenBar[] | null } = { actorId: null, bars: null };

      if (intent.actorId) {
        if (!documents) {
          socket.emit("intentRejected", { intent, reason: "not-found" });
          return;
        }
        const actorDoc = documents.getById(intent.actorId);
        if (!actorDoc) {
          socket.emit("intentRejected", { intent, reason: "actor-not-found" });
          return;
        }
        const baseType = extensionManager?.documentTypeRegistry?.get(actorDoc.type)?.type?.base ?? actorDoc.type;
        if (baseType !== "Actor" && actorDoc.type !== "Actor") {
          socket.emit("intentRejected", { intent, reason: "invalid-actor-type" });
          return;
        }
        if (!canRollAsCharacter(userId, actorDoc, isGM)) {
          socket.emit("intentRejected", { intent, reason: "forbidden" });
          return;
        }
        if (intent.attribute !== undefined) {
          if (typeof intent.attribute !== "string" || !intent.attribute.trim() || intent.attribute.length > 64) {
            socket.emit("intentRejected", { intent, reason: "invalid" });
            return;
          }
        }
        if (intent.maxAttribute !== undefined) {
          if (typeof intent.maxAttribute !== "string" || !intent.maxAttribute.trim() || intent.maxAttribute.length > 64) {
            socket.emit("intentRejected", { intent, reason: "invalid" });
            return;
          }
        }
        patch = {
          actorId: intent.actorId,
          ...(intent.attribute
            ? {
                bars: [
                  {
                    attribute: intent.attribute.trim(),
                    ...(intent.maxAttribute ? { maxAttribute: intent.maxAttribute.trim() } : {}),
                  },
                ],
              }
            : { bars: null }),
        };
      }

      const updated = state.updateToken(intent.tokenId, patch);
      if (!updated) {
        socket.emit("intentRejected", { intent, reason: "not-found" });
        return;
      }

      emitTokenUpdatedToScene(
        io,
        token,
        updated,
        {
          actorId: patch.actorId ?? null,
          bars: patch.bars ?? null,
        },
        { getDoc: documents ? (pid) => documents.getById(pid) : undefined },
      );
      return;
    }
    case "UpdateToken": {
      const token = state.getToken(intent.tokenId);
      if (!token) {
        socket.emit("intentRejected", { intent, reason: "not-found" });
        return;
      }
      if (gateSceneActive && !isGM && token.sceneId !== state.getActiveSceneId()) {
        socket.emit("intentRejected", { intent, reason: "not-in-active-scene" });
        return;
      }
      if (!authorizeTokenAction(userId, "MoveToken", token, isGM, documents)) {
        socket.emit("intentRejected", { intent, reason: "forbidden" });
        return;
      }

      if (!intent.patch || typeof intent.patch !== "object" || Array.isArray(intent.patch)) {
        socket.emit("intentRejected", { intent, reason: "invalid" });
        return;
      }

      const rawPatch = intent.patch as Record<string, unknown>;
      const allowedKeys = new Set([
        "name",
        "img",
        "w",
        "h",
        "bars",
        "ownership",
        "hidden",
        "conditions",
        "vision",
        "rotation",
        "elevation",
        "disposition",
        "aura",
        "locked",
        "flipX",
      ]);
      for (const key of Object.keys(rawPatch)) {
        if (!allowedKeys.has(key)) {
          socket.emit("intentRejected", { intent, reason: "invalid" });
          return;
        }
      }

      const cleanPatch: TokenUpdatedEvent["patch"] = {};

      if ("ownership" in rawPatch) {
        if (!isGM) {
          socket.emit("intentRejected", { intent, reason: "forbidden" });
          return;
        }
        const rawOwn = rawPatch.ownership;
        if (!rawOwn || typeof rawOwn !== "object" || Array.isArray(rawOwn)) {
          socket.emit("intentRejected", { intent, reason: "invalid" });
          return;
        }
        const validLevels = new Set(["NONE", "LIMITED", "OBSERVER", "OWNER"]);
        const cleanOwn: Record<string, OwnershipLevel> & { default?: OwnershipLevel } = {};
        for (const [k, v] of Object.entries(rawOwn as Record<string, unknown>)) {
          if (typeof v !== "string" || !validLevels.has(v)) {
            socket.emit("intentRejected", { intent, reason: "invalid" });
            return;
          }
          cleanOwn[k] = v as OwnershipLevel;
        }
        cleanPatch.ownership = cleanOwn;
      }

      if ("name" in rawPatch) {
        if (rawPatch.name === null || rawPatch.name === "") {
          cleanPatch.name = null;
        } else if (typeof rawPatch.name !== "string" || !rawPatch.name.trim() || rawPatch.name.length > 100) {
          socket.emit("intentRejected", { intent, reason: "invalid" });
          return;
        } else {
          cleanPatch.name = rawPatch.name.trim();
        }
      }

      if ("img" in rawPatch) {
        if (rawPatch.img === null || rawPatch.img === "") {
          cleanPatch.img = null;
        } else if (typeof rawPatch.img !== "string" || rawPatch.img.length > 500) {
          socket.emit("intentRejected", { intent, reason: "invalid" });
          return;
        } else {
          cleanPatch.img = rawPatch.img;
        }
      }

      if ("w" in rawPatch) {
        if (typeof rawPatch.w !== "number" || !Number.isFinite(rawPatch.w) || rawPatch.w < 0.5 || rawPatch.w > 20) {
          socket.emit("intentRejected", { intent, reason: "invalid" });
          return;
        }
        cleanPatch.w = rawPatch.w;
      }

      if ("h" in rawPatch) {
        if (typeof rawPatch.h !== "number" || !Number.isFinite(rawPatch.h) || rawPatch.h < 0.5 || rawPatch.h > 20) {
          socket.emit("intentRejected", { intent, reason: "invalid" });
          return;
        }
        cleanPatch.h = rawPatch.h;
      }

      if ("bars" in rawPatch) {
        const rawBars = rawPatch.bars;
        if (rawBars === null || rawBars === undefined) {
          cleanPatch.bars = null;
        } else if (Array.isArray(rawBars)) {
          if (rawBars.length > 4) {
            socket.emit("intentRejected", { intent, reason: "invalid" });
            return;
          }
          const sanitizedBars: TokenBar[] = [];
          for (const bar of rawBars) {
            if (typeof bar !== "object" || bar === null || Array.isArray(bar)) {
              socket.emit("intentRejected", { intent, reason: "invalid" });
              return;
            }
            const barObj = bar as Record<string, unknown>;
            if (token.actorId) {
              // Linked token: attribute required (string 1..64), maxAttribute optional (string 1..64), no value/max
              if (
                typeof barObj.attribute !== "string" ||
                !barObj.attribute.trim() ||
                barObj.attribute.length > 64 ||
                "value" in barObj ||
                "max" in barObj
              ) {
                socket.emit("intentRejected", { intent, reason: "invalid" });
                return;
              }
              if ("maxAttribute" in barObj) {
                if (
                  typeof barObj.maxAttribute !== "string" ||
                  !barObj.maxAttribute.trim() ||
                  barObj.maxAttribute.length > 64
                ) {
                  socket.emit("intentRejected", { intent, reason: "invalid" });
                  return;
                }
              }
              for (const k of Object.keys(barObj)) {
                if (k !== "attribute" && k !== "maxAttribute") {
                  socket.emit("intentRejected", { intent, reason: "invalid" });
                  return;
                }
              }
              sanitizedBars.push({
                attribute: barObj.attribute.trim(),
                ...(typeof barObj.maxAttribute === "string" ? { maxAttribute: barObj.maxAttribute.trim() } : {}),
              });
            } else {
              // Unlinked token: value and max required (finite numbers, max >= 0), no attribute/maxAttribute
              if (
                typeof barObj.value !== "number" ||
                !Number.isFinite(barObj.value) ||
                typeof barObj.max !== "number" ||
                !Number.isFinite(barObj.max) ||
                barObj.max < 0 ||
                "attribute" in barObj ||
                "maxAttribute" in barObj
              ) {
                socket.emit("intentRejected", { intent, reason: "invalid" });
                return;
              }
              for (const k of Object.keys(barObj)) {
                if (k !== "value" && k !== "max") {
                  socket.emit("intentRejected", { intent, reason: "invalid" });
                  return;
                }
              }
              sanitizedBars.push({ value: barObj.value, max: barObj.max });
            }
          }
          cleanPatch.bars = sanitizedBars;
        } else {
          socket.emit("intentRejected", { intent, reason: "invalid" });
          return;
        }
      }

      if ("hidden" in rawPatch) {
        if (!isGM) {
          socket.emit("intentRejected", { intent, reason: "forbidden" });
          return;
        }
        if (typeof rawPatch.hidden !== "boolean") {
          socket.emit("intentRejected", { intent, reason: "invalid" });
          return;
        }
        cleanPatch.hidden = rawPatch.hidden;
      }

      if ("conditions" in rawPatch) {
        if (!Array.isArray(rawPatch.conditions) || rawPatch.conditions.length > 32) {
          socket.emit("intentRejected", { intent, reason: "invalid" });
          return;
        }
        const cleaned: string[] = [];
        for (const c of rawPatch.conditions) {
          if (typeof c !== "string" || !c.trim() || c.length > 32) {
            socket.emit("intentRejected", { intent, reason: "invalid" });
            return;
          }
          cleaned.push(c.trim());
        }
        cleanPatch.conditions = cleaned;
      }

      if ("vision" in rawPatch) {
        if (!isGM) {
          socket.emit("intentRejected", { intent, reason: "forbidden" });
          return;
        }
        if (rawPatch.vision === null || rawPatch.vision === undefined) {
          cleanPatch.vision = null;
        } else if (typeof rawPatch.vision === "object" && !Array.isArray(rawPatch.vision)) {
          const v = rawPatch.vision as Record<string, unknown>;
          if (
            typeof v.enabled === "boolean" &&
            typeof v.range === "number" &&
            Number.isFinite(v.range) &&
            v.range >= 0
          ) {
            cleanPatch.vision = {
              enabled: v.enabled,
              range: v.range,
              ...(typeof v.dimRange === "number" && Number.isFinite(v.dimRange)
                ? { dimRange: v.dimRange }
                : {}),
            };
          } else {
            socket.emit("intentRejected", { intent, reason: "invalid" });
            return;
          }
        } else {
          socket.emit("intentRejected", { intent, reason: "invalid" });
          return;
        }
      }

      if ("rotation" in rawPatch && rawPatch.rotation !== undefined) {
        if (typeof rawPatch.rotation !== "number" || !Number.isFinite(rawPatch.rotation)) {
          socket.emit("intentRejected", { intent, reason: "invalid" });
          return;
        }
        cleanPatch.rotation = ((rawPatch.rotation % 360) + 360) % 360;
      }

      if ("elevation" in rawPatch && rawPatch.elevation !== undefined) {
        if (typeof rawPatch.elevation !== "number" || !Number.isFinite(rawPatch.elevation)) {
          socket.emit("intentRejected", { intent, reason: "invalid" });
          return;
        }
        cleanPatch.elevation = rawPatch.elevation;
      }

      if ("disposition" in rawPatch && rawPatch.disposition !== undefined) {
        if (
          rawPatch.disposition === "friendly" ||
          rawPatch.disposition === "neutral" ||
          rawPatch.disposition === "hostile" ||
          rawPatch.disposition === "secret"
        ) {
          cleanPatch.disposition = rawPatch.disposition;
        } else {
          socket.emit("intentRejected", { intent, reason: "invalid" });
          return;
        }
      }

      if ("aura" in rawPatch) {
        if (rawPatch.aura === null || rawPatch.aura === undefined) {
          cleanPatch.aura = null;
        } else if (typeof rawPatch.aura === "object" && !Array.isArray(rawPatch.aura)) {
          const a = rawPatch.aura as Record<string, unknown>;
          if (
            typeof a.radius === "number" &&
            Number.isFinite(a.radius) &&
            a.radius >= 0 &&
            typeof a.color === "string" &&
            /^#[0-9a-fA-F]{6}$/.test(a.color)
          ) {
            cleanPatch.aura = {
              radius: a.radius,
              color: a.color,
              ...(typeof a.alpha === "number" && Number.isFinite(a.alpha)
                ? { alpha: Math.min(1, Math.max(0, a.alpha)) }
                : {}),
            };
          } else {
            socket.emit("intentRejected", { intent, reason: "invalid" });
            return;
          }
        } else {
          socket.emit("intentRejected", { intent, reason: "invalid" });
          return;
        }
      }

      if ("locked" in rawPatch && rawPatch.locked !== undefined) {
        if (!isGM) {
          socket.emit("intentRejected", { intent, reason: "forbidden" });
          return;
        }
        if (typeof rawPatch.locked !== "boolean") {
          socket.emit("intentRejected", { intent, reason: "invalid" });
          return;
        }
        cleanPatch.locked = rawPatch.locked;
      }

      if ("flipX" in rawPatch && rawPatch.flipX !== undefined) {
        if (typeof rawPatch.flipX !== "boolean") {
          socket.emit("intentRejected", { intent, reason: "invalid" });
          return;
        }
        cleanPatch.flipX = rawPatch.flipX;
      }

      const wasHidden = Boolean(token.hidden);
      const updated = state.updateToken(intent.tokenId, cleanPatch);
      if (!updated) {
        socket.emit("intentRejected", { intent, reason: "not-found" });
        return;
      }
      const nowHidden = Boolean(updated.hidden);

      const getDoc = documents ? (pid: string) => documents.getById(pid) : undefined;
      if (!wasHidden && nowHidden) {
        emitTokenUpdatedToScene(io, token, updated, cleanPatch, { getDoc, gmOnly: true });
        emitToScene(
          io,
          token.sceneId,
          "event",
          { type: "TokenDeleted", sceneId: token.sceneId, tokenId: token.id } satisfies TokenDeletedEvent,
          false,
          true,
        );
        const gmUserIds = new Set<string>();
        const room = io.sockets.adapter.rooms.get(`scene:${token.sceneId}`);
        if (room) {
          for (const sid of room) {
            const sock = io.sockets.sockets.get(sid);
            if (isGmRole(sock?.data.role) && typeof sock?.data.userId === "string") {
              gmUserIds.add(sock.data.userId);
            }
          }
        }
        for (const ch of state.removeTokenFromTargets(token.sceneId, token.id, gmUserIds)) {
          emitTargetsToScene(io, state, ch.sceneId, ch.userId, ch.tokenIds);
        }
      } else if (wasHidden && !nowHidden) {
        emitTokenUpdatedToScene(io, token, updated, cleanPatch, { getDoc, gmOnly: true });
        emitTokenCreatedToScene(io, token.sceneId, updated, { getDoc, skipGm: true });
      } else {
        emitTokenUpdatedToScene(io, token, updated, cleanPatch, { getDoc, gmOnly: nowHidden });
      }
      return;
    }
    case "SetTargets": {
      if (typeof intent.sceneId !== "string" || !intent.sceneId) {
        socket.emit("intentRejected", { intent, reason: "invalid" });
        return;
      }
      if (gateSceneActive && !isGM && intent.sceneId !== state.getActiveSceneId()) {
        socket.emit("intentRejected", { intent, reason: "not-in-active-scene" });
        return;
      }
      if (!Array.isArray(intent.tokenIds) || !intent.tokenIds.every((id) => typeof id === "string")) {
        socket.emit("intentRejected", { intent, reason: "invalid" });
        return;
      }
      const saved = state.setTargets(intent.sceneId, userId, intent.tokenIds, isGM);
      emitTargetsToScene(io, state, intent.sceneId, userId, saved);
      return;
    }
    case "SendChatMessage": {
      return;
    }
  }
}

function emitTargetsToScene(
  io: SocketIOServer,
  state: SceneState,
  sceneId: string,
  userId: string,
  tokenIds: string[],
): void {
  const room = io.sockets.adapter.rooms.get(`scene:${sceneId}`);
  if (!room) return;
  const playerIds = tokenIds.filter((id) => {
    const tok = state.getToken(id);
    return tok !== undefined && tok.sceneId === sceneId && !tok.hidden;
  });
  const gmEv: TargetsUpdatedEvent = {
    type: "TargetsUpdated",
    sceneId,
    userId,
    tokenIds,
  };
  const playerEv: TargetsUpdatedEvent = {
    type: "TargetsUpdated",
    sceneId,
    userId,
    tokenIds: playerIds,
  };
  for (const sid of room) {
    const sock = io.sockets.sockets.get(sid);
    if (!sock) continue;
    sock.emit("event", isGmRole(sock.data.role) ? gmEv : playerEv);
  }
}

function emitToScene(
  io: SocketIOServer,
  sceneId: string,
  eventName: string,
  payload: unknown,
  gmOnly = false,
  playersOnly = false,
): void {
  if (!gmOnly && !playersOnly) {
    io.to(`scene:${sceneId}`).emit(eventName, payload);
    return;
  }
  const room = io.sockets.adapter.rooms.get(`scene:${sceneId}`);
  if (!room) return;
  for (const sid of room) {
    const sock = io.sockets.sockets.get(sid);
    if (!sock) continue;
    const isGM = isGmRole(sock.data.role);
    if (gmOnly && !isGM) continue;
    if (playersOnly && isGM) continue;
    sock.emit(eventName, payload);
  }
}

function consumeBucket(buckets: Map<string, ClientMoveBucket>, userId: string, cap: number): boolean {
  const now = Date.now();
  let bucket = buckets.get(userId);
  if (!bucket || now - bucket.windowStart >= 1000) {
    bucket = { windowStart: now, count: 0 };
    buckets.set(userId, bucket);
  }
  if (bucket.count >= cap) return false;
  bucket.count += 1;
  return true;
}

function authorizeTokenAction(
  userId: string,
  action: ActionType,
  token: TokenRecord,
  isGM: boolean,
  documents?: DocumentStore | null,
): boolean {
  if (isGM) return true;
  const getDoc = documents ? (pid: string) => documents.getById(pid) : undefined;
  const level = effectiveTokenOwnershipLevel(userId, token, false, getDoc);
  return levelSatisfies(level, requiredLevelFor(action));
}
