import { LuX } from "react-icons/lu";
import { panelEntries } from "../../extensions/clientPanels";
import {
  cleanMapMode,
  effectiveRightTab,
  isRightSidebarEffectiveOpen,
  effectiveSidebarWidths,
  setPreferredRightSidebarWidth,
  resetRightSidebarWidth,
  toggleRightSidebar,
  selectRightTab,
  visiblePanels,
  panelDocks,
  effectiveFloatingPanels,
} from "../../state/layout";
import { panelDropZone, startPanelDrag } from "../../state/panelDrag";
import { SidebarResizeHandle } from "./SidebarResizeHandle";
import { Icon } from "../Icon";

export function RightSidebar() {
  if (!isRightSidebarEffectiveOpen.value || cleanMapMode.value) return null;

  const rightPanels = visiblePanels.value.filter(
    (p) =>
      (panelDocks.value[p.panel.id] ?? "left") === "right" &&
      !effectiveFloatingPanels.value.includes(p.panel.id),
  );

  const tab = effectiveRightTab.value;
  const entry = rightPanels.find((p) => p.panel.id === tab) ?? rightPanels[0];
  if (!entry) return null;

  const PanelComponent = entry.panel.component;
  const width = effectiveSidebarWidths.value.right;

  return (
    <aside
      data-rf-shell="right-sidebar"
      style={{ width: `${width}px` }}
      class={`rf-island-strong pointer-events-auto relative flex max-h-full shrink-0 flex-col overflow-hidden rounded-[var(--rf-r-xl)] z-20 ${
        panelDropZone.value === "right" ? "ring-2 ring-inset ring-[var(--rf-primary)]" : ""
      }`}
    >
      <div class="rf-stripe-top" />

      {/* Resizing Handle on Left Edge */}
      <SidebarResizeHandle
        side="right"
        currentWidth={width}
        canResize={effectiveSidebarWidths.value.canResize}
        onResize={setPreferredRightSidebarWidth}
        onReset={resetRightSidebarWidth}
      />

      {/* Right Sidebar Header / Tab Bar */}
      <div
        class="flex shrink-0 items-center justify-between gap-2 px-4 pb-2 pt-3.5"
        style={{ touchAction: "none" }}
      >
        {rightPanels.length > 1 ? (
          <div class="flex min-w-0 flex-1 cursor-grab items-center gap-1 overflow-x-auto active:cursor-grabbing">
            {rightPanels.map((p) => {
              const isActive = p.panel.id === tab;
              return (
                <button
                  key={p.panel.id}
                  type="button"
                  onClick={() => selectRightTab(p.panel.id)}
                  onPointerDown={(e) => startPanelDrag(p.panel.id, e, true)}
                  title={p.panel.title}
                  class={`flex shrink-0 items-center gap-1.5 rounded-[var(--rf-r-pill)] px-2.5 py-1 text-[11px] font-bold transition-colors cursor-pointer ${
                    isActive
                      ? "bg-[var(--rf-secondary-container)] text-[var(--rf-on-secondary-container)]"
                      : "text-[var(--rf-on-surface-variant)] hover:bg-[color-mix(in_srgb,var(--rf-on-surface)_8%,transparent)] hover:text-[var(--rf-on-surface)]"
                  }`}
                >
                  <Icon icon={p.panel.icon ?? "nf-cod-window"} class="h-3.5 w-3.5 shrink-0" />
                  <span class="truncate">{p.panel.title}</span>
                </button>
              );
            })}
          </div>
        ) : (
          <div
            class="flex min-w-0 cursor-grab items-center gap-2 truncate active:cursor-grabbing"
            onPointerDown={(e) => startPanelDrag(entry.panel.id, e)}
          >
            <h2 class="rf-display-title truncate text-[15px] font-bold text-[var(--rf-on-surface)]">
              {entry.panel.title}
            </h2>
          </div>
        )}

        <button
          type="button"
          onClick={() => toggleRightSidebar()}
          title="Ocultar panel derecho"
          class="rf-icon-btn grid h-7 w-7 shrink-0 place-items-center cursor-pointer"
        >
          <LuX className="h-4 w-4" aria-hidden="true" />
        </button>
      </div>

      {/* Right Sidebar Content View */}
      <div class="flex-1 min-h-0 overflow-hidden">
        <PanelComponent api={entry.api} entries={panelEntries(entry.panel)} />
      </div>
    </aside>
  );
}
