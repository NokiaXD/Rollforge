import { io, type Socket } from "socket.io-client";
import { effect } from "@preact/signals";
import {
  normalizeWorldPermissions,
  type AudioControlIntent,
  type ChatHistoryEvent,
  type ChatMessageDeletedEvent,
  type ChatMessageEvent,
  type CombatDoc,
  type ExtensionRealtimeEvent,
  type Intent,
  type IntentAck,
  type RollActorRef,
  type RollMode,
  type SceneEvent,
  type SceneSystem,
  type UpdateTokenIntent,
} from "@rollforge/protocol";
import {
  activeSceneId,
  applyEvent,
  computeNextTargets,
  currentSceneId,
  gmCameraSceneId,
  lastError,
  myUserId,
  requestTokenResync,
  resetScene,
  setUserTargets,
  targetedTokenIds,
  upsertToken,
  type Token,
} from "../state/scene";
import { appendMessage, removeMessage, replaceMessages, updateMessage } from "../state/chat";
import { documents, upsertDocumentFromEvent, removeDocument } from "../state/documents";
import { audioState, installAudioSync, playSfx, shownJournal } from "../state/campaign";
import { emitClientHook } from "../extensions/clientHooks";
import { addToast } from "../state/toasts";

declare const __ROLLFORGE_CORE_VERSION__: string | undefined;
const CLIENT_CORE_VERSION =
  typeof __ROLLFORGE_CORE_VERSION__ === "string" ? __ROLLFORGE_CORE_VERSION__ : "0.0.0";
let versionSkewWarned = false;
import { dispatchExtensionEvent } from "../extensions/clientEvents";
import { invalidateWorldSettingsCache } from "../extensions/worldSettingsCache";
import { worldPermissions } from "../state/permissions";
import { closeDocument } from "../state/ui";
import { shouldShowChatToast, formatChatToastText } from "../state/layoutTransitions";
import {
  panelDocks,
  leftSidebarOpen,
  rightSidebarOpen,
  activeLeftTab,
  activeRightTab,
} from "../state/layout";
import { addToast } from "../state/toasts";

let socket: Socket | null = null;
let lastJoinedScene: string | null = null;
let joinEffectInstalled = false;
// server already broadcasts ActiveSceneChanged on connect; first one seeds gmCameraSceneId
// so the GM opens on the active scene. After that the GM navigates freely via setGmCamera.
let initialActiveSync = true;

export function disconnectSocket(): void {
  if (socket) {
    socket.disconnect();
    socket = null;
  }
  lastJoinedScene = null;
  initialActiveSync = true;
}

function emitJoinScene(s: Socket, sceneId: string): void {
  s.emit(
    "joinScene",
    sceneId,
    (payload: { tokens: Token[]; targets?: Record<string, string[]> }) => {
      resetScene(
        payload.tokens.map((t) => ({
          ...t,
          sceneId,
        })),
        payload.targets,
      );
    },
  );
  lastJoinedScene = sceneId;
}

export function connectSocket(): Socket {
  if (socket) return socket;
  socket = io({ path: "/socket.io", transports: ["websocket"] });

  socket.on("connect", () => {
    const id = currentSceneId.value;
    if (id && socket) {
      emitJoinScene(socket, id);
    }
  });

  socket.on("you", (payload: { userId: string; coreVersion?: string }) => {
    myUserId.value = payload.userId;
    if (
      !versionSkewWarned &&
      typeof payload.coreVersion === "string" &&
      payload.coreVersion !== CLIENT_CORE_VERSION
    ) {
      versionSkewWarned = true;
      addToast({
        kind: "warn",
        persistent: true,
        text: "Nueva versión del servidor disponible — recarga la página.",
      });
    }
  });

  socket.on("sessionRevoked", (payload: { reason?: string }) => {
    const msg =
      payload?.reason === "password-changed"
        ? "Tu contraseña ha cambiado. Inicia sesión de nuevo."
        : "Tu sesión fue revocada.";
    addToast({ kind: "warn", persistent: true, text: msg });
  });

  socket.on("event", (ev: SceneEvent) => {
    if (ev.type === "ActiveSceneChanged") {
      // Server-controlled. Players' currentSceneId follows via the effect in state/scene.ts.
      // GMs ignore this for their camera (they navigate freely).
      activeSceneId.value = ev.sceneId;
      if (initialActiveSync) {
        initialActiveSync = false;
        gmCameraSceneId.value = ev.sceneId;
      }
      void emitClientHook("sceneChanged", { sceneId: ev.sceneId });
      return;
    }
    if (ev.type === "DocumentCreated") {
      upsertDocumentFromEvent(ev.document);
      void emitClientHook("documentCreated", { doc: ev.document, changedBy: { kind: "system" } });
      return;
    }
    if (ev.type === "DocumentUpdated") {
      const prev = documents.value.get(ev.document.id) ?? null;
      upsertDocumentFromEvent(ev.document);
      void emitClientHook("documentUpdated", {
        before: prev ?? ev.document,
        after: ev.document,
        changedBy: { kind: "system" },
      });
      if (ev.document.type === "Combat") {
        const after = ev.document as CombatDoc;
        const before = prev as CombatDoc | null;
        const combatant = after.system.combatants[after.system.turn] ?? null;
        if (before && after.system.active && (after.system.round !== before.system.round || after.system.turn !== before.system.turn)) {
          if (after.system.round > before.system.round) {
            void emitClientHook("onRoundEnd", {
              combat: after,
              combatant,
              round: before.system.round,
              turn: before.system.turn,
            });
          }
          void emitClientHook("onTurnStart", {
            combat: after,
            combatant,
            round: after.system.round,
            turn: after.system.turn,
          });
        } else if (before && before.system.active && !after.system.active) {
          void emitClientHook("onCombatEnd", {
            combat: after,
            combatant: null,
            round: after.system.round,
            turn: after.system.turn,
          });
        }
      }
      return;
    }
    if (ev.type === "DocumentDeleted") {
      const prev = documents.value.get(ev.id) ?? null;
      removeDocument(ev.id);
      closeDocument(ev.id);
      if (prev) {
        void emitClientHook("documentDeleted", { doc: prev, changedBy: { kind: "system" } });
      }
      return;
    }
    if (ev.type === "JournalShown") {
      shownJournal.value = ev;
      return;
    }
    if (ev.type === "AudioState") {
      installAudioSync();
      audioState.value = ev.state;
      return;
    }
    if (ev.type === "AudioSfx") {
      playSfx(ev.url, ev.volume);
      return;
    }
    if (ev.type === "TokenPositionDiff") {
      applyEvent(ev);
      void emitClientHook("tokenMoved", {
        sceneId: ev.sceneId,
        tokenId: ev.tokenId,
        x: ev.x,
        y: ev.y,
        _rev: ev._rev,
      });
      return;
    }
    if (ev.type === "TokenUpdated") {
      applyEvent(ev);
      void emitClientHook("tokenUpdated", {
        sceneId: ev.sceneId,
        tokenId: ev.tokenId,
        _rev: ev._rev,
      });
      return;
    }
    if (ev.type === "TokenDeleted") {
      applyEvent(ev);
      void emitClientHook("tokenDeleted", {
        sceneId: ev.sceneId,
        tokenId: ev.tokenId,
      });
      return;
    }
    applyEvent(ev);
  });

  // surface server rejections — the GmPanel needs to know when a CreateScene
  // bounces so it can show an error instead of a fake "Scene created" success.
  socket.on("intentRejected", (r: { intent: Intent; reason: string }) => {
    if (r.intent.type === "MoveToken") {
      requestTokenResync(r.intent.tokenId);
      if (r.reason === "rate-limited") return;
    }
    lastError.value = `${r.intent.type}: ${r.reason}`;
    setTimeout(() => {
      if (lastError.value === `${r.intent.type}: ${r.reason}`) lastError.value = null;
    }, 4000);
  });

  socket.on("tokenCreated", (token: Token) => {
    // trust server; if scoping ever breaks, add a sceneId guard here
    upsertToken(token);
    void emitClientHook("tokenCreated", {
      sceneId: token.sceneId,
      tokenId: token.id,
      _rev: token._rev,
    });
  });

  socket.on("chatMessage", (m: ChatMessageEvent) => {
    appendMessage(m);
    void emitClientHook("chatMessage", m);
    if (m.kind === "roll" && m.result) {
      void emitClientHook("postDiceRoll", {
        notation: m.text,
        userId: m.userId,
        result: m.result,
        actor: m.actor ?? { type: "user", userId: m.userId, name: m.username },
      });
    }

    const chatDock = panelDocks.value.chat ?? "right";
    if (
      shouldShowChatToast(
        false,
        chatDock,
        leftSidebarOpen.value,
        rightSidebarOpen.value,
        activeLeftTab.value,
        activeRightTab.value,
      )
    ) {
      addToast({
        text: formatChatToastText(m),
        kind: m.result ? "chat" : "info",
      });
    }

    if (m.whisperTo === "") {
      // whisper not handled client-side yet (server resolves username → userId)
    }
  });

  socket.on("chatMessageUpdated", (m: ChatMessageEvent) => {
    updateMessage(m);
  });

  socket.on("chatMessageDeleted", (ev: ChatMessageDeletedEvent | { id: string }) => {
    if (ev && typeof ev.id === "string") {
      removeMessage(ev.id);
    }
  });

  socket.on("extensionEvent", (ev: ExtensionRealtimeEvent) => {
    dispatchExtensionEvent(ev);
  });

  socket.on("chatHistory", (h: ChatHistoryEvent) => {
    replaceMessages(h.messages);
  });

  socket.on("worldSettingsUpdated", (ev: { extensionId?: string; key?: string; value?: unknown }) => {
    if (ev && typeof ev.extensionId === "string") {
      invalidateWorldSettingsCache(ev.extensionId);
      if (ev.extensionId === "core" && ev.key === "worldPermissions") {
        worldPermissions.value = normalizeWorldPermissions(ev.value);
      }
    }
  });

  // Sync joinScene/leaveScene with currentSceneId (derived from role).
  // This handles Player auto-following active, and GM free navigation.
  if (!joinEffectInstalled) {
    joinEffectInstalled = true;
    effect(() => {
      const id = currentSceneId.value;
      if (!socket) return;
      if (id === lastJoinedScene) return;
      const s = socket;
      if (lastJoinedScene !== null) s.emit("leaveScene", lastJoinedScene);
      emitJoinScene(s, id);
    });
  }

  return socket;
}

export function setGmCamera(sceneId: string): void {
  // GM-only: locally navigate to a scene without dragging players along.
  // The effect in state/scene.ts will sync currentSceneId, which then triggers joinScene.
  gmCameraSceneId.value = sceneId;
}

export function setActiveSceneAsGM(sceneId: string): void {
  // Broadcast to everyone (including us). The server echoes ActiveSceneChanged back.
  sendIntent({ type: "SetActiveScene", sceneId });
}

export function createSceneRequest(sceneId: string, name: string, system: SceneSystem, img?: string | null, folder?: string | null): void {
  sendIntent({ type: "CreateScene", sceneId, name, system, ...(img !== undefined ? { img } : {}), ...(folder !== undefined ? { folder } : {}) });
}

export function updateSceneRequest(sceneId: string, name: string, system: SceneSystem, img?: string | null, folder?: string | null): void {
  sendIntent({ type: "UpdateScene", sceneId, name, system, ...(img !== undefined ? { img } : {}), ...(folder !== undefined ? { folder } : {}) });
}

export function createFolderRequest(
  folderId: string,
  name: string,
  scope?: string,
  parent?: string | null,
): void {
  sendIntent({
    type: "CreateFolder",
    folderId,
    name,
    ...(scope !== undefined ? { scope } : {}),
    ...(parent !== undefined ? { parent } : {}),
  });
}

export function updateFolderRequest(
  folderId: string,
  name: string,
  scope?: string,
  parent?: string | null,
): void {
  sendIntent({
    type: "UpdateFolder",
    folderId,
    name,
    ...(scope !== undefined ? { scope } : {}),
    ...(parent !== undefined ? { parent } : {}),
  });
}

export function showJournalRequest(journalId: string, targetUserIds?: string[]): void {
  sendIntent({
    type: "ShowJournal",
    journalId,
    ...(targetUserIds !== undefined ? { targetUserIds } : {}),
  });
}

export function audioControlRequest(
  action: AudioControlIntent["action"],
  opts?: { url?: string; name?: string; volume?: number },
): void {
  sendIntent({
    type: "AudioControl",
    action,
    ...(opts?.url !== undefined ? { url: opts.url } : {}),
    ...(opts?.name !== undefined ? { name: opts.name } : {}),
    ...(opts?.volume !== undefined ? { volume: opts.volume } : {}),
  });
}

export function deleteFolderRequest(folderId: string): void {
  sendIntent({ type: "DeleteFolder", folderId });
}

export function deleteSceneRequest(sceneId: string): void {
  sendIntent({ type: "DeleteScene", sceneId });
}

export function moveSceneRequest(sceneId: string, folder: string | null, index: number): void {
  sendIntent({ type: "MoveScene", sceneId, ...(folder !== null ? { folder } : {}), index });
}

export function sendIntent(intent: Intent): void {
  connectSocket().emit("intent", intent);
}

export function sendIntentWithAck(intent: Intent, timeoutMs = 5000): Promise<IntentAck> {
  return new Promise((resolve) => {
    let settled = false;
    const timer = window.setTimeout(() => {
      if (settled) return;
      settled = true;
      resolve({ ok: false, reason: "timeout" });
    }, timeoutMs);
    connectSocket().emit("intent", intent, (ack: IntentAck) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      resolve(ack ?? { ok: true });
    });
  });
}

export function createTokenRequest(
  sceneId: string,
  x: number,
  y: number,
  opts?: { actorId?: string },
): void {
  connectSocket().emit("createToken", {
    sceneId,
    x,
    y,
    ...(opts?.actorId !== undefined ? { actorId: opts.actorId } : {}),
  });
}

export function deleteTokenRequest(sceneId: string, tokenId: string): void {
  sendIntent({ type: "DeleteToken", sceneId, tokenId });
}

export function updateTokenRequest(
  sceneId: string,
  tokenId: string,
  patch: UpdateTokenIntent["patch"],
): void {
  sendIntent({ type: "UpdateToken", sceneId, tokenId, patch });
}

export function setTargetsRequest(sceneId: string, tokenIds: string[]): void {
  const clean = [...new Set(tokenIds)];
  if (myUserId.value) {
    setUserTargets(sceneId, myUserId.value, clean);
  }
  sendIntent({ type: "SetTargets", sceneId, tokenIds: clean });
}

export function toggleTargetRequest(sceneId: string, tokenId: string, additive = false): void {
  const next = computeNextTargets(targetedTokenIds.value, tokenId, additive);
  setTargetsRequest(sceneId, next);
}

export function clearTargetsRequest(sceneId: string): void {
  setTargetsRequest(sceneId, []);
}

export function sendChatMessage(text: string, actor?: RollActorRef, rollMode?: RollMode): void {
  connectSocket().emit("chatMessage", {
    text,
    ...(actor !== undefined ? { actor } : {}),
    ...(rollMode !== undefined ? { rollMode } : {}),
  });
}
