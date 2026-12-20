import type { Database as DB } from "better-sqlite3";

const SAFE_KEY_RE = /^[a-zA-Z0-9._-]{1,128}$/;

export function isValidSettingKey(value: string): boolean {
  return SAFE_KEY_RE.test(value);
}

interface SettingRow {
  key: string;
  value_json: string;
}

/**
 * Persists per-user, per-extension JSON settings in SQLite.
 */
export class ExtensionSettingsStore {
  constructor(private readonly db: DB) {
    this.db.exec(`
      CREATE TABLE IF NOT EXISTS user_extension_settings (
        user_id      TEXT    NOT NULL,
        extension_id TEXT    NOT NULL,
        key          TEXT    NOT NULL,
        value_json   TEXT    NOT NULL,
        updated_at   INTEGER NOT NULL,
        PRIMARY KEY (user_id, extension_id, key)
      );
      CREATE INDEX IF NOT EXISTS idx_ext_settings_user_ext
        ON user_extension_settings(user_id, extension_id);
      CREATE TABLE IF NOT EXISTS world_extension_settings (
        extension_id TEXT    NOT NULL,
        key          TEXT    NOT NULL,
        value_json   TEXT    NOT NULL,
        updated_at   INTEGER NOT NULL,
        PRIMARY KEY (extension_id, key)
      );
    `);
  }

  getAll(userId: string, extensionId: string): Record<string, unknown> {
    if (!isValidSettingKey(extensionId)) return {};
    const rows = this.db
      .prepare<[string, string], SettingRow>(
        `SELECT key, value_json FROM user_extension_settings WHERE user_id = ? AND extension_id = ?`,
      )
      .all(userId, extensionId);
    const out: Record<string, unknown> = {};
    for (const row of rows) {
      try {
        out[row.key] = JSON.parse(row.value_json);
      } catch {
        // Ignore malformed JSON rows rather than failing the whole settings map
      }
    }
    return out;
  }

  get(userId: string, extensionId: string, key: string): unknown | undefined {
    if (!isValidSettingKey(extensionId) || !isValidSettingKey(key)) return undefined;
    const row = this.db
      .prepare<[string, string, string], { value_json: string }>(
        `SELECT value_json FROM user_extension_settings WHERE user_id = ? AND extension_id = ? AND key = ?`,
      )
      .get(userId, extensionId, key);
    if (!row) return undefined;
    try {
      return JSON.parse(row.value_json);
    } catch {
      return undefined;
    }
  }

  set(userId: string, extensionId: string, key: string, value: unknown): void {
    if (!isValidSettingKey(extensionId)) {
      throw new Error(`Invalid extensionId: ${extensionId}`);
    }
    if (!isValidSettingKey(key)) {
      throw new Error(`Invalid setting key: ${key}`);
    }
    const serialized = JSON.stringify(value === undefined ? null : value);
    this.db
      .prepare(
        `INSERT INTO user_extension_settings (user_id, extension_id, key, value_json, updated_at)
         VALUES (?, ?, ?, ?, ?)
         ON CONFLICT(user_id, extension_id, key)
         DO UPDATE SET value_json = excluded.value_json, updated_at = excluded.updated_at`,
      )
      .run(userId, extensionId, key, serialized, Date.now());
  }

  getWorldAll(extensionId: string): Record<string, unknown> {
    if (!isValidSettingKey(extensionId)) return {};
    const rows = this.db
      .prepare<[string], SettingRow>(
        `SELECT key, value_json FROM world_extension_settings WHERE extension_id = ?`,
      )
      .all(extensionId);
    const out: Record<string, unknown> = {};
    for (const row of rows) {
      try {
        out[row.key] = JSON.parse(row.value_json);
      } catch {
        // Ignore malformed JSON rows
      }
    }
    return out;
  }

  getWorld(extensionId: string, key: string): unknown | undefined {
    if (!isValidSettingKey(extensionId) || !isValidSettingKey(key)) return undefined;
    const row = this.db
      .prepare<[string, string], { value_json: string }>(
        `SELECT value_json FROM world_extension_settings WHERE extension_id = ? AND key = ?`,
      )
      .get(extensionId, key);
    if (!row) return undefined;
    try {
      return JSON.parse(row.value_json);
    } catch {
      return undefined;
    }
  }

  setWorld(extensionId: string, key: string, value: unknown): void {
    if (!isValidSettingKey(extensionId)) {
      throw new Error(`Invalid extensionId: ${extensionId}`);
    }
    if (!isValidSettingKey(key)) {
      throw new Error(`Invalid setting key: ${key}`);
    }
    const serialized = JSON.stringify(value === undefined ? null : value);
    this.db
      .prepare(
        `INSERT INTO world_extension_settings (extension_id, key, value_json, updated_at)
         VALUES (?, ?, ?, ?)
         ON CONFLICT(extension_id, key)
         DO UPDATE SET value_json = excluded.value_json, updated_at = excluded.updated_at`,
      )
      .run(extensionId, key, serialized, Date.now());
  }
}
