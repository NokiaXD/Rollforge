import {
  LuGrid2X2,
  LuMap,
  LuMessageSquare,
  LuMousePointer,
  LuSwords,
  LuUsers,
  LuX,
} from "react-icons/lu";
import { panelEntries } from "../../extensions/clientPanels";
import { activeCanvasTool } from "../../state/scene";
import {
  closeMobileSheet,
  mobileSheetTab,
  openMobileSheet,
  visiblePanels,
} from "../../state/layout";
import { openSettings } from "../../state/ui";
import { currentUser } from "../../state/auth";
import { Icon } from "../Icon";
import { ThemePicker } from "../ThemePicker";
import { QuickActionsFab } from "./QuickActionsFab";

export function MobileShell() {
  const activeSheet = mobileSheetTab.value;
  const panels = visiblePanels.value;
  const isGM = currentUser.value?.role === "GM";

  const activeEntry =
    activeSheet && activeSheet !== "more" && activeSheet !== "themes"
      ? panels.find((p) => p.panel.id === activeSheet) ?? null
      : null;

  const sheetTitle =
    activeSheet === "more"
      ? "Paneles y herramientas"
      : activeSheet === "themes"
        ? "Apariencia y tema"
        : activeEntry?.panel.title ?? "";

  const ActivePanel = activeEntry?.panel.component ?? null;

  const navItems: Array<{ id: string; label: string; icon: typeof LuMap; action: () => void; active: boolean }> = [
    {
      id: "select",
      label: "Mover",
      icon: LuMousePointer,
      active: !activeSheet && activeCanvasTool.value === "select",
      action: () => {
        activeCanvasTool.value = "select";
        closeMobileSheet();
      },
    },
    ...(isGM
      ? [
          {
            id: "scenes",
            label: "Mapa",
            icon: LuMap,
            active: activeSheet === "scenes",
            action: () => openMobileSheet("scenes"),
          },
        ]
      : []),
    {
      id: "actors",
      label: "PJs",
      icon: LuUsers,
      active: activeSheet === "actors",
      action: () => openMobileSheet("actors"),
    },
    {
      id: "combat",
      label: "Turnos",
      icon: LuSwords,
      active: activeSheet === "combat",
      action: () => openMobileSheet("combat"),
    },
    {
      id: "chat",
      label: "Chat",
      icon: LuMessageSquare,
      active: activeSheet === "chat",
      action: () => openMobileSheet("chat"),
    },
    {
      id: "more",
      label: "Más",
      icon: LuGrid2X2,
      active: activeSheet === "more" || (activeSheet !== null && !["scenes", "actors", "combat", "chat"].includes(activeSheet)),
      action: () => openMobileSheet("more"),
    },
  ];

  return (
    <>
      {/* Slide-up M3 Bottom Sheet in thumb zone */}
      <section
        data-rf-shell="mobile-sheet"
        aria-hidden={!activeSheet}
        class={`rf-island-strong pointer-events-auto fixed bottom-[86px] left-2 right-2 z-30 flex h-[56dvh] max-h-[540px] flex-col overflow-hidden rounded-[var(--rf-r-xl)] transition-all duration-300 ${
          activeSheet
            ? "translate-y-0 opacity-100"
            : "pointer-events-none translate-y-[115%] opacity-0"
        }`}
        style={{ transitionTimingFunction: "var(--rf-spring)" }}
      >
        <div class="rf-stripe-top" />
        <button
          type="button"
          onClick={closeMobileSheet}
          aria-label="Cerrar panel"
          class="mx-auto mt-2.5 mb-0.5 h-1 w-10 shrink-0 rounded-full bg-[var(--rf-outline)]/55"
        />
        <div class="flex shrink-0 items-center justify-between px-4 pb-2 pt-1">
          <h2 class="rf-display-title truncate text-[15px] font-bold text-[var(--rf-on-surface)]">
            {sheetTitle}
          </h2>
          <button
            type="button"
            onClick={closeMobileSheet}
            title="Cerrar"
            class="rf-icon-btn grid h-8 w-8 place-items-center cursor-pointer"
          >
            <LuX className="h-4 w-4" aria-hidden="true" />
          </button>
        </div>

        <div class="flex-1 min-h-0 overflow-y-auto">
          {activeSheet === "themes" ? (
            <div class="p-3">
              <ThemePicker onSelect={closeMobileSheet} />
            </div>
          ) : activeSheet === "more" ? (
            <div class="space-y-4 p-3">
              <div class="grid grid-cols-2 gap-2">
                {panels.map((entry) => (
                  <button
                    key={entry.panel.id}
                    type="button"
                    onClick={() => openMobileSheet(entry.panel.id)}
                    class="rf-tonal-card flex min-h-[48px] items-center gap-2.5 px-3 py-2 text-left text-xs font-bold cursor-pointer"
                  >
                    <Icon icon={entry.panel.icon ?? "nf-cod-window"} class="h-4 w-4 shrink-0 text-[var(--rf-primary)]" />
                    <span class="truncate">{entry.panel.title}</span>
                  </button>
                ))}
              </div>
              <div class="flex flex-wrap gap-2 border-t border-[var(--rf-outline-variant)] pt-3">
                <button
                  type="button"
                  onClick={() => openMobileSheet("themes")}
                  class="min-h-[40px] flex-1 rounded-[var(--rf-r-pill)] bg-[var(--rf-secondary-container)] px-3 text-xs font-bold text-[var(--rf-on-secondary-container)] cursor-pointer"
                >
                  Temas
                </button>
                <button
                  type="button"
                  onClick={() => {
                    closeMobileSheet();
                    openSettings();
                  }}
                  class="min-h-[40px] flex-1 rounded-[var(--rf-r-pill)] bg-[var(--rf-surface-high)] px-3 text-xs font-bold text-[var(--rf-on-surface)] cursor-pointer"
                >
                  Ajustes
                </button>
                {isGM && (
                  <>
                    <button
                      type="button"
                      onClick={() => {
                        closeMobileSheet();
                        openSettings("worlds");
                      }}
                      class="min-h-[40px] flex-1 rounded-[var(--rf-r-pill)] bg-[var(--rf-surface-high)] px-3 text-xs font-bold text-[var(--rf-on-surface)] cursor-pointer"
                    >
                      Mundos
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        closeMobileSheet();
                        openSettings("users");
                      }}
                      class="min-h-[40px] flex-1 rounded-[var(--rf-r-pill)] bg-[var(--rf-surface-high)] px-3 text-xs font-bold text-[var(--rf-on-surface)] cursor-pointer"
                    >
                      Cuentas
                    </button>
                  </>
                )}
              </div>
            </div>
          ) : ActivePanel && activeEntry ? (
            <div class="h-full min-h-0 flex flex-col">
              <ActivePanel api={activeEntry.api} entries={panelEntries(activeEntry.panel)} />
            </div>
          ) : null}
        </div>
      </section>

      {/* Bottom Floating Navigation Pill + Expressive FAB */}
      <nav
        data-rf-shell="mobile-dock"
        aria-label="Navegación móvil"
        class="pointer-events-none fixed bottom-3 left-2.5 right-2.5 z-30 flex items-center gap-2 rf-safe-bottom"
      >
        <div class="rf-island-strong pointer-events-auto flex h-[56px] flex-1 items-center justify-around rounded-[var(--rf-r-pill)] px-1.5">
          {navItems.map((item) => {
            const NavIcon = item.icon;
            return (
              <button
                key={item.id}
                type="button"
                onClick={item.action}
                title={item.label}
                class={`flex h-11 flex-1 flex-col items-center justify-center gap-0.5 rounded-[var(--rf-r-pill)] transition-all cursor-pointer ${
                  item.active
                    ? "bg-[var(--rf-secondary-container)] text-[var(--rf-on-secondary-container)]"
                    : "text-[var(--rf-on-surface-variant)]"
                }`}
              >
                <NavIcon className="h-[18px] w-[18px]" aria-hidden="true" />
                <span class="text-[9px] font-bold leading-none">{item.label}</span>
              </button>
            );
          })}
        </div>

        <QuickActionsFab />
      </nav>
    </>
  );
}
