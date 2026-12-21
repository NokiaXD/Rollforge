import { useEffect, useRef } from "preact/hooks";
import { contextMenu } from "../state/ui";

const MENU_WIDTH = 200;
const ITEM_HEIGHT = 32;

export function ContextMenu() {
  const state = contextMenu.value;
  const ref = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!state) return;
    const onDown = (e: MouseEvent) => {
      if (ref.current && !ref.current.contains(e.target as Node)) {
        contextMenu.value = null;
      }
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") contextMenu.value = null;
    };
    window.addEventListener("mousedown", onDown, true);
    window.addEventListener("keydown", onKey);
    return () => {
      window.removeEventListener("mousedown", onDown, true);
      window.removeEventListener("keydown", onKey);
    };
  }, [state]);

  if (!state) return null;

  const maxX = window.innerWidth - MENU_WIDTH - 8;
  const maxY = window.innerHeight - state.items.length * ITEM_HEIGHT - 8;
  const x = Math.max(8, Math.min(state.x, maxX));
  const y = Math.max(8, Math.min(state.y, maxY));

  return (
    <div
      ref={ref}
      role="menu"
      style={{ position: "fixed", left: x, top: y, zIndex: 60 }}
      class="rf-island-strong min-w-48 overflow-hidden rounded-[var(--rf-r-md)] p-1.5 text-xs"
      onContextMenu={(e) => e.preventDefault()}
    >
      {state.items.map((it, i) =>
        it.divider ? (
          <div key={i} class="my-1 border-t border-[var(--rf-outline-variant)]" />
        ) : (
          <button
            key={i}
            type="button"
            role="menuitem"
            disabled={it.disabled}
            onClick={(e) => {
              e.stopPropagation();
              if (it.disabled) return;
              it.onClick?.();
              contextMenu.value = null;
            }}
            class={`flex w-full items-center justify-between gap-3 rounded-[var(--rf-r-sm)] px-3 py-1.5 text-left font-medium transition-colors ${
              it.disabled
                ? "cursor-default font-bold text-[var(--rf-on-surface)]"
                : it.danger
                  ? "cursor-pointer text-[var(--rf-error)] hover:bg-[var(--rf-error-container)] hover:text-[var(--rf-on-error-container)]"
                  : "cursor-pointer text-[var(--rf-on-surface-variant)] hover:bg-[var(--rf-surface-highest)] hover:text-[var(--rf-on-surface)]"
            }`}
          >
            <span>{it.label}</span>
            {it.hint && (
              <span
                class={`text-[10px] font-mono ${
                  it.disabled ? "text-[var(--rf-primary)]" : "text-[var(--rf-on-surface-variant)]/80"
                }`}
              >
                {it.hint}
              </span>
            )}
          </button>
        ),
      )}
    </div>
  );
}
