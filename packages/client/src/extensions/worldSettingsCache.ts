const caches = new Map<string, Record<string, unknown>>();

export function getWorldSettingsCache(extensionId: string): Record<string, unknown> | undefined {
  return caches.get(extensionId);
}

export function setWorldSettingsCache(extensionId: string, data: Record<string, unknown>): void {
  caches.set(extensionId, data);
}

export function invalidateWorldSettingsCache(extensionId: string): void {
  caches.delete(extensionId);
}
