import { signal } from "@preact/signals";
import type { ClientTokenHudRegistration } from "@rollforge/extension-api";

export interface RegisteredTokenHudButton {
  extensionId: string;
  registration: ClientTokenHudRegistration;
}

export const tokenHudButtons = signal<RegisteredTokenHudButton[]>([]);

export function registerTokenHudButton(
  extensionId: string,
  registration: ClientTokenHudRegistration,
): () => void {
  const entry: RegisteredTokenHudButton = { extensionId, registration };
  tokenHudButtons.value = [
    ...tokenHudButtons.value.filter(
      (b) => !(b.extensionId === extensionId && b.registration.id === registration.id),
    ),
    entry,
  ];
  return () => {
    tokenHudButtons.value = tokenHudButtons.value.filter((b) => b !== entry);
  };
}

export function clearTokenHudButtons(): void {
  tokenHudButtons.value = [];
}
