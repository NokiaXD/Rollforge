import { signal } from "@preact/signals";
import type { ClientChatAccessoryRegistration, ClientExtensionAPI } from "@rollforge/extension-api";

export interface ClientChatAccessoryEntry {
  accessory: ClientChatAccessoryRegistration;
  api: ClientExtensionAPI;
  extensionId: string;
}

const accessories = signal<readonly ClientChatAccessoryEntry[]>([]);

export function registerChatAccessory(entry: ClientChatAccessoryEntry): void {
  const existingIdx = accessories.value.findIndex((a) => a.accessory.id === entry.accessory.id);
  if (existingIdx >= 0) {
    accessories.value = accessories.value.map((a, i) => (i === existingIdx ? entry : a));
  } else {
    accessories.value = [...accessories.value, entry];
  }
}

export function listChatAccessories(): readonly ClientChatAccessoryEntry[] {
  return accessories.value;
}

export function clearChatAccessoriesFor(extensionId: string): void {
  accessories.value = accessories.value.filter((a) => a.extensionId !== extensionId);
}
