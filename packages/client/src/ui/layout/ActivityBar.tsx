import { useMemo } from "preact/hooks";
import { minidenticon } from "minidenticons";
import {
  openContextMenu,
  openSettings,
} from "../../state/ui";
import { currentUser } from "../../state/auth";
import { logout } from "../../net/auth";
import {
  cleanMapMode,
  panelDocks,
  visiblePanels,
  effectiveLeftTab,
  effectiveFloatingPanels,
  isLeftSidebarEffectiveOpen,
  selectLeftTab,
} from "../../state/layout";
import { startPanelDrag } from "../../state/panelDrag";
import { Icon, isIconClass } from "../Icon";

export { Icon, isIconClass };

export function ActivityBar() {
  const user = currentUser.value;
  const isGM = user?.role === "GM";

  const leftPanels = visiblePanels.value.filter(
    (p) =>
      (panelDocks.value[p.panel.id] ?? "left") === "left" &&
      !effectiveFloatingPanels.value.includes(p.panel.id),
  );

  const activeTab = effectiveLeftTab.value;
  const isOpen = isLeftSidebarEffectiveOpen.value && !cleanMapMode.value;

  const handleUserMenu = (e: MouseEvent) => {
    e.preventDefault();
    e.stopPropagation();
    if (!user) return;

    const target = e.currentTarget as HTMLElement | null;
    const rect = target?.getBoundingClientRect();
    const pos = rect
      ? { clientX: rect.right + 10, clientY: Math.max(8, rect.top - 80) }
      : { clientX: e.clientX, clientY: e.clientY };

    openContextMenu(pos, [
      {
        label: user.username,
        hint: `Rol: ${user.role}`,
        disabled: true,
      },
      { divider: true },
      {
        label: "Ajustes de usuario",
        onClick: () => openSettings("account"),
      },
      { divider: true },
      {
        label: "Cerrar sesión",
        danger: true,
        onClick: () => {
          void logout();
        },
      },
    ]);
  };

  const identiconUri = useMemo(() => {
    if (!user?.username) return "";
    return `data:image/svg+xml;utf8,${encodeURIComponent(minidenticon(user.username, 90, 50))}`;
  }, [user?.username]);

  return (
    <aside
      data-rf-shell="rail"
      class="rf-island pointer-events-auto flex w-[60px] max-h-full shrink-0 select-none flex-col items-center justify-between self-start overflow-y-auto rounded-[var(--rf-r-xl)] px-1.5 py-2 z-20"
    >
      {/* Top action tabs */}
      <div class="flex flex-col items-center gap-1">
        {leftPanels.map((item) => {
          const isActive = isOpen && activeTab === item.panel.id;
          const shortLabel = item.panel.title.split(" ")[0]?.slice(0, 7) ?? "";
          return (
            <button
              key={item.panel.id}
              type="button"
              onClick={() => {
                if (cleanMapMode.value) cleanMapMode.value = false;
                selectLeftTab(item.panel.id);
              }}
              onPointerDown={(e) => startPanelDrag(item.panel.id, e, true)}
              title={`${item.panel.title} (Ctrl+B)`}
              class={`group relative flex h-11 w-12 cursor-grab flex-col items-center justify-center gap-0.5 transition-all active:cursor-grabbing ${
                isActive
                  ? "rounded-[var(--rf-r-md)] bg-[var(--rf-secondary-container)] text-[var(--rf-on-secondary-container)]"
                  : "rounded-[var(--rf-r-lg)] text-[var(--rf-on-surface-variant)] hover:bg-[color-mix(in_srgb,var(--rf-on-surface)_8%,transparent)] hover:text-[var(--rf-on-surface)]"
              }`}
            >
              <Icon icon={item.panel.icon ?? "nf-cod-window"} class="h-[18px] w-[18px]" />
              <span class="max-w-[44px] truncate text-[8.5px] font-bold leading-none">
                {shortLabel}
              </span>
            </button>
          );
        })}
      </div>

      {/* Bottom tools */}
      <div class="mt-2 flex flex-col items-center gap-1 border-t border-[var(--rf-outline-variant)] pt-2">
        {isGM && (
          <button
            type="button"
            onClick={() => openSettings("users")}
            title="Gestión de Cuentas GM"
            class="rf-icon-btn grid h-9 w-9 place-items-center cursor-pointer"
          >
            <Icon icon="nf-fa-shield_halved" class="h-4 w-4" />
          </button>
        )}
        <button
          type="button"
          onClick={() => openSettings()}
          title="Ajustes"
          class="rf-icon-btn grid h-9 w-9 place-items-center cursor-pointer"
        >
          <Icon icon="nf-cod-gear" class="h-4 w-4" />
        </button>

        {user && (
          <button
            type="button"
            onClick={handleUserMenu}
            onContextMenu={handleUserMenu}
            title={`${user.username} (${user.role})`}
            class="relative mt-0.5 flex h-8 w-8 items-center justify-center rounded-[var(--rf-r-pill)] bg-[var(--rf-surface-high)] transition-transform hover:scale-105 active:scale-95 cursor-pointer"
          >
            <img
              src={identiconUri}
              alt={user.username}
              class="h-7 w-7 rounded-[var(--rf-r-pill)] object-contain pointer-events-none"
            />
            <span
              class={`absolute -bottom-0.5 -right-0.5 h-2.5 w-2.5 rounded-full border-2 border-[var(--rf-surface-low)] ${
                isGM ? "bg-[var(--rf-warning)]" : "bg-[var(--rf-success)]"
              }`}
            />
          </button>
        )}
      </div>
    </aside>
  );
}
