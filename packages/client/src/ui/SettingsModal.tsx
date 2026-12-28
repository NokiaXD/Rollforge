import { useCallback, useEffect, useMemo, useState } from "preact/hooks";
import { minidenticon } from "minidenticons";
import { FaArrowLeft, FaChevronRight, FaRightFromBracket } from "react-icons/fa6";
import { LuSearch, LuX } from "react-icons/lu";
import type { ClientSettingsCategory } from "@rollforge/extension-api";
import {
  activeSettingsTab,
  closeSettings,
  settingsMobileContentOpen,
} from "../state/ui";
import { currentUser } from "../state/auth";
import { logout } from "../net/auth";
import { isMobileViewport } from "../state/layout";
import {
  listExtensionSettingsTabs,
  type ClientSettingsTabEntry,
} from "../extensions/clientSettings";
import { Icon } from "./Icon";
import { DeclarativeSettingsFields } from "./settings/DeclarativeSettingsFields";
import { AccountSettingsTab } from "./settings/AccountSettingsTab";
import { AppearanceSettingsTab } from "./settings/AppearanceSettingsTab";
import { AudioSettingsTab } from "./settings/AudioSettingsTab";
import { ShortcutsSettingsTab } from "./settings/ShortcutsSettingsTab";
import { WorldsSettingsTab } from "./settings/WorldsSettingsTab";
import { UsersPermissionsTab } from "./settings/UsersPermissionsTab";
import { ExtensionsSettingsTab } from "./settings/ExtensionsSettingsTab";

interface ResolvedSettingsTab {
  id: string;
  title: string;
  description: string;
  icon: string;
  category: ClientSettingsCategory;
  extensionEntry?: ClientSettingsTabEntry;
}

const CATEGORY_LABELS: Record<ClientSettingsCategory, string> = {
  user: "Ajustes de usuario",
  modules: "Módulos y sistema",
  world: "Administración del mundo",
};

const CATEGORY_ORDER: readonly ClientSettingsCategory[] = ["user", "modules", "world"];

export function SettingsModal() {
  const user = currentUser.value;
  const isGM = user?.role === "GM";
  const isMobile = isMobileViewport.value;
  const mobileContentOpen = settingsMobileContentOpen.value;
  const [query, setQuery] = useState("");

  const extTabs = listExtensionSettingsTabs();

  const allVisibleTabs = useMemo<ResolvedSettingsTab[]>(() => {
    const coreUser: ResolvedSettingsTab[] = [
      {
        id: "account",
        title: "Mi Cuenta",
        description: "Perfil, rol actual, cambio de contraseña y sesión.",
        icon: "nf-fa-user",
        category: "user",
      },
      {
        id: "appearance",
        title: "Apariencia y Paneles",
        description: "Temas visuales, modo mapa limpio y disposición de barras laterales.",
        icon: "nf-fa-palette",
        category: "user",
      },
      {
        id: "audio",
        title: "Audio y Sonido",
        description: "Volumen maestro local, silencio rápido y estado de música ambiental.",
        icon: "nf-fa-volume_high",
        category: "user",
      },
      {
        id: "shortcuts",
        title: "Atajos y Comandos",
        description: "Atajos de teclado del tablero táctico y comandos rápidos del chat.",
        icon: "nf-fa-keyboard",
        category: "user",
      },
    ];

    const coreWorld: ResolvedSettingsTab[] = isGM
      ? [
          {
            id: "worlds",
            title: "Mundos y Respaldos",
            description: "Gestor de campañas, sistemas activos y copias de seguridad (.tar.gz).",
            icon: "nf-fa-globe",
            category: "world",
          },
          {
            id: "users",
            title: "Usuarios y Permisos",
            description: "Cuentas registradas, asignación de roles, matriz de permisos y contraseñas.",
            icon: "nf-fa-shield_halved",
            category: "world",
          },
          {
            id: "extensions",
            title: "Extensiones",
            description: "Estado, recarga y activación de sistemas y módulos del servidor.",
            icon: "nf-fa-puzzle_piece",
            category: "world",
          },
        ]
      : [];

    const mappedExt: ResolvedSettingsTab[] = extTabs
      .filter((entry) => !(entry.tab.requiresGm && !isGM))
      .map((entry) => ({
        id: entry.tab.id,
        title: entry.tab.title,
        description: entry.tab.description ?? `Ajustes aportados por ${entry.extensionId}`,
        icon: entry.tab.icon ?? "nf-fa-sliders",
        category: entry.tab.category ?? "modules",
        extensionEntry: entry,
      }));

    return [
      ...coreUser,
      ...mappedExt.filter((t) => t.category === "user"),
      ...mappedExt.filter((t) => t.category === "modules"),
      ...coreWorld,
      ...mappedExt.filter((t) => t.category === "world"),
    ];
  }, [extTabs, isGM]);

  const activeTabObj = useMemo<ResolvedSettingsTab>(() => {
    const requested = activeSettingsTab.value;
    return (
      allVisibleTabs.find((t) => t.id === requested) ??
      allVisibleTabs[0]!
    );
  }, [allVisibleTabs, activeSettingsTab.value]);

  const filteredGroups = useMemo(() => {
    const q = query.trim().toLowerCase();
    const matching = q
      ? allVisibleTabs.filter(
          (t) =>
            t.title.toLowerCase().includes(q) ||
            t.description.toLowerCase().includes(q) ||
            (t.extensionEntry?.extensionId.toLowerCase().includes(q) ?? false),
        )
      : allVisibleTabs;

    return CATEGORY_ORDER.map((category) => ({
      category,
      label: CATEGORY_LABELS[category],
      items: matching.filter((t) => t.category === category),
    })).filter((g) => g.items.length > 0);
  }, [allVisibleTabs, query]);

  const identiconUri = useMemo(() => {
    if (!user?.username) return "";
    return `data:image/svg+xml;utf8,${encodeURIComponent(minidenticon(user.username, 90, 50))}`;
  }, [user?.username]);

  const handleKeyDown = useCallback(
    (e: KeyboardEvent) => {
      if (e.key !== "Escape") return;
      e.stopPropagation();
      if (isMobile && settingsMobileContentOpen.value) {
        settingsMobileContentOpen.value = false;
      } else {
        closeSettings();
      }
    },
    [isMobile],
  );

  useEffect(() => {
    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [handleKeyDown]);

  const selectTab = (tabId: string) => {
    activeSettingsTab.value = tabId;
    if (isMobile) {
      settingsMobileContentOpen.value = true;
    }
  };

  const handleLogout = async () => {
    closeSettings();
    await logout();
  };

  const renderActiveContent = () => {
    switch (activeTabObj.id) {
      case "account":
        return <AccountSettingsTab />;
      case "appearance":
        return <AppearanceSettingsTab />;
      case "audio":
        return <AudioSettingsTab />;
      case "shortcuts":
        return <ShortcutsSettingsTab />;
      case "worlds":
        return <WorldsSettingsTab />;
      case "users":
        return <UsersPermissionsTab />;
      case "extensions":
        return <ExtensionsSettingsTab />;
      default: {
        const ext = activeTabObj.extensionEntry;
        if (!ext) return null;
        const CustomComponent = ext.tab.component;
        return (
          <div class="space-y-6">
            {ext.tab.fields && ext.tab.fields.length > 0 && (
              <DeclarativeSettingsFields
                extensionId={ext.extensionId}
                fields={ext.tab.fields}
                api={ext.api}
              />
            )}
            {CustomComponent && <CustomComponent api={ext.api} />}
          </div>
        );
      }
    }
  };

  // ===========================================================================
  // MOBILE LAYOUT (< 768px): 2-Step Drill-Down (Sidebar Menu -> Content View)
  // ===========================================================================
  if (isMobile) {
    if (!mobileContentOpen) {
      return (
        <div
          role="dialog"
          aria-modal="true"
          aria-label="Ajustes"
          class="fixed inset-0 z-50 flex flex-col bg-[var(--rf-surface-low)] text-[var(--rf-on-surface)] select-text"
        >
          <div class="rf-stripe-top" />
          <header class="flex shrink-0 items-center justify-between border-b border-[var(--rf-outline-variant)] px-4 py-3">
            <h2 class="rf-display-title text-base font-bold text-[var(--rf-on-surface)]">
              Ajustes
            </h2>
            <button
              type="button"
              onClick={closeSettings}
              title="Cerrar"
              class="rf-icon-btn grid h-9 w-9 place-items-center cursor-pointer"
            >
              <LuX className="h-5 w-5" aria-hidden="true" />
            </button>
          </header>

          <div class="px-4 pt-3 pb-1">
            <div class="relative flex items-center">
              <LuSearch
                className="pointer-events-none absolute left-3 h-3.5 w-3.5 text-[var(--rf-on-surface-variant)]"
                aria-hidden="true"
              />
              <input
                type="text"
                value={query}
                placeholder="Buscar ajustes…"
                onInput={(e) => setQuery((e.currentTarget as HTMLInputElement).value)}
                class="w-full rounded-[var(--rf-r-pill)] border border-[var(--rf-outline-variant)] bg-[var(--rf-surface)] py-2 pl-9 pr-8 text-xs text-[var(--rf-on-surface)] outline-none focus:border-[var(--rf-primary)]"
              />
              {query && (
                <button
                  type="button"
                  onClick={() => setQuery("")}
                  class="absolute right-2.5 grid h-5 w-5 place-items-center rounded-full text-[var(--rf-on-surface-variant)] hover:text-[var(--rf-on-surface)] cursor-pointer"
                >
                  <LuX className="h-3.5 w-3.5" aria-hidden="true" />
                </button>
              )}
            </div>
          </div>

          <div class="flex-1 overflow-y-auto px-4 py-3 space-y-5">
            {filteredGroups.length === 0 ? (
              <p class="py-10 text-center text-xs text-[var(--rf-on-surface-variant)]">
                No se encontraron secciones para «{query}».
              </p>
            ) : (
              filteredGroups.map((group) => (
                <section key={group.category} class="space-y-1.5">
                  <h3 class="px-1 text-[10.5px] font-extrabold uppercase tracking-wider text-[var(--rf-on-surface-variant)]">
                    {group.label}
                  </h3>
                  <div class="divide-y divide-[var(--rf-outline-variant)] overflow-hidden rounded-[var(--rf-r-lg)] bg-[var(--rf-surface-high)]">
                    {group.items.map((item) => (
                      <button
                        key={item.id}
                        type="button"
                        onClick={() => selectTab(item.id)}
                        class="flex w-full items-center gap-3 px-3.5 py-3 text-left transition-colors hover:bg-[var(--rf-surface-highest)] active:bg-[var(--rf-surface-highest)] cursor-pointer"
                      >
                        <span class="grid h-9 w-9 shrink-0 place-items-center rounded-[var(--rf-r-md)] bg-[var(--rf-surface-low)] text-[var(--rf-primary)]">
                          <Icon icon={item.icon} class="h-4 w-4" />
                        </span>
                        <span class="min-w-0 flex-1">
                          <span class="block truncate text-xs font-bold text-[var(--rf-on-surface)]">
                            {item.title}
                          </span>
                          <span class="block truncate text-[11px] text-[var(--rf-on-surface-variant)]">
                            {item.description}
                          </span>
                        </span>
                        <FaChevronRight
                          className="h-3 w-3 shrink-0 text-[var(--rf-on-surface-variant)]"
                          aria-hidden="true"
                        />
                      </button>
                    ))}
                  </div>
                </section>
              ))
            )}
          </div>

          {user && (
            <footer class="flex shrink-0 items-center justify-between gap-3 border-t border-[var(--rf-outline-variant)] bg-[var(--rf-surface)] px-4 py-3 rf-safe-bottom">
              <div class="flex min-w-0 items-center gap-2.5">
                <img
                  src={identiconUri}
                  alt={user.username}
                  class="h-8 w-8 shrink-0 rounded-full bg-[var(--rf-surface-high)] object-contain"
                />
                <div class="min-w-0">
                  <div class="truncate text-xs font-bold text-[var(--rf-on-surface)]">
                    {user.username}
                  </div>
                  <div class="text-[10.5px] text-[var(--rf-on-surface-variant)]">{user.role}</div>
                </div>
              </div>
              <button
                type="button"
                onClick={() => void handleLogout()}
                class="inline-flex shrink-0 items-center gap-1.5 rounded-[var(--rf-r-pill)] bg-[var(--rf-error-container)] px-3 py-1.5 text-xs font-bold text-[var(--rf-on-error-container)] cursor-pointer"
              >
                <FaRightFromBracket className="h-3 w-3" aria-hidden="true" />
                <span>Salir</span>
              </button>
            </footer>
          )}
        </div>
      );
    }

    // Mobile Step 2: Selected Tab Content View
    return (
      <div
        role="dialog"
        aria-modal="true"
        aria-label={activeTabObj.title}
        class="fixed inset-0 z-50 flex flex-col bg-[var(--rf-surface)] text-[var(--rf-on-surface)] select-text"
      >
        <div class="rf-stripe-top" />
        <header class="flex shrink-0 items-center justify-between gap-2 border-b border-[var(--rf-outline-variant)] bg-[var(--rf-surface-low)] px-3 py-2.5">
          <button
            type="button"
            onClick={() => {
              settingsMobileContentOpen.value = false;
            }}
            class="inline-flex items-center gap-1.5 rounded-[var(--rf-r-pill)] bg-[var(--rf-surface-high)] px-3 py-1.5 text-xs font-bold text-[var(--rf-on-surface)] active:scale-95 cursor-pointer"
          >
            <FaArrowLeft className="h-3 w-3" aria-hidden="true" />
            <span>Atrás</span>
          </button>

          <div class="flex min-w-0 items-center gap-2">
            <Icon icon={activeTabObj.icon} class="h-4 w-4 shrink-0 text-[var(--rf-primary)]" />
            <h2 class="rf-display-title truncate text-sm font-bold text-[var(--rf-on-surface)]">
              {activeTabObj.title}
            </h2>
          </div>

          <button
            type="button"
            onClick={closeSettings}
            title="Cerrar ajustes"
            class="rf-icon-btn grid h-9 w-9 shrink-0 place-items-center cursor-pointer"
          >
            <LuX className="h-5 w-5" aria-hidden="true" />
          </button>
        </header>

        <main class="flex-1 overflow-y-auto p-4 pb-12 space-y-4 rf-safe-bottom">
          {activeTabObj.description && (
            <p class="text-xs text-[var(--rf-on-surface-variant)]">{activeTabObj.description}</p>
          )}
          {renderActiveContent()}
        </main>
      </div>
    );
  }

  // ===========================================================================
  // DESKTOP LAYOUT (>= 768px): Two-Column Full-Screen Discord-Style Modal
  // ===========================================================================
  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="Ajustes"
      class="fixed inset-0 z-50 flex bg-[var(--rf-surface)] text-[var(--rf-on-surface)] select-text"
    >
      {/* Left Sidebar Rail */}
      <aside class="flex w-64 shrink-0 flex-col items-end border-r border-[var(--rf-outline-variant)] bg-[var(--rf-surface-low)] lg:w-72 xl:w-80">
        <div class="flex h-full w-full max-w-[244px] flex-col px-3 py-5">
          {/* Search box */}
          <div class="relative mb-4 flex items-center px-1">
            <LuSearch
              className="pointer-events-none absolute left-3.5 h-3.5 w-3.5 text-[var(--rf-on-surface-variant)]"
              aria-hidden="true"
            />
            <input
              type="text"
              value={query}
              placeholder="Buscar ajustes…"
              onInput={(e) => setQuery((e.currentTarget as HTMLInputElement).value)}
              class="w-full rounded-[var(--rf-r-sm)] border border-[var(--rf-outline-variant)] bg-[var(--rf-surface)] py-1.5 pl-8 pr-7 text-xs text-[var(--rf-on-surface)] outline-none focus:border-[var(--rf-primary)]"
            />
            {query && (
              <button
                type="button"
                onClick={() => setQuery("")}
                class="absolute right-3 grid h-4 w-4 place-items-center text-[var(--rf-on-surface-variant)] hover:text-[var(--rf-on-surface)] cursor-pointer"
              >
                <LuX className="h-3 w-3" aria-hidden="true" />
              </button>
            )}
          </div>

          {/* Grouped navigation items */}
          <nav class="flex-1 overflow-y-auto px-1 space-y-4">
            {filteredGroups.length === 0 ? (
              <p class="px-2 py-6 text-xs text-[var(--rf-on-surface-variant)]">
                Sin resultados para «{query}».
              </p>
            ) : (
              filteredGroups.map((group, idx) => (
                <div
                  key={group.category}
                  class={
                    idx > 0
                      ? "border-t border-[var(--rf-outline-variant)] pt-3.5 space-y-1"
                      : "space-y-1"
                  }
                >
                  <div class="px-2.5 pb-1 text-[10.5px] font-extrabold uppercase tracking-wider text-[var(--rf-on-surface-variant)]">
                    {group.label}
                  </div>
                  {group.items.map((item) => {
                    const isActive = item.id === activeTabObj.id;
                    return (
                      <button
                        key={item.id}
                        type="button"
                        onClick={() => selectTab(item.id)}
                        class={`flex w-full items-center gap-2.5 rounded-[var(--rf-r-sm)] px-2.5 py-2 text-left text-xs transition-colors cursor-pointer ${
                          isActive
                            ? "bg-[var(--rf-secondary-container)] font-bold text-[var(--rf-on-secondary-container)]"
                            : "font-medium text-[var(--rf-on-surface-variant)] hover:bg-[color-mix(in_srgb,var(--rf-on-surface)_7%,transparent)] hover:text-[var(--rf-on-surface)]"
                        }`}
                      >
                        <Icon icon={item.icon} class="h-4 w-4 shrink-0" />
                        <span class="truncate">{item.title}</span>
                      </button>
                    );
                  })}
                </div>
              ))
            )}
          </nav>

          {/* Bottom user summary & logout */}
          {user && (
            <div class="mt-3 flex items-center justify-between gap-2 border-t border-[var(--rf-outline-variant)] px-2 pt-3">
              <div class="flex min-w-0 items-center gap-2.5">
                <img
                  src={identiconUri}
                  alt={user.username}
                  class="h-8 w-8 shrink-0 rounded-full bg-[var(--rf-surface-high)] object-contain"
                />
                <div class="min-w-0">
                  <div class="truncate text-xs font-bold text-[var(--rf-on-surface)]">
                    {user.username}
                  </div>
                  <div class="text-[10px] font-semibold text-[var(--rf-on-surface-variant)]">
                    {user.role}
                  </div>
                </div>
              </div>
              <button
                type="button"
                onClick={() => void handleLogout()}
                title="Cerrar sesión"
                class="rf-icon-btn grid h-8 w-8 shrink-0 place-items-center text-[var(--rf-error)] hover:bg-[var(--rf-error-container)] hover:text-[var(--rf-on-error-container)] cursor-pointer"
              >
                <FaRightFromBracket className="h-3.5 w-3.5" aria-hidden="true" />
              </button>
            </div>
          )}
        </div>
      </aside>

      {/* Right Content Area */}
      <div class="flex-1 min-w-0 overflow-y-auto bg-[var(--rf-surface)]">
        <div class="rf-stripe-top" />
        <div class="mx-auto flex w-full max-w-4xl items-start gap-8 px-6 py-8 lg:gap-10 lg:px-10">
          <main class="min-w-0 flex-1 space-y-6 pb-14">
            <header class="flex items-start gap-3.5 border-b border-[var(--rf-outline-variant)] pb-4">
              <span class="grid h-10 w-10 shrink-0 place-items-center rounded-[var(--rf-r-md)] bg-[var(--rf-primary-container)] text-[var(--rf-on-primary-container)]">
                <Icon icon={activeTabObj.icon} class="h-4 w-4" />
              </span>
              <div class="min-w-0 flex-1">
                <div class="flex flex-wrap items-center gap-2">
                  <h2 class="rf-display-title text-lg font-bold text-[var(--rf-on-surface)]">
                    {activeTabObj.title}
                  </h2>
                  {activeTabObj.extensionEntry && (
                    <span class="rounded-[var(--rf-r-pill)] bg-[var(--rf-surface-high)] px-2.5 py-0.5 font-mono text-[10px] font-semibold text-[var(--rf-on-surface-variant)]">
                      {activeTabObj.extensionEntry.extensionId}
                    </span>
                  )}
                </div>
                {activeTabObj.description && (
                  <p class="mt-0.5 text-xs text-[var(--rf-on-surface-variant)]">
                    {activeTabObj.description}
                  </p>
                )}
              </div>
            </header>

            {renderActiveContent()}
          </main>

          {/* Discord-style Floating ESC Close Button */}
          <div class="sticky top-0 flex shrink-0 flex-col items-center gap-1.5 pt-1">
            <button
              type="button"
              onClick={closeSettings}
              title="Cerrar ajustes (Esc)"
              class="grid h-9 w-9 place-items-center rounded-full border-2 border-[var(--rf-outline)]/60 text-[var(--rf-on-surface-variant)] transition-all hover:border-[var(--rf-on-surface)] hover:bg-[var(--rf-surface-high)] hover:text-[var(--rf-on-surface)] active:scale-95 cursor-pointer"
            >
              <LuX className="h-4 w-4" aria-hidden="true" />
            </button>
            <span class="font-mono text-[10px] font-extrabold tracking-wider text-[var(--rf-on-surface-variant)]">
              ESC
            </span>
          </div>
        </div>
      </div>
    </div>
  );
}
