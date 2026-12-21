import { LuX } from "react-icons/lu";
import { panelEntries, listPanels } from "../../extensions/clientPanels";
import {
  cleanMapMode,
  effectiveLeftTab,
  isLeftSidebarEffectiveOpen,
  effectiveSidebarWidths,
  setPreferredLeftSidebarWidth,
  resetLeftSidebarWidth,
  toggleLeftSidebar,
} from "../../state/layout";
import { panelDropZone, startPanelDrag } from "../../state/panelDrag";
import { SidebarResizeHandle } from "./SidebarResizeHandle";

export function Sidebar() {
  if (!isLeftSidebarEffectiveOpen.value || cleanMapMode.value) return null;

  const tab = effectiveLeftTab.value;
  if (!tab) return null;

  const entry = listPanels().find((p) => p.panel.id === tab);
  if (!entry) return null;

  const PanelComponent = entry.panel.component;
  const width = effectiveSidebarWidths.value.left;

  return (
    <aside
      data-rf-shell="sidebar"
      style={{ width: `${width}px` }}
      class={`rf-island-strong pointer-events-auto relative flex max-h-full shrink-0 flex-col overflow-hidden rounded-[var(--rf-r-xl)] z-20 ${
        panelDropZone.value === "left" ? "ring-2 ring-inset ring-[var(--rf-primary)]" : ""
      }`}
    >
      <div class="rf-stripe-top" />

      {/* Sidebar Header — drag to left / right / center */}
      <div
        class="flex shrink-0 cursor-grab items-center justify-between px-4 pb-2 pt-3.5 active:cursor-grabbing"
        style={{ touchAction: "none" }}
        onPointerDown={(e) => startPanelDrag(entry.panel.id, e)}
      >
        <h2 class="rf-display-title truncate text-[15px] font-bold text-[var(--rf-on-surface)]">
          {entry.panel.title}
        </h2>
        <button
          type="button"
          onClick={() => toggleLeftSidebar()}
          title="Ocultar panel (Ctrl+B)"
          class="rf-icon-btn grid h-7 w-7 shrink-0 place-items-center cursor-pointer"
        >
          <LuX className="h-4 w-4" aria-hidden="true" />
        </button>
      </div>

      {/* Sidebar Content View */}
      <div class="flex-1 min-h-0 overflow-hidden">
        <PanelComponent api={entry.api} entries={panelEntries(entry.panel)} />
      </div>

      {/* Resizing Handle on Right Edge */}
      <SidebarResizeHandle
        side="left"
        currentWidth={width}
        canResize={effectiveSidebarWidths.value.canResize}
        onResize={setPreferredLeftSidebarWidth}
        onReset={resetLeftSidebarWidth}
      />
    </aside>
  );
}
