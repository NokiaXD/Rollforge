import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { openWorldDb } from "../db/connection";
import { DocumentStore } from "../db/documentStore";
import { createAudioState, handleCampaignIntent } from "./campaignHandlers";

describe("campaignHandlers", () => {
  let dir: string;
  let store: DocumentStore;
  let db: ReturnType<typeof openWorldDb>;

  beforeEach(() => {
    dir = mkdtempSync(join(tmpdir(), "rf-campaign-"));
    db = openWorldDb(join(dir, "world.db"));
    store = new DocumentStore(db);
  });

  afterEach(() => {
    db.close();
    rmSync(dir, { recursive: true, force: true });
  });

  it("broadcasts JournalShown when GM triggers ShowJournal and rejects Players", () => {
    store.save({
      id: "j-1",
      type: "Journal",
      name: "Pista",
      system: { content: "Texto secreto" },
      flags: {},
      ownership: { default: "NONE" },
    });

    const ioEmit = vi.fn();
    const sockEmit = vi.fn();
    const io = { emit: ioEmit, to: () => ({ emit: ioEmit }) } as any;
    const socket = { emit: sockEmit } as any;
    const audioState = createAudioState();

    const handledPlayer = handleCampaignIntent(
      { type: "ShowJournal", journalId: "j-1" },
      { io, socket, userId: "p1", username: "Player1", isGM: false, documents: store, audioState },
    );
    expect(handledPlayer).toBe(true);
    expect(sockEmit).toHaveBeenCalledWith("intentRejected", expect.objectContaining({ reason: "forbidden" }));

    const handledGm = handleCampaignIntent(
      { type: "ShowJournal", journalId: "j-1" },
      { io, socket, userId: "gm1", username: "GM", isGM: true, documents: store, audioState },
    );
    expect(handledGm).toBe(true);
    expect(ioEmit).toHaveBeenCalledWith(
      "event",
      expect.objectContaining({ type: "JournalShown", journalId: "j-1", name: "Pista" }),
    );
  });

  it("updates audioState and emits AudioState / AudioSfx for GM", () => {
    const ioEmit = vi.fn();
    const sockEmit = vi.fn();
    const io = { emit: ioEmit } as any;
    const socket = { emit: sockEmit } as any;
    const audioState = createAudioState();

    handleCampaignIntent(
      { type: "AudioControl", action: "playAmbient", url: "/uploads/bgm.ogg", name: "Taberna", volume: 0.5 },
      { io, socket, userId: "gm1", username: "GM", isGM: true, documents: store, audioState },
    );
    expect(audioState.ambient?.url).toBe("/uploads/bgm.ogg");
    expect(ioEmit).toHaveBeenCalledWith("event", expect.objectContaining({ type: "AudioState" }));

    handleCampaignIntent(
      { type: "AudioControl", action: "playSfx", url: "/uploads/boom.wav", name: "Explosión" },
      { io, socket, userId: "gm1", username: "GM", isGM: true, documents: store, audioState },
    );
    expect(ioEmit).toHaveBeenCalledWith("event", expect.objectContaining({ type: "AudioSfx", url: "/uploads/boom.wav" }));

    handleCampaignIntent(
      { type: "AudioControl", action: "stopAmbient" },
      { io, socket, userId: "gm1", username: "GM", isGM: true, documents: store, audioState },
    );
    expect(audioState.ambient).toBeNull();
  });
});
