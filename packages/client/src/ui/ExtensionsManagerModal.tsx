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
      class="fixed inset-0 z-50 flex items-center justify-center bg-black/75 p-4 backdrop-blur-xs"
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) close();
      }}
    >
      <div class="flex max-h-[85vh] w-full max-w-2xl flex-col rounded-lg border border-white/10 bg-[#181a1f] shadow-2xl text-xs text-[#e7e9ee]">
        <header class="flex items-center justify-between border-b border-white/10 bg-[#14171c] px-5 py-3.5 rounded-t-lg">
          <div>
            <h2 class="text-sm font-semibold text-white">Gestor de Extensiones</h2>
            <p class="text-[11px] text-muted">Sistemas y módulos cargados en el servidor</p>
          </div>
          <div class="flex items-center gap-1.5">
            <button
              type="button"
              onClick={() => void refresh()}
              class="rounded border border-white/10 p-1.5 text-muted hover:bg-white/10 hover:text-white"
              title="Actualizar lista"
            >
              <LuRefreshCw className="h-3.5 w-3.5" aria-hidden="true" />
            </button>
            <button
              type="button"
              onClick={close}
              class="rounded p-1.5 text-muted hover:bg-white/10 hover:text-white"
              title="Cerrar (Esc)"
            >
              <LuX className="h-3.5 w-3.5" aria-hidden="true" />
            </button>
          </div>
        </header>

        <div class="flex-1 overflow-y-auto p-4 space-y-2">
          {loading ? (
            <p class="py-8 text-center text-muted">Cargando extensiones…</p>
          ) : list.length === 0 ? (
            <p class="py-8 text-center text-muted">No hay extensiones registradas.</p>
          ) : (
            list.map((ext) => {
              const badge = STATE_BADGE[ext.state] ?? "bg-white/10 text-muted";
              const isBusy = busyId === ext.id;
              return (
                <div
                  key={ext.id}
                  class="flex items-start justify-between gap-3 rounded-lg border border-white/10 bg-black/25 p-3"
                >
                  <div class="min-w-0 flex-1 space-y-1">
                    <div class="flex flex-wrap items-center gap-2">
                      <span class="font-semibold text-white">{ext.name}</span>
                      <span class="font-mono text-[10px] text-muted">v{ext.version}</span>
                      <span class="rounded bg-white/5 px-1.5 py-0.5 text-[10px] uppercase text-muted">
                        {ext.builtin ? "core" : ext.kind}
                      </span>
                      <span class={`rounded px-1.5 py-0.5 text-[10px] font-semibold ${badge}`}>
                        {ext.state}
                      </span>
                    </div>
                    {ext.description && (
                      <p class="text-[11px] text-muted">{ext.description}</p>
                    )}
                    <p class="font-mono text-[10px] text-muted/70">{ext.id}</p>
                    {ext.error && (
                      <p class="rounded bg-red-500/10 px-2 py-1 font-mono text-[10px] text-red-300">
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
                        class="rounded border border-white/15 bg-white/5 px-2 py-1 text-[11px] hover:bg-white/10 disabled:opacity-40"
                      >
                        Recargar
                      </button>
                      {!ext.builtin && (
                        <button
                          type="button"
                          disabled={isBusy}
                          onClick={() => void toggle(ext)}
                          class={`rounded px-2.5 py-1 text-[11px] font-medium disabled:opacity-40 ${
                            ext.state === "Active"
                              ? "border border-red-500/30 text-red-300 hover:bg-red-500/10"
                              : "bg-accent text-white hover:opacity-90"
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
