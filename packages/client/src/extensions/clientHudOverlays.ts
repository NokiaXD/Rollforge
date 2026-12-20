import { signal } from "@preact/signals";
import type {
  ClientExtensionAPI,
  ClientHudOverlayRegistration,
  ClientHudOverlaySlot,
} from "@rollforge/extension-api";

export interface RegisteredHudOverlay {
  extensionId: string;
  registration: ClientHudOverlayRegistration;
  api: ClientExtensionAPI;
}

export const hudOverlays = signal<RegisteredHudOverlay[]>([]);

export function registerHudOverlay(
  extensionId: string,
  registration: ClientHudOverlayRegistration,
  api: ClientExtensionAPI,
): () => void {
  const key = `${extensionId}:${registration.id}`;
  const filtered = hudOverlays.value.filter(
    (entry) => `${entry.extensionId}:${entry.registration.id}` !== key,
  );
  hudOverlays.value = [...filtered, { extensionId, registration, api }];
  return () => {
    hudOverlays.value = hudOverlays.value.filter(
      (entry) => `${entry.extensionId}:${entry.registration.id}` !== key,
    );
  };
}

export function listHudOverlaysForSlot(slot: ClientHudOverlaySlot): RegisteredHudOverlay[] {
  return hudOverlays.value
    .filter((entry) => entry.registration.slot === slot)
    .sort((a, b) => (a.registration.order ?? 0) - (b.registration.order ?? 0));
}

export function clearHudOverlays(): void {
  hudOverlays.value = [];
}
