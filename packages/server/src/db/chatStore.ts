import type { Database as DB } from "better-sqlite3";
import { randomUUID } from "node:crypto";
import type {
  ChatCardPayload,
  ChatMessageEvent,
  DiceResult,
  DiceRoll,
  RollActor,
  RollMode,
  UserRole,
} from "@rollforge/protocol";

interface ChatRow {
  seq: number;
  id: string;
  user_id: string;
  username: string;
  role: UserRole;
  kind: "chat" | "roll";
  text: string;
  rolls_json: string | null;
  result_json: string | null;
  actor_type: "user" | "character" | null;
  actor_id: string | null;
  actor_name: string | null;
  whisper_to: string | null;
  roll_mode: RollMode | null;
  card_json: string | null;
  flags_json: string | null;
  created_at: number;
}

export interface RecentOptions {
  beforeSeq?: number;
  forUser?: {
    userId: string;
    username?: string;
    isGM?: boolean;
  };
}

interface InsertChatEvent {
  userId: string;
  username: string;
  role: UserRole;
  kind: "chat" | "roll";
  text: string;
  rolls?: DiceRoll[];
  result?: DiceResult;
  actor?: RollActor;
  whisperTo?: string;
  rollMode?: RollMode;
  card?: ChatCardPayload;
  flags?: Record<string, Record<string, unknown>>;
  createdAt: number;
}

export interface UpdateChatEventPatch {
  text?: string;
  card?: ChatCardPayload | null;
  flags?: Record<string, Record<string, unknown>>;
  rollMode?: RollMode;
}

// append-only chat history. Recent(limit) is the hot path; pagination by seq is for later.
// lastSeq() exists so the connect handler can stamp dedupe-stamps on the client if it ever needs to.
export class ChatStore {
  // Shared better-sqlite3 handle from openWorldDb. Never exposed to consumers.
  private db: DB;

  constructor(db: DB) {
    this.db = db;
  }

  reattach(db: DB): void {
    this.db = db;
  }

  // the underlying DB handle is owned by db/connection.ts and torn down by
  // createRollforgeServer. close() is a no-op so tests can call store.close() uniformly.
  close(): void {
    // intentionally empty
  }

  // Persists and returns the event with server-assigned seq + id. Each kind carries its own JSON columns;
  // actor snapshot is split into type/id/name columns so historical rolls don't read against the live table.
  append(ev: InsertChatEvent): ChatMessageEvent {
    const id = randomUUID();
    const tx = this.db.transaction((input: InsertChatEvent) => {
      const stmt = this.db.prepare(
        `INSERT INTO chat_messages
           (id, user_id, username, role, kind, text, rolls_json, result_json,
            actor_type, actor_id, actor_name, whisper_to, roll_mode, card_json, flags_json, created_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      );
      const info = stmt.run(
        id,
        input.userId,
        input.username,
        input.role,
        input.kind,
        input.text,
        input.kind === "roll" ? JSON.stringify(input.rolls ?? []) : null,
        input.kind === "roll" ? JSON.stringify(input.result ?? null) : null,
        input.actor?.type ?? null,
        input.actor?.type === "character"
          ? input.actor.characterId
          : input.actor?.type === "user"
            ? input.actor.userId
            : null,
        input.actor?.name ?? null,
        input.whisperTo ?? null,
        input.rollMode ?? null,
        input.card ? JSON.stringify(input.card) : null,
        input.flags ? JSON.stringify(input.flags) : null,
        input.createdAt,
      );
      return Number(info.lastInsertRowid);
    });
    const seq = tx(ev);
    const out: ChatMessageEvent = {
      type: "ChatMessage",
      seq,
      id,
      userId: ev.userId,
      username: ev.username,
      role: ev.role,
      kind: ev.kind,
      text: ev.text,
      createdAt: ev.createdAt,
    };
    if (ev.kind === "roll") {
      if (ev.rolls) out.rolls = ev.rolls;
      if (ev.result) out.result = ev.result;
    }
    if (ev.actor) out.actor = ev.actor;
    if (ev.whisperTo) out.whisperTo = ev.whisperTo;
    if (ev.rollMode) out.rollMode = ev.rollMode;
    if (ev.card) out.card = ev.card;
    if (ev.flags) out.flags = ev.flags;
    return out;
  }

  getById(id: string): ChatMessageEvent | null {
    const row = this.db
      .prepare(
        `SELECT seq, id, user_id, username, role, kind, text, rolls_json, result_json,
                actor_type, actor_id, actor_name, whisper_to, roll_mode, card_json, flags_json, created_at
           FROM chat_messages
          WHERE id = ?`,
      )
      .get(id) as ChatRow | undefined;
    return row ? this.toEvent(row) : null;
  }

  update(id: string, patch: UpdateChatEventPatch): ChatMessageEvent | null {
    const tx = this.db.transaction((msgId: string, p: UpdateChatEventPatch) => {
      const existing = this.getById(msgId);
      if (!existing) return null;
      const sets: string[] = [];
      const params: unknown[] = [];

      if (p.text !== undefined) {
        sets.push("text = ?");
        params.push(p.text);
      }
      if (p.card !== undefined) {
        sets.push("card_json = ?");
        params.push(p.card === null ? null : JSON.stringify(p.card));
      }
      if (p.flags !== undefined) {
        sets.push("flags_json = ?");
        params.push(JSON.stringify(p.flags));
      }
      if (p.rollMode !== undefined) {
        sets.push("roll_mode = ?");
        params.push(p.rollMode);
      }
      if (sets.length === 0) return existing;

      params.push(msgId);
      this.db.prepare(`UPDATE chat_messages SET ${sets.join(", ")} WHERE id = ?`).run(...params);
      return this.getById(msgId);
    });
    return tx(id, patch);
  }

  delete(id: string): boolean {
    const info = this.db.prepare(`DELETE FROM chat_messages WHERE id = ?`).run(id);
    return info.changes > 0;
  }

  // Returns the last `limit` messages in ascending seq order. If `beforeSeq` is provided,
  // only messages with seq < beforeSeq are returned (for pagination).
  // If `forUser` is provided, whispers are scoped so that only the sender and recipient can see them.
  recent(limit: number, beforeSeqOrOpts?: number | RecentOptions, maybeOpts?: RecentOptions): ChatMessageEvent[] {
    const cap = Math.max(0, Math.min(limit, 1000));
    let beforeSeq: number | undefined;
    let opts: RecentOptions | undefined;

    if (typeof beforeSeqOrOpts === "number") {
      beforeSeq = beforeSeqOrOpts;
      opts = maybeOpts;
    } else if (beforeSeqOrOpts && typeof beforeSeqOrOpts === "object") {
      beforeSeq = beforeSeqOrOpts.beforeSeq;
      opts = beforeSeqOrOpts;
    }

    const conditions: string[] = [];
    const params: unknown[] = [];

    if (beforeSeq !== undefined) {
      conditions.push("seq < ?");
      params.push(beforeSeq);
    }

    if (opts?.forUser) {
      const { userId, username, isGM } = opts.forUser;
      if (username) {
        conditions.push("(whisper_to IS NULL OR user_id = ? OR whisper_to = ? OR whisper_to = ?)");
        params.push(userId, userId, username);
      } else {
        conditions.push("(whisper_to IS NULL OR user_id = ? OR whisper_to = ?)");
        params.push(userId, userId);
      }
      if (!isGM) {
        // GM/blind rolls only reach GM + sender; self rolls only reach sender.
        conditions.push(
          "(roll_mode IS NULL OR roll_mode = 'public' OR user_id = ?)",
        );
        params.push(userId);
      } else {
        // Even GM does not see another player's self roll.
        conditions.push("(roll_mode IS NULL OR roll_mode != 'self' OR user_id = ?)");
        params.push(userId);
      }
    }

    const whereClause = conditions.length > 0 ? `WHERE ${conditions.join(" AND ")}` : "";
    const sql = `
      SELECT seq, id, user_id, username, role, kind, text, rolls_json, result_json,
             actor_type, actor_id, actor_name, whisper_to, roll_mode, card_json, flags_json, created_at
        FROM chat_messages
       ${whereClause}
       ORDER BY seq DESC
       LIMIT ?
    `;
    params.push(cap);

    const rows = this.db.prepare(sql).all(...params) as ChatRow[];
    const forUser = opts?.forUser;
    return rows.reverse().map((row) => {
      const ev = this.toEvent(row);
      if (forUser && !forUser.isGM && ev.rollMode === "blind" && ev.userId === forUser.userId) {
        return redactBlindRoll(ev);
      }
      return ev;
    });
  }

  private toEvent = (row: ChatRow): ChatMessageEvent => {
    const ev: ChatMessageEvent = {
      type: "ChatMessage",
      seq: row.seq,
      id: row.id,
      userId: row.user_id,
      username: row.username,
      role: row.role,
      kind: row.kind,
      text: row.text,
      createdAt: row.created_at,
    };
    if (row.whisper_to) {
      ev.whisperTo = row.whisper_to;
    }
    if (row.roll_mode) {
      ev.rollMode = row.roll_mode;
    }
    if (row.card_json) {
      try {
        ev.card = JSON.parse(row.card_json) as ChatCardPayload;
      } catch {
        // malformed card JSON skipped
      }
    }
    if (row.flags_json) {
      try {
        ev.flags = JSON.parse(row.flags_json) as Record<string, Record<string, unknown>>;
      } catch {
        // malformed flags JSON skipped
      }
    }
    if (row.kind === "roll") {
      try {
        if (row.rolls_json) ev.rolls = JSON.parse(row.rolls_json) as DiceRoll[];
      } catch {
        // malformed row skipped — schema guard should have prevented this.
      }
      try {
        if (row.result_json) ev.result = JSON.parse(row.result_json) as DiceResult;
      } catch {
        // ditto
      }
    }
    if (row.actor_type === "user" && row.actor_id && row.actor_name) {
      ev.actor = { type: "user", userId: row.actor_id, name: row.actor_name };
    } else if (row.actor_type === "character" && row.actor_id && row.actor_name) {
      ev.actor = { type: "character", characterId: row.actor_id, name: row.actor_name };
    }
    return ev;
  };
}

export function redactBlindRoll(ev: ChatMessageEvent): ChatMessageEvent {
  const { rolls: _rolls, result: _result, card: _card, ...rest } = ev;
  return {
    ...rest,
    text: "(Tirada oculta enviada al GM)",
    blinded: true,
  };
}
