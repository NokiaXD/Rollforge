import { LuRotateCcw } from "react-icons/lu";
import { ThemePicker } from "../ThemePicker";
import {
  cleanMapMode,
  isMobileViewport,
  leftSidebarOpen,
  resetWorkspaceLayout,
  rightSidebarOpen,
  toggleCleanMapMode,
  toggleLeftSidebar,
  toggleRightSidebar,
} from "../../state/layout";
import { addToast } from "../../state/toasts";

export function AppearanceSettingsTab() {
  const isMobile = isMobileViewport.value;

  return (
    <div class="space-y-6">
      {/* Theme selection */}
      <section class="space-y-3">
        <div>
          <h3 class="text-xs font-bold uppercase tracking-wider text-[var(--rf-on-surface-variant)]">
            Tema visual
          </h3>
          <p class="mt-0.5 text-[11px] text-[var(--rf-on-surface-variant)]">
            Cambia la paleta, tipografía y estilo de superficies para tu sesión local. Los sistemas de juego pueden aportar temas adicionales.
          </p>
        </div>
        <ThemePicker />
      </section>

      {/* Workspace & Panel Layout */}
      <section class="space-y-2.5">
        <h3 class="text-xs font-bold uppercase tracking-wider text-[var(--rf-on-surface-variant)]">
          Espacio de trabajo y paneles
        </h3>

        <div class="space-y-2.5">
          <div class="flex items-center justify-between gap-4 rounded-[var(--rf-r-md)] bg-[var(--rf-surface-high)] p-4">
            <div class="space-y-0.5">
              <div class="text-xs font-bold text-[var(--rf-on-surface)]">
                Modo mapa limpio
              </div>
              <p class="text-[11px] text-[var(--rf-on-surface-variant)]">
                Oculta temporalmente los paneles acoplados para dar máxima visibilidad al tablero táctico.
              </p>
            </div>
            <button
              type="button"
              role="switch"
              aria-checked={cleanMapMode.value}
              onClick={toggleCleanMapMode}
              class={`relative inline-flex h-6 w-11 shrink-0 items-center rounded-[var(--rf-r-pill)] transition-colors cursor-pointer ${
                cleanMapMode.value
                  ? "bg-[var(--rf-primary)]"
                  : "bg-[var(--rf-surface-lowest)] ring-1 ring-[var(--rf-outline)]"
              }`}
            >
              <span
                class={`inline-block h-4 w-4 rounded-full transition-transform ${
                  cleanMapMode.value
                    ? "translate-x-6 bg-[var(--rf-on-primary)]"
                    : "translate-x-1 bg-[var(--rf-on-surface-variant)]"
                }`}
              />
            </button>
          </div>

          {!isMobile && (
            <div class="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
              <div class="flex items-center justify-between gap-3 rounded-[var(--rf-r-md)] bg-[var(--rf-surface-high)] p-4">
                <div>
                  <div class="text-xs font-bold text-[var(--rf-on-surface)]">
                    Barra lateral izquierda
                  </div>
                  <p class="text-[11px] text-[var(--rf-on-surface-variant)]">
                    Escenas, actores y directorios (`Ctrl + B`)
                  </p>
                </div>
                <button
                  type="button"
                  role="switch"
                  aria-checked={leftSidebarOpen.value}
                  onClick={toggleLeftSidebar}
                  class={`relative inline-flex h-6 w-11 shrink-0 items-center rounded-[var(--rf-r-pill)] transition-colors cursor-pointer ${
                    leftSidebarOpen.value
                      ? "bg-[var(--rf-primary)]"
                      : "bg-[var(--rf-surface-lowest)] ring-1 ring-[var(--rf-outline)]"
                  }`}
                >
                  <span
                    class={`inline-block h-4 w-4 rounded-full transition-transform ${
                      leftSidebarOpen.value
                        ? "translate-x-6 bg-[var(--rf-on-primary)]"
                        : "translate-x-1 bg-[var(--rf-on-surface-variant)]"
                    }`}
                  />
                </button>
              </div>

              <div class="flex items-center justify-between gap-3 rounded-[var(--rf-r-md)] bg-[var(--rf-surface-high)] p-4">
                <div>
                  <div class="text-xs font-bold text-[var(--rf-on-surface)]">
                    Barra lateral derecha
                  </div>
                  <p class="text-[11px] text-[var(--rf-on-surface-variant)]">
                    Chat y tiradas (`Ctrl + Alt + B`)
                  </p>
                </div>
                <button
                  type="button"
                  role="switch"
                  aria-checked={rightSidebarOpen.value}
                  onClick={toggleRightSidebar}
                  class={`relative inline-flex h-6 w-11 shrink-0 items-center rounded-[var(--rf-r-pill)] transition-colors cursor-pointer ${
                    rightSidebarOpen.value
                      ? "bg-[var(--rf-primary)]"
                      : "bg-[var(--rf-surface-lowest)] ring-1 ring-[var(--rf-outline)]"
                  }`}
                >
                  <span
                    class={`inline-block h-4 w-4 rounded-full transition-transform ${
                      rightSidebarOpen.value
                        ? "translate-x-6 bg-[var(--rf-on-primary)]"
                        : "translate-x-1 bg-[var(--rf-on-surface-variant)]"
                    }`}
                  />
                </button>
              </div>
            </div>
          )}

          <div class="flex flex-col gap-3 rounded-[var(--rf-r-md)] bg-[var(--rf-surface-high)] p-4 sm:flex-row sm:items-center sm:justify-between">
            <div class="space-y-0.5">
              <div class="text-xs font-bold text-[var(--rf-on-surface)]">
                Restablecer disposición de paneles
              </div>
              <p class="text-[11px] text-[var(--rf-on-surface-variant)]">
                Devuelve los anchos de barras laterales, pestañas acopladas y ventanas flotantes a sus posiciones iniciales.
              </p>
            </div>
            <button
              type="button"
              onClick={() => {
                resetWorkspaceLayout();
                addToast({ text: "Disposición de paneles restablecida", kind: "info" });
              }}
              class="inline-flex shrink-0 items-center gap-1.5 self-start sm:self-auto rounded-[var(--rf-r-pill)] bg-[var(--rf-secondary-container)] px-3.5 py-2 text-xs font-bold text-[var(--rf-on-secondary-container)] hover:brightness-105 cursor-pointer"
            >
              <LuRotateCcw className="h-3.5 w-3.5" aria-hidden="true" />
              <span>Restablecer paneles</span>
            </button>
          </div>
        </div>
      </section>
    </div>
  );
}
