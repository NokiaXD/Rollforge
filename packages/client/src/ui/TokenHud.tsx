import { useEffect, useState } from "preact/hooks";
import { LuCrosshair } from "react-icons/lu";
import type { ClientSceneToken } from "@rollforge/extension-api";
import { getViewport, onViewportReady } from "../canvas/currentViewport";
import { tokenHudButtons } from "../extensions/clientTokenHud";
import { cellSize, selectedTokenIds, targetedTokenIds, tokens } from "../state/scene";
import { toggleTargetRequest } from "../net/socket";
import { Icon } from "./Icon";

export function TokenHud() {
  const selectedIds = selectedTokenIds.value;
  const buttons = tokenHudButtons.value;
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
  const anchor = vp.toScreen(token.x + (token.w * cell) / 2, token.y - (token.h * cell) / 2);

  return (
    <div
      class="pointer-events-auto absolute z-30 flex flex-col gap-1 rounded-md border border-white/15 bg-slate-900/90 p-1 shadow-lg backdrop-blur-md"
      style={{
        left: `${Math.round(anchor.x + 8)}px`,
        top: `${Math.round(anchor.y)}px`,
      }}
    >
      <button
        type="button"
        title={isTargeted ? "Dejar de apuntar (T)" : "Apuntar objetivo (T)"}
        onClick={(e) => toggleTargetRequest(token.sceneId, token.id, e.shiftKey)}
        class={`flex items-center gap-1.5 rounded px-2 py-1 text-xs transition-colors ${
          isTargeted
            ? "bg-red-500/25 text-red-200 ring-1 ring-red-500/50 hover:bg-red-500/35"
            : "text-slate-200 hover:bg-white/10 hover:text-white"
        }`}
      >
        <LuCrosshair className="h-3.5 w-3.5" aria-hidden="true" />
        <span>{isTargeted ? "Objetivo" : "Apuntar"}</span>
      </button>
      {visible.map(({ extensionId, registration }) => {
        const Custom = registration.component;
        if (Custom) {
          return (
            <div key={`${extensionId}:${registration.id}`}>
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
            class="flex items-center gap-1.5 rounded px-2 py-1 text-xs text-slate-200 hover:bg-white/10 hover:text-white"
          >
            {registration.icon && <Icon icon={registration.icon} class="h-3.5 w-3.5" />}
            <span>{registration.label}</span>
          </button>
        );
      })}
    </div>
  );
}
