import { signal } from "@preact/signals";

const caches = new Map<string, Record<string, unknown>>();

/** Bumped whenever any extension's world settings are invalidated via socket or saved. */
export const worldSettingsRevision = signal<number>(0);

export function getWorldSettingsCache(extensionId: string): Record<string, unknown> | undefined {
  return caches.get(extensionId);
}

export function setWorldSettingsCache(extensionId: string, data: Record<string, unknown>): void {
  caches.set(extensionId, data);
}

export function invalidateWorldSettingsCache(extensionId: string): void {
  caches.delete(extensionId);
  worldSettingsRevision.value++;
}
