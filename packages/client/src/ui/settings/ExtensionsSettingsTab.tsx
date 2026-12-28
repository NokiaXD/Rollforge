import { useCallback, useEffect, useState } from "preact/hooks";
import { FaSliders } from "react-icons/fa6";
import { LuRefreshCw } from "react-icons/lu";
import { currentUser } from "../../state/auth";
import { addToast } from "../../state/toasts";
import { settingsTabsForExtension } from "../../extensions/clientSettings";
import { openSettings } from "../../state/ui";

interface ExtensionSummary {
  id: string;
  name: string;
  version: string;
  kind: string;
  description: string;
  state: string;
  builtin: boolean;
  error?: string;
}

export function ExtensionsSettingsTab() {
  const isPrimaryGm = currentUser.value?.role === "GM";
  const [list, setList] = useState<ExtensionSummary[]>([]);
  const [loading, setLoading] = useState(true);
  const [busyId, setBusyId] = useState<string | null>(null);

  const refresh = useCallback(async () => {
    setLoading(true);
    try {
      const res = await fetch("/api/extensions-manage", { credentials: "include" });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const data = (await res.json()) as { extensions?: ExtensionSummary[] };
      setList(data.extensions ?? []);
    } catch (err) {
      addToast({
        text: err instanceof Error ? err.message : "Error cargando extensiones",
        kind: "error",
      });
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void refresh();
  }, [refresh]);

  const toggle = async (ext: ExtensionSummary) => {
    setBusyId(ext.id);
    const nextEnabled = ext.state !== "Active";
    try {
      const res = await fetch(`/api/extensions-manage/${encodeURIComponent(ext.id)}/toggle`, {
        method: "POST",
        credentials: "include",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ enabled: nextEnabled }),
      });
      if (!res.ok) {
        const body = (await res.json().catch(() => ({}))) as { error?: string };
        throw new Error(body.error ?? `HTTP ${res.status}`);
      }
      addToast({
        text: `${ext.name} ${nextEnabled ? "activada" : "desactivada"}.`,
        kind: "info",
      });
      await refresh();
    } catch (err) {
      addToast({
        text: err instanceof Error ? err.message : "Error al cambiar estado",
        kind: "error",
      });
    } finally {
      setBusyId(null);
    }
  };

  const reload = async (ext: ExtensionSummary) => {
    setBusyId(ext.id);
    try {
      const res = await fetch(`/api/extensions-manage/${encodeURIComponent(ext.id)}/reload`, {
        method: "POST",
        credentials: "include",
      });
      if (!res.ok) {
        const body = (await res.json().catch(() => ({}))) as { error?: string };
        throw new Error(body.error ?? `HTTP ${res.status}`);
      }
      addToast({ text: `${ext.name} recargada.`, kind: "info" });
      await refresh();
    } catch (err) {
      addToast({
        text: err instanceof Error ? err.message : "Error al recargar",
        kind: "error",
      });
    } finally {
      setBusyId(null);
    }
  };

  return (
    <div class="space-y-4">
      <div class="flex items-center justify-between gap-2">
        <p class="text-xs text-[var(--rf-on-surface-variant)]">
          Sistemas de juego y módulos cargados en el servidor. Los módulos con ajustes propios muestran un acceso directo a su pestaña.
        </p>
        <button
          type="button"
          onClick={() => void refresh()}
          class="inline-flex shrink-0 items-center gap-1.5 rounded-[var(--rf-r-pill)] bg-[var(--rf-surface-high)] px-3 py-1.5 text-xs font-bold text-[var(--rf-on-surface)] hover:bg-[var(--rf-surface-highest)] cursor-pointer"
          title="Actualizar lista"
        >
          <LuRefreshCw className="h-3.5 w-3.5" aria-hidden="true" />
          <span>Actualizar</span>
        </button>
      </div>

      {loading ? (
        <p class="py-8 text-center text-xs text-[var(--rf-on-surface-variant)]">
          Cargando extensiones…
        </p>
      ) : list.length === 0 ? (
        <p class="py-8 text-center text-xs text-[var(--rf-on-surface-variant)]">
          No hay extensiones registradas.
        </p>
      ) : (
        <div class="space-y-2.5">
          {list.map((ext) => {
            const badge =
              ext.state === "Active"
                ? "bg-[color-mix(in_srgb,var(--rf-success)_18%,transparent)] text-[var(--rf-success)]"
                : ext.state === "Errored"
                  ? "bg-[var(--rf-error-container)] text-[var(--rf-on-error-container)]"
                  : ext.state === "Incompatible"
                    ? "bg-[color-mix(in_srgb,var(--rf-warning)_20%,transparent)] text-[var(--rf-warning)]"
                    : "bg-[var(--rf-surface-low)] text-[var(--rf-on-surface-variant)]";
            const isBusy = busyId === ext.id;
            const extSettingsTabs = settingsTabsForExtension(ext.id);
            const firstSettingsTab = ext.state === "Active" ? extSettingsTabs[0] : undefined;

            return (
              <div
                key={ext.id}
                class="flex flex-col gap-3 rounded-[var(--rf-r-lg)] bg-[var(--rf-surface-high)] p-4 sm:flex-row sm:items-start sm:justify-between"
              >
                <div class="min-w-0 flex-1 space-y-1">
                  <div class="flex flex-wrap items-center gap-2">
                    <span class="text-xs font-bold text-[var(--rf-on-surface)]">{ext.name}</span>
                    <span class="font-mono text-[10px] text-[var(--rf-on-surface-variant)]">
                      v{ext.version}
                    </span>
                    <span class="rounded-[var(--rf-r-pill)] bg-[var(--rf-surface-low)] px-2 py-0.5 text-[9.5px] font-bold uppercase text-[var(--rf-on-surface-variant)]">
                      {ext.builtin ? "core" : ext.kind}
                    </span>
                    <span
                      class={`rounded-[var(--rf-r-pill)] px-2 py-0.5 text-[10px] font-bold ${badge}`}
                    >
                      {ext.state}
                    </span>
                  </div>
                  {ext.description && (
                    <p class="text-[11px] text-[var(--rf-on-surface-variant)]">
                      {ext.description}
                    </p>
                  )}
                  <p class="font-mono text-[10px] text-[var(--rf-on-surface-variant)]/70">
                    {ext.id}
                  </p>
                  {ext.error && (
                    <p class="rounded-[var(--rf-r-sm)] bg-[var(--rf-error-container)] px-2.5 py-1.5 font-mono text-[10px] text-[var(--rf-on-error-container)]">
                      {ext.error}
                    </p>
                  )}
                </div>

                <div class="flex flex-wrap shrink-0 items-center gap-1.5">
                  {firstSettingsTab && (
                    <button
                      type="button"
                      onClick={() => openSettings(firstSettingsTab.tab.id)}
                      class="inline-flex items-center gap-1.5 rounded-[var(--rf-r-pill)] bg-[var(--rf-secondary-container)] px-3 py-1.5 text-[11px] font-bold text-[var(--rf-on-secondary-container)] hover:brightness-105 cursor-pointer"
                    >
                      <FaSliders className="h-3 w-3" aria-hidden="true" />
                      <span>Configurar</span>
                    </button>
                  )}
                  {isPrimaryGm && (
                    <>
                      <button
                        type="button"
                        disabled={isBusy}
                        onClick={() => void reload(ext)}
                        class="rounded-[var(--rf-r-pill)] bg-[var(--rf-surface-low)] px-3 py-1.5 text-[11px] font-bold text-[var(--rf-on-surface)] hover:bg-[var(--rf-surface-highest)] disabled:opacity-40 cursor-pointer"
                      >
                        Recargar
                      </button>
                      {!ext.builtin && (
                        <button
                          type="button"
                          disabled={isBusy}
                          onClick={() => void toggle(ext)}
                          class={`rounded-[var(--rf-r-pill)] px-3 py-1.5 text-[11px] font-bold disabled:opacity-40 cursor-pointer ${
                            ext.state === "Active"
                              ? "bg-[var(--rf-error-container)] text-[var(--rf-on-error-container)]"
                              : "bg-[var(--rf-primary)] text-[var(--rf-on-primary)]"
                          }`}
                        >
                          {ext.state === "Active" ? "Desactivar" : "Activar"}
                        </button>
                      )}
                    </>
                  )}
                </div>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}
