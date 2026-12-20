import type { ClientHudOverlaySlot } from "@rollforge/extension-api";
import { listHudOverlaysForSlot } from "../extensions/clientHudOverlays";

export function HudOverlays({ slot }: { slot: ClientHudOverlaySlot }) {
  const entries = listHudOverlaysForSlot(slot);
  if (entries.length === 0) return null;

  return (
    <>
      {entries.map(({ extensionId, registration, api }) => {
        const Overlay = registration.component;
        return (
          <div
            key={`${extensionId}:${registration.id}`}
            class="pointer-events-auto"
          >
            <Overlay api={api} />
          </div>
        );
      })}
    </>
  );
}
