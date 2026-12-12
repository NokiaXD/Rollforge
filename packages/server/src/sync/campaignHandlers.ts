import type { Server as SocketIOServer, Socket } from "socket.io";
import type {
  AudioSfxEvent,
  AudioState,
  AudioStateEvent,
  Intent,
  Journal,
  JournalShownEvent,
} from "@rollforge/protocol";
import type { DocumentStore } from "../db/documentStore";

export interface CampaignHandlerDeps {
  io: SocketIOServer;
  socket: Socket;
  userId: string;
  username: string;
  isGM: boolean;
  documents: DocumentStore | undefined;
  audioState: AudioState;
}

export function createAudioState(): AudioState {
  return { ambient: null };
}

export function handleCampaignIntent(intent: Intent, deps: CampaignHandlerDeps): boolean {
  const { io, socket, username, isGM, documents, audioState } = deps;

  if (intent.type === "ShowJournal") {
    if (!isGM) {
      socket.emit("intentRejected", { intent, reason: "forbidden" });
      return true;
    }
    const doc = documents?.getById(intent.journalId) as Journal | null | undefined;
    if (!doc || doc.type !== "Journal") {
      socket.emit("intentRejected", { intent, reason: "not-found" });
      return true;
    }
    const ev: JournalShownEvent = {
      type: "JournalShown",
      journalId: doc.id,
      name: doc.name,
      content: typeof doc.system?.content === "string" ? doc.system.content : "",
      ...(doc.img ?? doc.system?.img ? { img: (doc.img ?? doc.system?.img) as string } : {}),
      shownBy: username,
    };
    if (Array.isArray(intent.targetUserIds) && intent.targetUserIds.length > 0) {
      for (const uid of intent.targetUserIds) {
        io.to(`user:${uid}`).emit("event", ev);
      }
      // Always echo to the GM who triggered it
      socket.emit("event", ev);
    } else {
      io.emit("event", ev);
    }
    return true;
  }

  if (intent.type === "AudioControl") {
    if (!isGM) {
      socket.emit("intentRejected", { intent, reason: "forbidden" });
      return true;
    }
    const vol =
      typeof intent.volume === "number" && Number.isFinite(intent.volume)
        ? Math.max(0, Math.min(1, intent.volume))
        : 0.7;

    if (intent.action === "stopAmbient") {
      audioState.ambient = null;
      const ev: AudioStateEvent = { type: "AudioState", state: { ambient: null } };
      io.emit("event", ev);
      return true;
    }

    if (typeof intent.url !== "string" || !intent.url) {
      socket.emit("intentRejected", { intent, reason: "invalid" });
      return true;
    }

    if (intent.action === "playAmbient") {
      audioState.ambient = {
        url: intent.url,
        name: intent.name ?? "Ambiente",
        playing: true,
        volume: vol,
      };
      const ev: AudioStateEvent = {
        type: "AudioState",
        state: { ambient: { ...audioState.ambient } },
      };
      io.emit("event", ev);
      return true;
    }

    if (intent.action === "playSfx") {
      const ev: AudioSfxEvent = {
        type: "AudioSfx",
        url: intent.url,
        name: intent.name ?? "SFX",
        volume: vol,
      };
      io.emit("event", ev);
      return true;
    }

    socket.emit("intentRejected", { intent, reason: "invalid" });
    return true;
  }

  return false;
}
