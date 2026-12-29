import { useState } from "preact/hooks";
import { isGmRole } from "@rollforge/protocol";
import {
  LuCircleDot,
  LuCloud,
  LuDices,
  LuEraser,
  LuGrid2X2,
  LuLocateFixed,
  LuMap,
  LuMessageSquare,
  LuMousePointer,
  LuPencil,
  LuSlidersHorizontal,
  LuSwords,
  LuUsers,
  LuX,
} from "react-icons/lu";
import { extensionCanvasTools } from "../../extensions/clientCanvasTools";
import { panelEntries } from "../../extensions/clientPanels";
import { currentUser } from "../../state/auth";
import { effectiveIsGM } from "../../state/canvasToolbar";
import {
  closeMobileSheet,
  mobileSheetTab,
  openMobileSheet,
  visiblePanels,
} from "../../state/layout";
import { activeCanvasTool } from "../../state/scene";
import { openSettings } from "../../state/ui";
import { CanvasSubbar } from "../CanvasSubbar";
import { ExtensionToolButton } from "../CanvasToolbar";
import { Icon } from "../Icon";
import { QuickDicePopover } from "../QuickDicePopover";
import { ThemePicker } from "../ThemePicker";
import { ViewControlsPopover } from "../ViewControlsPopover";

export function MobileShell() {
  const activeSheet = mobileSheetTab.value;
  const panels = visiblePanels.value;
  const rawIsGM = isGmRole(currentUser.value?.role);
  const isGM = effectiveIsGM.value;
  const tool = activeCanvasTool.value;
  const [mobileMenu, setMobileMenu] = useState<"dice" | "view" | null>(null);

  const activeEntry =
    activeSheet && activeSheet !== "more" && activeSheet !== "themes"
      ? (panels.find((p) => p.panel.id === activeSheet) ?? null)
      : null;

  const sheetTitle =
    activeSheet === "more"
      ? "Paneles y herramientas"
      : activeSheet === "themes"
        ? "Apariencia y tema"
        : (activeEntry?.panel.title ?? "");

  const ActivePanel = activeEntry?.panel.component ?? null;

  const mobileExtTools = extensionCanvasTools.value.filter(
    (entry) =>
      (entry.registration.showOnMobile ?? !entry.registration.gmOnly) &&
      (!entry.registration.gmOnly || isGM),
  );

  const navItems: Array<{
    id: string;
    label: string;
    icon: typeof LuMap;
    action: () => void;
    active: boolean;
  }> = [
    {
      id: "map-view",
      label: "Mapa",
      icon: LuMousePointer,
      active: !activeSheet,
      action: () => {
        closeMobileSheet();
      },
    },
    ...(rawIsGM
      ? [
          {
            id: "scenes",
            label: "Escenas",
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
      active:
        activeSheet === "more" ||
        (activeSheet !== null && !["scenes", "actors", "combat", "chat"].includes(activeSheet)),
      action: () => openMobileSheet("more"),
    },
  ];

  return (
    <>
      {/* Slide-up M3 Bottom Sheet in thumb zone */}
      <section
        data-rf-shell="mobile-sheet"
        aria-hidden={!activeSheet}
        class={`rf-island-strong pointer-events-auto fixed bottom-[82px] left-2 right-2 z-30 flex h-[56dvh] max-h-[540px] flex-col overflow-hidden rounded-[var(--rf-r-xl)] transition-all duration-300 ${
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
                    <Icon
                      icon={entry.panel.icon ?? "nf-cod-window"}
                      class="h-4 w-4 shrink-0 text-[var(--rf-primary)]"
                    />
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
                {rawIsGM && (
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

      {/* Compact Map Tools Strip (shown above mobile dock when viewing the map) */}
      {!activeSheet && (
        <div
          data-rf-shell="mobile-map-strip"
          class="pointer-events-none fixed bottom-[76px] left-2 right-2 z-30 flex flex-col items-center gap-1.5"
        >
          {mobileMenu === "dice" && <QuickDicePopover onClose={() => setMobileMenu(null)} />}
          {mobileMenu === "view" && (
            <ViewControlsPopover includeMobileActions onClose={() => setMobileMenu(null)} />
          )}
          {!mobileMenu && <CanvasSubbar />}

          <div class="rf-island-strong pointer-events-auto flex max-w-full items-center gap-1 overflow-x-auto rounded-[var(--rf-r-pill)] p-1">
            {(
              [
                { id: "select", label: "Mover", icon: LuMousePointer },
                { id: "ping", label: "Ping", icon: LuLocateFixed },
                { id: "template", label: "Área", icon: LuCircleDot },
                { id: "draw", label: "Dibujar", icon: LuPencil },
                { id: "eraser", label: "Borrar", icon: LuEraser },
                ...(isGM ? [{ id: "fog", label: "Niebla", icon: LuCloud }] : []),
              ] as const
            ).map((item) => {
              const MIcon = item.icon;
              const active = tool === item.id;
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => {
                    setMobileMenu(null);
                    activeCanvasTool.value = item.id;
                  }}
                  class={`flex h-9 shrink-0 items-center gap-1 rounded-[var(--rf-r-pill)] px-2.5 text-[10.5px] font-bold transition-all cursor-pointer ${
                    active
                      ? "bg-[var(--rf-secondary-container)] text-[var(--rf-on-secondary-container)]"
                      : "text-[var(--rf-on-surface-variant)]"
                  }`}
                >
                  <MIcon className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                  <span>{item.label}</span>
                </button>
              );
            })}

            {mobileExtTools.map((entry) => (
              <ExtensionToolButton key={entry.toolId} entry={entry} compact />
            ))}

            <div class="mx-0.5 h-4 w-px shrink-0 bg-[var(--rf-outline-variant)]" />

            <button
              type="button"
              title="Dados rápidos"
              onClick={() => setMobileMenu((m) => (m === "dice" ? null : "dice"))}
              class={`flex h-9 w-9 shrink-0 items-center justify-center rounded-[var(--rf-r-pill)] cursor-pointer ${
                mobileMenu === "dice"
                  ? "bg-[var(--rf-primary)] text-[var(--rf-on-primary)]"
                  : "bg-[var(--rf-primary-container)] text-[var(--rf-on-primary-container)]"
              }`}
            >
              <LuDices className="h-4 w-4" aria-hidden="true" />
            </button>

            <button
              type="button"
              title="Vista y cámara"
              onClick={() => setMobileMenu((m) => (m === "view" ? null : "view"))}
              class={`flex h-9 shrink-0 items-center gap-1 rounded-[var(--rf-r-pill)] px-2.5 text-[10.5px] font-bold cursor-pointer ${
                mobileMenu === "view"
                  ? "bg-[var(--rf-secondary-container)] text-[var(--rf-on-secondary-container)]"
                  : "text-[var(--rf-on-surface-variant)]"
              }`}
            >
              <LuSlidersHorizontal className="h-3.5 w-3.5" aria-hidden="true" />
              <span>Vista</span>
            </button>
          </div>
        </div>
      )}

      {/* Bottom Floating Navigation Pill */}
      <nav
        data-rf-shell="mobile-dock"
        aria-label="Navegación móvil"
        class="pointer-events-none fixed bottom-2.5 left-2.5 right-2.5 z-30 flex items-center rf-safe-bottom"
      >
        <div class="rf-island-strong pointer-events-auto flex h-[54px] flex-1 items-center justify-around rounded-[var(--rf-r-pill)] px-1.5">
          {navItems.map((item) => {
            const NavIcon = item.icon;
            return (
              <button
                key={item.id}
                type="button"
                onClick={item.action}
                title={item.label}
                class={`flex h-10 flex-1 flex-col items-center justify-center gap-0.5 rounded-[var(--rf-r-pill)] transition-all cursor-pointer ${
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
      </nav>
    </>
  );
}
