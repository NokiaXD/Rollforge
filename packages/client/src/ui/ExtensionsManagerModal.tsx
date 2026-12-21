import { useCallback, useEffect, useState } from "preact/hooks";
import { LuRefreshCw, LuX } from "react-icons/lu";
import { extensionsManagerOpen } from "../state/ui";
import { currentUser } from "../state/auth";
import { addToast } from "../state/toasts";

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

const STATE_BADGE: Record<string, string> = {
  Active: "bg-emerald-500/20 text-emerald-300",
  Registered: "bg-sky-500/20 text-sky-300",
  Inactive: "bg-white/10 text-muted",
  Errored: "bg-red-500/20 text-red-300",
  Incompatible: "bg-amber-500/20 text-amber-300",
};

export function ExtensionsManagerModal() {
  const isPrimaryGm = currentUser.value?.role === "GM";
  const [list, setList] = useState<ExtensionSummary[]>([]);
  const [loading, setLoading] = useState(true);
  const [busyId, setBusyId] = useState<string | null>(null);

  const close = useCallback(() => {
    extensionsManagerOpen.value = false;
  }, []);

  const refresh = useCallback(async () => {
    setLoading(true);
    try {
      const res = await fetch("/api/extensions-manage", { credentials: "include" });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const data = (await res.json()) as { extensions?: ExtensionSummary[] };
      setList(data.extensions ?? []);
    } catch (err) {
      addToast({ text: err instanceof Error ? err.message : "Error cargando extensiones", kind: "error" });
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void refresh();
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") close();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [close, refresh]);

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
      addToast({ text: err instanceof Error ? err.message : "Error al cambiar estado", kind: "error" });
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
      addToast({ text: err instanceof Error ? err.message : "Error al recargar", kind: "error" });
    } finally {
      setBusyId(null);
    }
  };

  return (
    <div
      class="fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-3 sm:p-4 backdrop-blur-sm"
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) close();
      }}
    >
      <div class="rf-modal-surface flex max-h-[86dvh] w-full max-w-2xl flex-col overflow-hidden text-xs">
        <div class="rf-stripe-top" />
        <header class="flex items-center justify-between px-5 pb-3 pt-4">
          <div>
            <h2 class="rf-display-title text-base font-bold text-[var(--rf-on-surface)]">
              Gestor de Extensiones
            </h2>
            <p class="text-[11px] text-[var(--rf-on-surface-variant)]">
              Sistemas y módulos cargados en el servidor
            </p>
          </div>
          <div class="flex items-center gap-1">
            <button
              type="button"
              onClick={() => void refresh()}
              class="rf-icon-btn grid h-8 w-8 place-items-center cursor-pointer"
              title="Actualizar lista"
            >
              <LuRefreshCw className="h-4 w-4" aria-hidden="true" />
            </button>
            <button
              type="button"
              onClick={close}
              class="rf-icon-btn grid h-8 w-8 place-items-center cursor-pointer"
              title="Cerrar (Esc)"
            >
              <LuX className="h-4 w-4" aria-hidden="true" />
            </button>
          </div>
        </header>

        <div class="flex-1 overflow-y-auto px-5 pb-5 space-y-2">
          {loading ? (
            <p class="py-8 text-center text-[var(--rf-on-surface-variant)]">Cargando extensiones…</p>
          ) : list.length === 0 ? (
            <p class="py-8 text-center text-[var(--rf-on-surface-variant)]">No hay extensiones registradas.</p>
          ) : (
            list.map((ext) => {
              const badge =
                ext.state === "Active"
                  ? "bg-[color-mix(in_srgb,var(--rf-success)_18%,transparent)] text-[var(--rf-success)]"
                  : ext.state === "Errored"
                    ? "bg-[var(--rf-error-container)] text-[var(--rf-on-error-container)]"
                    : ext.state === "Incompatible"
                      ? "bg-[color-mix(in_srgb,var(--rf-warning)_20%,transparent)] text-[var(--rf-warning)]"
                      : "bg-[var(--rf-surface-low)] text-[var(--rf-on-surface-variant)]";
              const isBusy = busyId === ext.id;
              return (
                <div
                  key={ext.id}
                  class="rf-tonal-card flex items-start justify-between gap-3 p-3.5"
                >
                  <div class="min-w-0 flex-1 space-y-1">
                    <div class="flex flex-wrap items-center gap-2">
                      <span class="font-bold text-[var(--rf-on-surface)]">{ext.name}</span>
                      <span class="font-mono text-[10px] text-[var(--rf-on-surface-variant)]">v{ext.version}</span>
                      <span class="rounded-[var(--rf-r-pill)] bg-[var(--rf-surface-low)] px-2 py-0.5 text-[9.5px] font-bold uppercase text-[var(--rf-on-surface-variant)]">
                        {ext.builtin ? "core" : ext.kind}
                      </span>
                      <span class={`rounded-[var(--rf-r-pill)] px-2 py-0.5 text-[10px] font-bold ${badge}`}>
                        {ext.state}
                      </span>
                    </div>
                    {ext.description && (
                      <p class="text-[11px] text-[var(--rf-on-surface-variant)]">{ext.description}</p>
                    )}
                    <p class="font-mono text-[10px] text-[var(--rf-on-surface-variant)]/70">{ext.id}</p>
                    {ext.error && (
                      <p class="rounded-[var(--rf-r-sm)] bg-[var(--rf-error-container)] px-2.5 py-1.5 font-mono text-[10px] text-[var(--rf-on-error-container)]">
                        {ext.error}
                      </p>
                    )}
                  </div>
                  {isPrimaryGm && (
                    <div class="flex shrink-0 items-center gap-1.5">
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
                    </div>
                  )}
                </div>
              );
            })
          )}
        </div>
      </div>
    </div>
  );
}
