import { useEffect, useRef, useState } from "preact/hooks";
import {
  LuDices,
  LuEye,
  LuEyeOff,
  LuLocateFixed,
  LuPlus,
  LuSettings,
  LuSparkles,
  LuUserPlus,
} from "react-icons/lu";
import { currentUser } from "../../state/auth";
import { activeCanvasTool, currentSceneId } from "../../state/scene";
import { createTokenRequest, sendChatMessage } from "../../net/socket";
import { getViewport } from "../../canvas/currentViewport";
import {
  cleanMapMode,
  isMobileViewport,
  isRightSidebarEffectiveOpen,
  openMobileSheet,
  toggleCleanMapMode,
  toggleRightSidebar,
} from "../../state/layout";
import { settingsModalOpen } from "../../state/ui";
import { addToast } from "../../state/toasts";

export function QuickActionsFab() {
  const [open, setOpen] = useState(false);
  const wrapRef = useRef<HTMLDivElement>(null);
  const isGM = currentUser.value?.role === "GM";
  const isMobile = isMobileViewport.value;

  useEffect(() => {
    if (!open) return;
    const onDown = (e: MouseEvent) => {
      if (wrapRef.current && !wrapRef.current.contains(e.target as Node)) {
        setOpen(false);
      }
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") setOpen(false);
    };
    window.addEventListener("mousedown", onDown, true);
    window.addEventListener("keydown", onKey);
    return () => {
      window.removeEventListener("mousedown", onDown, true);
      window.removeEventListener("keydown", onKey);
    };
  }, [open]);

  const closeAnd = (fn: () => void) => {
    setOpen(false);
    fn();
  };

  return (
    <div ref={wrapRef} class="pointer-events-auto relative shrink-0">
      <div
        class={`absolute bottom-[66px] right-0 flex flex-col items-end gap-2 transition-all duration-200 ${
          open
            ? "pointer-events-auto translate-y-0 scale-100 opacity-100"
            : "pointer-events-none translate-y-2.5 scale-95 opacity-0"
        }`}
        style={{ transitionTimingFunction: "var(--rf-spring-bounce)" }}
      >
        <button
          type="button"
          onClick={() =>
            closeAnd(() => {
              sendChatMessage("/roll 1d20");
              if (isMobile) {
                openMobileSheet("chat");
              } else if (!isRightSidebarEffectiveOpen.value || cleanMapMode.value) {
                cleanMapMode.value = false;
                if (!isRightSidebarEffectiveOpen.value) toggleRightSidebar();
              }
            })
          }
          class="flex h-11 items-center gap-2 whitespace-nowrap rounded-[var(--rf-r-pill)] bg-[var(--rf-primary-container)] px-4 text-xs font-bold text-[var(--rf-on-primary-container)] shadow-[var(--rf-elev-island)] transition-transform hover:-translate-x-1 cursor-pointer"
        >
          <LuDices className="h-4 w-4" aria-hidden="true" />
          <span>Tirada rápida (1d20)</span>
        </button>

        <button
          type="button"
          onClick={() =>
            closeAnd(() => {
              activeCanvasTool.value = "ping";
              addToast({ text: "Herramienta Ping activa — toca el mapa", kind: "info" });
            })
          }
          class="flex h-11 items-center gap-2 whitespace-nowrap rounded-[var(--rf-r-pill)] bg-[var(--rf-primary-container)] px-4 text-xs font-bold text-[var(--rf-on-primary-container)] shadow-[var(--rf-elev-island)] transition-transform hover:-translate-x-1 cursor-pointer"
        >
          <LuLocateFixed className="h-4 w-4" aria-hidden="true" />
          <span>Enviar ping al mapa</span>
        </button>

        {isGM && (
          <button
            type="button"
            onClick={() =>
              closeAnd(() => {
                const vp = getViewport();
                const x = vp ? Math.round(vp.center.x) : 200;
                const y = vp ? Math.round(vp.center.y) : 200;
                createTokenRequest(currentSceneId.value, x, y);
                addToast({ text: "Token creado en el centro", kind: "info" });
              })
            }
            class="flex h-11 items-center gap-2 whitespace-nowrap rounded-[var(--rf-r-pill)] bg-[var(--rf-primary-container)] px-4 text-xs font-bold text-[var(--rf-on-primary-container)] shadow-[var(--rf-elev-island)] transition-transform hover:-translate-x-1 cursor-pointer"
          >
            <LuUserPlus className="h-4 w-4" aria-hidden="true" />
            <span>Crear token aquí</span>
          </button>
        )}

        {!isMobile && (
          <button
            type="button"
            onClick={() => closeAnd(toggleCleanMapMode)}
            class="flex h-11 items-center gap-2 whitespace-nowrap rounded-[var(--rf-r-pill)] bg-[var(--rf-surface-highest)] px-4 text-xs font-bold text-[var(--rf-on-surface)] shadow-[var(--rf-elev-island)] transition-transform hover:-translate-x-1 cursor-pointer"
          >
            {cleanMapMode.value ? (
              <LuEye className="h-4 w-4" aria-hidden="true" />
            ) : (
              <LuEyeOff className="h-4 w-4" aria-hidden="true" />
            )}
            <span>{cleanMapMode.value ? "Mostrar paneles" : "Modo mapa limpio"}</span>
          </button>
        )}

        <button
          type="button"
          onClick={() =>
            closeAnd(() => {
              settingsModalOpen.value = true;
            })
          }
          class="flex h-11 items-center gap-2 whitespace-nowrap rounded-[var(--rf-r-pill)] bg-[var(--rf-surface-highest)] px-4 text-xs font-bold text-[var(--rf-on-surface)] shadow-[var(--rf-elev-island)] transition-transform hover:-translate-x-1 cursor-pointer"
        >
          {isMobile ? (
            <LuSettings className="h-4 w-4" aria-hidden="true" />
          ) : (
            <LuSparkles className="h-4 w-4" aria-hidden="true" />
          )}
          <span>Ajustes y temas</span>
        </button>
      </div>

      <button
        type="button"
        onClick={() => setOpen((v) => !v)}
        title="Acciones rápidas"
        aria-expanded={open}
        class={`grid h-[54px] w-[54px] place-items-center bg-[var(--rf-primary)] text-[var(--rf-on-primary)] shadow-[var(--rf-elev-island)] transition-all duration-200 cursor-pointer hover:scale-105 active:scale-95 ${
          open ? "rotate-45 rounded-[var(--rf-r-pill)]" : "rounded-[var(--rf-r-lg)]"
        }`}
        style={{ transitionTimingFunction: "var(--rf-spring-bounce)" }}
      >
        <LuPlus className="h-6 w-6" aria-hidden="true" />
      </button>
    </div>
  );
}
