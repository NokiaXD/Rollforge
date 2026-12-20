import { signal } from "@preact/signals";
import {
  DEFAULT_WORLD_PERMISSIONS,
  normalizeWorldPermissions,
  type WorldPermissions,
} from "@rollforge/protocol";

export const worldPermissions = signal<WorldPermissions>({ ...DEFAULT_WORLD_PERMISSIONS });

const EXT_ID = "core";
const KEY = "worldPermissions";

export async function loadWorldPermissions(): Promise<void> {
  try {
    const res = await fetch(`/api/world-settings/${EXT_ID}`, { credentials: "include" });
    if (!res.ok) return;
    const data = (await res.json()) as { settings?: Record<string, unknown> };
    const raw = data.settings?.[KEY];
    if (raw) {
      worldPermissions.value = normalizeWorldPermissions(raw);
    }
  } catch {
    // Keep defaults on transient fetch errors
  }
}

export async function saveWorldPermissions(next: WorldPermissions): Promise<boolean> {
  try {
    const res = await fetch(`/api/world-settings/${EXT_ID}/${KEY}`, {
      method: "PUT",
      credentials: "include",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ value: next }),
    });
    if (!res.ok) return false;
    worldPermissions.value = normalizeWorldPermissions(next);
    return true;
  } catch {
    return false;
  }
}
