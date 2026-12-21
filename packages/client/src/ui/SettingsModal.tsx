import { useEffect, useCallback, useState } from "preact/hooks";
import { FaGear } from "react-icons/fa6";
import { LuX } from "react-icons/lu";
import { extensionsManagerOpen, settingsModalOpen } from "../state/ui";
import { currentUser } from "../state/auth";
import { addToast } from "../state/toasts";
import { ThemePicker } from "./ThemePicker";

export function SettingsModal() {
  const isGM = currentUser.value?.role === "GM";
  const [importing, setImporting] = useState(false);

  const handleImportWorld = async (e: Event) => {
    const file = (e.currentTarget as HTMLInputElement).files?.[0];
    if (!file) return;
    setImporting(true);
    try {
      const res = await fetch("/api/world/import", {
        method: "POST",
        credentials: "include",
        headers: { "Content-Type": "application/gzip" },
        body: file,
      });
      if (!res.ok) {
        const err = (await res.json().catch(() => ({}))) as { error?: string };
        throw new Error(err.error ?? `import failed: ${res.status}`);
      }
      addToast({ text: "Mundo importado. Recargando...", kind: "info" });
      setTimeout(() => window.location.reload(), 600);
    } catch (err) {
      addToast({ text: err instanceof Error ? err.message : "Error al importar mundo", kind: "error" });
    } finally {
      setImporting(false);
    }
  };

  const close = useCallback(() => {
    settingsModalOpen.value = false;
  }, []);

  const handleKey = useCallback(
    (e: KeyboardEvent) => {
      if (e.key === "Escape") close();
    },
    [close],
  );

  useEffect(() => {
    window.addEventListener("keydown", handleKey);
    return () => window.removeEventListener("keydown", handleKey);
  }, [handleKey]);

  return (
    <div class="fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-3 sm:p-4 backdrop-blur-sm">
      <div class="rf-modal-surface flex max-h-[88dvh] w-full max-w-xl flex-col overflow-hidden text-xs">
        <div class="rf-stripe-top" />

        {/* Header */}
        <header class="flex items-center justify-between px-5 pb-3 pt-4">
          <div class="flex items-center gap-2.5">
            <span class="grid h-8 w-8 place-items-center rounded-[var(--rf-r-pill)] bg-[var(--rf-primary-container)] text-[var(--rf-on-primary-container)]">
              <FaGear className="h-3.5 w-3.5" aria-hidden="true" />
            </span>
            <div>
              <h2 class="rf-display-title text-base font-bold text-[var(--rf-on-surface)]">
                Ajustes y apariencia
              </h2>
              <p class="text-[11px] text-[var(--rf-on-surface-variant)]">
                Tema visual, atajos de teclado y herramientas del mundo
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={close}
            class="rf-icon-btn grid h-8 w-8 place-items-center cursor-pointer"
            title="Cerrar (Esc)"
          >
            <LuX className="h-4 w-4" aria-hidden="true" />
          </button>
        </header>

        {/* Content */}
        <div class="flex-1 overflow-y-auto px-5 pb-5 space-y-5">
          {/* Theme section */}
          <section class="space-y-2.5">
            <h3 class="text-[10.5px] font-bold uppercase tracking-wider text-[var(--rf-on-surface-variant)]">
              Apariencia y tema
            </h3>
            <ThemePicker />
          </section>

          <section class="space-y-2.5">
            <h3 class="text-[10.5px] font-bold uppercase tracking-wider text-[var(--rf-on-surface-variant)]">
              Atajos de teclado y controles
            </h3>
            <div class="space-y-2 rounded-[var(--rf-r-md)] bg-[var(--rf-surface-high)] p-3.5">
              <div class="flex items-center justify-between gap-2">
                <span>Búsqueda global de documentos</span>
                <kbd class="rounded-[var(--rf-r-xs)] bg-[var(--rf-surface-low)] px-2 py-0.5 font-mono text-[10.5px] text-[var(--rf-on-surface-variant)]">
                  Ctrl + K
                </kbd>
              </div>
              <div class="flex items-center justify-between gap-2 border-t border-[var(--rf-outline-variant)] pt-2">
                <span>Colapsar / expandir barra lateral</span>
                <kbd class="rounded-[var(--rf-r-xs)] bg-[var(--rf-surface-low)] px-2 py-0.5 font-mono text-[10.5px] text-[var(--rf-on-surface-variant)]">
                  Ctrl + B
                </kbd>
              </div>
              <div class="flex items-center justify-between gap-2 border-t border-[var(--rf-outline-variant)] pt-2">
                <span>Mover el mapa (Pan)</span>
                <span class="text-[var(--rf-on-surface-variant)]">Clic derecho / Arrastrar</span>
              </div>
              <div class="flex items-center justify-between gap-2 border-t border-[var(--rf-outline-variant)] pt-2">
                <span>Zoom del mapa</span>
                <span class="text-[var(--rf-on-surface-variant)]">Rueda / Pellizcar</span>
              </div>
              <div class="flex items-center justify-between gap-2 border-t border-[var(--rf-outline-variant)] pt-2">
                <span>Regla de medición (extensión)</span>
                <kbd class="rounded-[var(--rf-r-xs)] bg-[var(--rf-surface-low)] px-2 py-0.5 font-mono text-[10.5px] text-[var(--rf-on-surface-variant)]">
                  R / Shift + R
                </kbd>
              </div>
            </div>
          </section>

          <section class="space-y-2.5">
            <h3 class="text-[10.5px] font-bold uppercase tracking-wider text-[var(--rf-on-surface-variant)]">
              Comandos de dados (chat)
            </h3>
            <div class="space-y-1.5 rounded-[var(--rf-r-md)] bg-[var(--rf-surface-high)] p-3.5 font-mono text-[11px] text-[var(--rf-on-surface-variant)]">
              <p><strong class="text-[var(--rf-on-surface)]">/roll 1d20+5</strong> — Tirada estándar</p>
              <p><strong class="text-[var(--rf-on-surface)]">/roll 4d6kh3</strong> — Quédate los 3 mejores</p>
              <p><strong class="text-[var(--rf-on-surface)]">/w [usuario] [mensaje]</strong> — Susurro privado</p>
              <p><strong class="text-[var(--rf-on-surface)]">/table [nombre]</strong> — Tirar en tabla aleatoria</p>
            </div>
          </section>

          {isGM && (
            <section class="space-y-2.5">
              <h3 class="text-[10.5px] font-bold uppercase tracking-wider text-[var(--rf-on-surface-variant)]">
                Mundo y respaldos (GM)
              </h3>
              <div class="flex flex-wrap items-center gap-2 rounded-[var(--rf-r-md)] bg-[var(--rf-surface-high)] p-3.5">
                <button
                  type="button"
                  onClick={() => {
                    settingsModalOpen.value = false;
                    extensionsManagerOpen.value = true;
                  }}
                  class="rounded-[var(--rf-r-pill)] bg-[var(--rf-secondary-container)] px-3.5 py-2 font-bold text-[var(--rf-on-secondary-container)] hover:brightness-105 cursor-pointer"
                >
                  Gestionar extensiones
                </button>
                <a
                  href="/api/world/export"
                  download="rollforge-world.tar.gz"
                  class="rounded-[var(--rf-r-pill)] bg-[var(--rf-primary)] px-3.5 py-2 font-bold text-[var(--rf-on-primary)] hover:brightness-105"
                >
                  Exportar mundo
                </a>
                <label class="cursor-pointer rounded-[var(--rf-r-pill)] bg-[var(--rf-surface-highest)] px-3.5 py-2 font-bold text-[var(--rf-on-surface)] hover:brightness-105">
                  {importing ? "Importando..." : "Importar mundo"}
                  <input
                    type="file"
                    accept=".tar.gz,.tgz,application/gzip"
                    class="hidden"
                    disabled={importing}
                    onChange={(e) => void handleImportWorld(e)}
                  />
                </label>
              </div>
            </section>
          )}
        </div>
      </div>
    </div>
  );
}
