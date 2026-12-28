import { useEffect, useState } from "preact/hooks";
import { LuCrosshair, LuFileText } from "react-icons/lu";
import type { ClientSceneToken } from "@rollforge/extension-api";
import { getViewport, onViewportReady } from "../canvas/currentViewport";
import { resolveTokenBars } from "../canvas/tokenBars";
import { tokenHudButtons } from "../extensions/clientTokenHud";
import { documents } from "../state/documents";
import {
  cellSize,
  draggedTokenPosition,
  selectedTokenIds,
  targetedTokenIds,
  tokens,
} from "../state/scene";
import { isMobileViewport } from "../state/layout";
import { openDocument } from "../state/ui";
import { toggleTargetRequest } from "../net/socket";
import { Icon } from "./Icon";

export function TokenHud() {
  const selectedIds = selectedTokenIds.value;
  const buttons = tokenHudButtons.value;
  const isMobile = isMobileViewport.value;
  const [, setTick] = useState(0);

  useEffect(() => {
    let cleanupVp: (() => void) | undefined;
    const attach = (vp: ReturnType<typeof getViewport>) => {
      cleanupVp?.();
      if (!vp) return;
      const bump = () => setTick((t) => t + 1);
      vp.on("moved", bump);
      vp.on("zoomed", bump);
      cleanupVp = () => {
        vp.off("moved", bump);
        vp.off("zoomed", bump);
      };
    };
    attach(getViewport());
    onViewportReady((vp) => attach(vp));
    return () => cleanupVp?.();
  }, []);

  if (selectedIds.size !== 1) return null;
  const tokenId = selectedIds.values().next().value;
  if (!tokenId) return null;
  const token = tokens.value.get(tokenId);
  const vp = getViewport();
  if (!token || !vp) return null;

  const isTargeted = targetedTokenIds.value.has(token.id);
  const snapshot: ClientSceneToken = {
    id: token.id,
    x: token.x,
    y: token.y,
    w: token.w,
    h: token.h,
    ...(token.actorId !== undefined ? { actorId: token.actorId } : {}),
    ...(token.name !== undefined ? { name: token.name } : {}),
    ...(token.bars !== undefined ? { bars: token.bars } : {}),
    ...(token.flags !== undefined ? { flags: token.flags } : {}),
  };

  const visible = buttons.filter((b) => (b.registration.when ? b.registration.when(snapshot) : true));
  const cell = cellSize.value;
  const dragPos = draggedTokenPosition.value;
  const renderX = dragPos?.tokenId === token.id ? dragPos.x : token.x;
  const renderY = dragPos?.tokenId === token.id ? dragPos.y : token.y;
  const anchor = vp.toScreen(renderX, renderY - (token.h * cell) / 2);
  const displayName = token.name || token.id.slice(0, 8);
  const initials = displayName.slice(0, 2).toUpperCase();
  const actorDoc = token.actorId ? documents.value.get(token.actorId) ?? null : null;
  const primaryBar = resolveTokenBars(token.bars, actorDoc)[0] ?? null;

  // On mobile, dock Token HUD cleanly beneath the top island so it stays legible and tappable.
  const positionStyle = isMobile
    ? { left: "50%", top: "62px", transform: "translateX(-50%)" }
    : {
        left: `${Math.max(140, Math.min(window.innerWidth - 140, Math.round(anchor.x)))}px`,
        top: `${Math.max(66, Math.round(anchor.y - 54))}px`,
        transform: "translateX(-50%)",
      };

  return (
    <div
      data-rf-shell="token-hud"
      class="rf-island-strong pointer-events-auto fixed z-30 flex max-w-[calc(100vw-20px)] items-center gap-1 overflow-x-auto rounded-[var(--rf-r-pill)] p-1.5"
      style={positionStyle}
    >
      <div class="flex shrink-0 items-center gap-2 pl-1 pr-2">
        {token.img ? (
          <img
            src={token.img}
            alt={displayName}
            class="h-6 w-6 shrink-0 rounded-[var(--rf-r-pill)] object-cover"
          />
        ) : (
          <span class="grid h-6 w-6 shrink-0 place-items-center rounded-[var(--rf-r-pill)] bg-[var(--rf-primary-container)] text-[10px] font-extrabold text-[var(--rf-on-primary-container)]">
            {initials}
          </span>
        )}
        <span class="max-w-[110px] truncate text-xs font-bold text-[var(--rf-on-surface)]">
          {displayName}
        </span>
      </div>

      {primaryBar && (
        <span class="shrink-0 rounded-[var(--rf-r-pill)] bg-[color-mix(in_srgb,var(--rf-success)_16%,transparent)] px-2 py-0.5 font-mono text-[10.5px] font-bold text-[var(--rf-success)] tabular-nums">
          {primaryBar.value}/{primaryBar.max}
        </span>
      )}

      <div class="mx-0.5 h-4 w-px shrink-0 bg-[var(--rf-outline-variant)]" />

      <button
        type="button"
        title={isTargeted ? "Dejar de apuntar (T)" : "Apuntar objetivo (T)"}
        onClick={(e) => toggleTargetRequest(token.sceneId, token.id, e.shiftKey)}
        class={`flex h-7 shrink-0 items-center gap-1 rounded-[var(--rf-r-pill)] px-2.5 text-[11px] font-bold transition-colors cursor-pointer ${
          isTargeted
            ? "bg-[var(--rf-error-container)] text-[var(--rf-on-error-container)]"
            : "text-[var(--rf-on-surface)] hover:bg-[color-mix(in_srgb,var(--rf-on-surface)_10%,transparent)]"
        }`}
      >
        <LuCrosshair className="h-3.5 w-3.5" aria-hidden="true" />
        <span>{isTargeted ? "Objetivo" : "Apuntar"}</span>
      </button>

      {token.actorId && (
        <button
          type="button"
          title="Abrir ficha vinculada"
          onClick={() => openDocument(token.actorId!)}
          class="flex h-7 shrink-0 items-center gap-1 rounded-[var(--rf-r-pill)] bg-[var(--rf-primary)] px-2.5 text-[11px] font-bold text-[var(--rf-on-primary)] hover:brightness-105 transition-all cursor-pointer"
        >
          <LuFileText className="h-3.5 w-3.5" aria-hidden="true" />
          <span>Ficha</span>
        </button>
      )}

      {visible.map(({ extensionId, registration }) => {
        const Custom = registration.component;
        if (Custom) {
          return (
            <div key={`${extensionId}:${registration.id}`} class="flex shrink-0 items-center">
              <Custom token={snapshot} />
            </div>
          );
        }
        return (
          <button
            key={`${extensionId}:${registration.id}`}
            type="button"
            title={registration.label}
            onClick={() => registration.onClick?.(snapshot)}
            class="flex h-7 shrink-0 items-center gap-1 rounded-[var(--rf-r-pill)] px-2.5 text-[11px] font-bold text-[var(--rf-on-surface)] hover:bg-[color-mix(in_srgb,var(--rf-on-surface)_10%,transparent)] cursor-pointer"
          >
            {registration.icon && <Icon icon={registration.icon} class="h-3.5 w-3.5" />}
            <span>{registration.label}</span>
          </button>
        );
      })}
    </div>
  );
}
