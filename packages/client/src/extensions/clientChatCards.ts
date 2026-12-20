import type { ClientChatCardRegistration, ClientExtensionAPI } from "@rollforge/extension-api";

export interface RegisteredChatCard {
  extensionId: string;
  kind: string;
  component: ClientChatCardRegistration["component"];
  api: ClientExtensionAPI;
}

const cardRegistry = new Map<string, RegisteredChatCard>();

function makeKey(extensionId: string, kind: string): string {
  return `${extensionId}:${kind}`;
}

export function registerChatCardRenderer(entry: RegisteredChatCard): void {
  cardRegistry.set(makeKey(entry.extensionId, entry.kind), entry);
}

export function getChatCardRenderer(
  extensionId: string,
  kind: string,
): RegisteredChatCard | undefined {
  return cardRegistry.get(makeKey(extensionId, kind));
}

export function clearChatCardRenderers(): void {
  cardRegistry.clear();
}
