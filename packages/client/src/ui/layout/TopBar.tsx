import { useEffect, useRef, useState } from "preact/hooks";
import { FaArrowRight } from "react-icons/fa6";
import {
  LuBox,
  LuEye,
  LuEyeOff,
  LuGlobe,
  LuMessageSquare,
  LuPalette,
  LuSearch,
} from "react-icons/lu";
import { activeSceneId, gmCameraSceneId } from "../../state/scene";
import { scenes } from "../../state/scenes";
import { currentUser, authStatus } from "../../state/auth";
import { globalSearchOpen } from "../../state/campaign";
import { activeCombat, nextTurn } from "../../state/combat";
import { openContextMenu, openSettings } from "../../state/ui";
import { logout } from "../../net/auth";
import { setActiveSceneAsGM, setGmCamera } from "../../net/socket";
import {
  cleanMapMode,
  isMobileViewport,
  isRightSidebarEffectiveOpen,
  openMobileSheet,
  toggleCleanMapMode,
  toggleRightSidebar,
} from "../../state/layout";
import { activeThemeEntry } from "../../extensions/clientThemes";
import { ThemePicker } from "../ThemePicker";

export function TopBar() {
  const user = currentUser.value;
  const isGM = user?.role === "GM";
  const isAuthed = authStatus.value === "authenticated";
  const isMobile = isMobileViewport.value;
  const [themeOpen, setThemeOpen] = useState(false);
  const themeWrapRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!themeOpen) return;
    const onDown = (e: MouseEvent) => {
      if (themeWrapRef.current && !themeWrapRef.current.contains(e.target as Node)) {
        setThemeOpen(false);
      }
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") setThemeOpen(false);
    };
    window.addEventListener("mousedown", onDown, true);
    window.addEventListener("keydown", onKey);
    return () => {
      window.removeEventListener("mousedown", onDown, true);
      window.removeEventListener("keydown", onKey);
    };
  }, [themeOpen]);

  const onCameraSelect = (e: Event) => {
    const value = (e.target as HTMLSelectElement).value;
    if (value) setGmCamera(value);
  };

  const onBringPlayers = () => {
    setActiveSceneAsGM(gmCameraSceneId.value);
  };

  const handleUserMenu = (e: MouseEvent) => {
    e.preventDefault();
    e.stopPropagation();
    if (!user) return;
    const rect = (e.currentTarget as HTMLElement | null)?.getBoundingClientRect();
    const pos = rect
      ? { clientX: rect.right - 180, clientY: rect.bottom + 8 }
      : { clientX: e.clientX, clientY: e.clientY };

    openContextMenu(pos, [
      { label: user.username, hint: `Rol: ${user.role}`, disabled: true },
      { divider: true },
      { label: "Ajustes de usuario", onClick: () => openSettings("account") },
      ...(isGM
        ? [{ label: "Administración del mundo", onClick: () => openSettings("worlds") }]
        : []),
      { divider: true },
      { label: "Cerrar sesión", danger: true, onClick: () => void logout() },
    ]);
  };

  const sceneOptions = [...scenes.value.values()].sort((a, b) => {
    const an = (a.name || a.id).toLowerCase();
    const bn = (b.name || b.id).toLowerCase();
    return an.localeCompare(bn);
  });

  const cameraScene = scenes.value.get(gmCameraSceneId.value);
  const activeScene = scenes.value.get(activeSceneId.value);
  const diverge = isGM && gmCameraSceneId.value !== activeSceneId.value;
  const combat = activeCombat.value;
  const currentCombatant = combat?.system.combatants[combat.system.turn] ?? null;
  const themeLabel = activeThemeEntry.value.theme.label;
  const rightOpen = isRightSidebarEffectiveOpen.value && !cleanMapMode.value;
  const userInitials = user?.username ? user.username.slice(0, 2).toUpperCase() : "RF";

  return (
    <header
      data-rf-shell="topbar"
      class="pointer-events-none fixed left-2.5 right-2.5 top-2.5 z-30 flex items-center justify-between gap-2 sm:left-3.5 sm:right-3.5 sm:top-3.5"
    >
      {/* Left island: Brand gem + active scene + live dot */}
      <div
        class={`rf-island pointer-events-auto flex items-center gap-2.5 rounded-[var(--rf-r-pill)] ${
          isMobile ? "h-10 pl-1.5 pr-3" : "h-[46px] pl-1.5 pr-3.5"
        }`}
      >
        <div
          class={`grid shrink-0 place-items-center rounded-[var(--rf-r-pill)] bg-[var(--rf-primary-container)] text-[var(--rf-on-primary-container)] ${
            isMobile ? "h-7 w-7" : "h-8 w-8"
          }`}
        >
          <LuBox className="h-4 w-4" aria-hidden="true" />
        </div>
        <div class="flex min-w-0 flex-col leading-tight">
          <span class="rf-display-title truncate text-[12.5px] font-bold text-[var(--rf-on-surface)] max-w-[140px] sm:max-w-[220px]">
            {activeScene?.name ?? activeSceneId.value}
          </span>
          <span class="flex items-center gap-1.5 text-[10px] font-semibold text-[var(--rf-on-surface-variant)]">
            <span
              class={`h-1.5 w-1.5 rounded-full ${
                isAuthed ? "bg-[var(--rf-success)]" : "bg-[var(--rf-warning)] animate-pulse"
              }`}
            />
            <span class="truncate max-w-[130px] sm:max-w-[200px]">
              {isMobile ? (isAuthed ? themeLabel : "Conectando…") : `Rollforge · ${themeLabel}`}
            </span>
          </span>
        </div>
      </div>

      {/* Center island (desktop only): Combat Turn OR GM Camera controls */}
      {!isMobile && (combat || isGM) && (
        <div class="rf-island pointer-events-auto hidden md:flex h-[42px] items-center gap-2.5 rounded-[var(--rf-r-pill)] pl-3 pr-1.5 text-xs">
          {combat ? (
            <>
              <span class="rounded-[var(--rf-r-pill)] bg-[var(--rf-secondary-container)] px-2.5 py-1 text-[10.5px] font-bold text-[var(--rf-on-secondary-container)]">
                Asalto {combat.system.round}
              </span>
              {currentCombatant && (
                <span class="truncate max-w-[150px] text-[12px] text-[var(--rf-on-surface-variant)]">
                  Turno:{" "}
                  <strong class="font-bold text-[var(--rf-on-surface)]">
                    {currentCombatant.name}
                  </strong>
                </span>
              )}
              {isGM && (
                <button
                  type="button"
                  onClick={() => nextTurn(combat.id)}
                  class="h-[30px] rounded-[var(--rf-r-pill)] bg-[var(--rf-primary)] px-3 text-[11px] font-bold text-[var(--rf-on-primary)] transition-transform active:scale-95 hover:brightness-105 cursor-pointer"
                >
                  Siguiente
                </button>
              )}
            </>
          ) : isGM ? (
            <>
              <label class="flex items-center gap-1.5 text-[11px] font-semibold text-[var(--rf-on-surface-variant)]">
                <span>Cámara</span>
                <select
                  value={gmCameraSceneId.value}
                  onChange={onCameraSelect}
                  class="custom-select rounded-[var(--rf-r-pill)] border border-[var(--rf-outline-variant)] py-1 pl-2.5 text-[11px] font-semibold outline-none focus:border-[var(--rf-primary)]"
                >
                  {sceneOptions.map((s) => (
                    <option key={s.id} value={s.id}>
                      {s.name || s.id}
                    </option>
                  ))}
                </select>
              </label>
              {diverge && (
                <button
                  type="button"
                  onClick={onBringPlayers}
                  title={`Mover jugadores a "${cameraScene?.name ?? gmCameraSceneId.value}"`}
                  class="inline-flex h-[30px] items-center gap-1 rounded-[var(--rf-r-pill)] bg-[var(--rf-primary)] px-3 text-[11px] font-bold text-[var(--rf-on-primary)] transition-transform active:scale-95 cursor-pointer"
                >
                  <span>Traer jugadores</span>
                  <FaArrowRight className="h-2.5 w-2.5" aria-hidden="true" />
                </button>
              )}
            </>
          ) : null}
        </div>
      )}

      {/* Right island: Quick actions */}
      <div
        class={`rf-island pointer-events-auto flex items-center gap-1 rounded-[var(--rf-r-pill)] px-1.5 ${
          isMobile ? "h-10" : "h-[46px]"
        }`}
      >
        <button
          type="button"
          onClick={() => {
            globalSearchOpen.value = true;
          }}
          title="Buscar (Ctrl+K)"
          class="rf-icon-btn grid h-8 w-8 place-items-center cursor-pointer"
        >
          <LuSearch className="h-4 w-4" aria-hidden="true" />
        </button>

        {!isMobile && (
          <>
            <button
              type="button"
              onClick={toggleCleanMapMode}
              title={cleanMapMode.value ? "Mostrar paneles" : "Modo mapa limpio"}
              class={`rf-icon-btn grid h-8 w-8 place-items-center cursor-pointer ${
                cleanMapMode.value ? "rf-icon-btn-active" : ""
              }`}
            >
              {cleanMapMode.value ? (
                <LuEye className="h-4 w-4" aria-hidden="true" />
              ) : (
                <LuEyeOff className="h-4 w-4" aria-hidden="true" />
              )}
            </button>

            <button
              type="button"
              onClick={() => {
                if (cleanMapMode.value) cleanMapMode.value = false;
                toggleRightSidebar();
              }}
              title="Chat y barra derecha (Ctrl+Alt+B)"
              class={`rf-icon-btn grid h-8 w-8 place-items-center cursor-pointer ${
                rightOpen ? "rf-icon-btn-active" : ""
              }`}
            >
              <LuMessageSquare className="h-4 w-4" aria-hidden="true" />
            </button>
          </>
        )}

        {isGM && !isMobile && (
          <button
            type="button"
            onClick={() => openSettings("worlds")}
            title="Mundos y Sistemas"
            class="rf-icon-btn grid h-8 w-8 place-items-center cursor-pointer"
          >
            <LuGlobe className="h-4 w-4" aria-hidden="true" />
          </button>
        )}

        {/* Quick theme popover */}
        <div class="relative" ref={themeWrapRef}>
          <button
            type="button"
            onClick={() => {
              if (isMobile) {
                openMobileSheet("themes");
                return;
              }
              setThemeOpen((v) => !v);
            }}
            title="Cambiar tema visual"
            class={`rf-icon-btn grid h-8 w-8 place-items-center cursor-pointer ${
              themeOpen ? "rf-icon-btn-active" : ""
            }`}
          >
            <LuPalette className="h-4 w-4" aria-hidden="true" />
          </button>

          {themeOpen && !isMobile && (
            <div class="rf-island-strong absolute right-0 top-[46px] z-50 w-72 overflow-hidden rounded-[var(--rf-r-lg)] p-2.5">
              <div class="rf-stripe-top -mx-2.5 -mt-2.5 mb-2.5" />
              <div class="mb-2 flex items-center justify-between px-1">
                <span class="rf-display-title text-[11px] font-bold text-[var(--rf-on-surface-variant)]">
                  Apariencia y tema
                </span>
              </div>
              <ThemePicker compact onSelect={() => setThemeOpen(false)} />
            </div>
          )}
        </div>

        {/* User pill */}
        {user && (
          <button
            type="button"
            onClick={handleUserMenu}
            onContextMenu={handleUserMenu}
            title={`${user.username} (${user.role})`}
            class="ml-0.5 grid h-8 w-8 place-items-center rounded-[var(--rf-r-pill)] bg-[var(--rf-tertiary-container)] text-[10.5px] font-extrabold text-[var(--rf-on-tertiary-container)] transition-transform hover:scale-105 active:scale-95 cursor-pointer"
          >
            {isGM ? "GM" : userInitials}
          </button>
        )}
      </div>
    </header>
  );
}
