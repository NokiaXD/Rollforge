import { useEffect, useState } from "preact/hooks";
import { LuGlobe, LuPlay, LuPlus, LuTrash2, LuX } from "react-icons/lu";
import { worldsModalOpen } from "../state/ui";
import { addToast } from "../state/toasts";

interface WorldMetadata {
  id: string;
  title: string;
  system: string | null;
  modules: string[];
  createdAt: string;
  lastPlayedAt?: string;
}

interface ExtensionSummary {
  id: string;
  name: string;
  version: string;
  kind: "system" | "module";
  description?: string;
  systems?: string[];
}

interface WorldsResponse {
  activeWorldId: string;
  worlds: WorldMetadata[];
  availableExtensions: {
    systems: ExtensionSummary[];
    modules: ExtensionSummary[];
  };
}

function isModuleCompatible(mod: ExtensionSummary, systemId: string | null): boolean {
  if (!mod.systems || mod.systems.length === 0) return true;
  return systemId !== null && mod.systems.includes(systemId);
}

export function WorldsModal() {
  const [data, setData] = useState<WorldsResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);

  // Create form
  const [creating, setCreating] = useState(false);
  const [newId, setNewId] = useState("");
  const [newTitle, setNewTitle] = useState("");
  const [newSystem, setNewSystem] = useState<string>("");
  const [newModules, setNewModules] = useState<string[]>([]);

  // Edit modules for an existing world
  const [editingWorldId, setEditingWorldId] = useState<string | null>(null);
  const [editSystem, setEditSystem] = useState<string>("");
  const [editModules, setEditModules] = useState<string[]>([]);

  const load = async () => {
    setLoading(true);
    try {
      const res = await fetch("/api/worlds", { credentials: "include" });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const json = (await res.json()) as WorldsResponse;
      setData(json);
      if (newModules.length === 0 && json.availableExtensions.modules.length > 0) {
        setNewModules(json.availableExtensions.modules.map((m) => m.id));
      }
    } catch (err) {
      addToast({ text: `Error cargando mundos: ${err instanceof Error ? err.message : String(err)}`, kind: "error" });
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    void load();
  }, []);

  const close = () => {
    worldsModalOpen.value = false;
  };

  const handleCreate = async (e: Event) => {
    e.preventDefault();
    if (!newId.trim() || busy) return;
    setBusy(true);
    try {
      const res = await fetch("/api/worlds", {
        method: "POST",
        credentials: "include",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          id: newId.trim(),
          title: newTitle.trim() || newId.trim(),
          system: newSystem || null,
          modules: newModules,
        }),
      });
      const json = (await res.json().catch(() => ({}))) as { error?: string };
      if (!res.ok) throw new Error(json.error ?? `HTTP ${res.status}`);
      setCreating(false);
      setNewId("");
      setNewTitle("");
      setNewSystem("");
      await load();
      addToast({ text: "Mundo creado", kind: "info" });
    } catch (err) {
      addToast({ text: err instanceof Error ? err.message : "Error creando mundo", kind: "error" });
    } finally {
      setBusy(false);
    }
  };

  const startEdit = (w: WorldMetadata) => {
    setEditingWorldId(w.id);
    setEditSystem(w.system ?? "");
    setEditModules([...w.modules]);
  };

  const handleSaveEdit = async () => {
    if (!editingWorldId || busy) return;
    setBusy(true);
    try {
      const res = await fetch(`/api/worlds/${encodeURIComponent(editingWorldId)}`, {
        method: "PATCH",
        credentials: "include",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          system: editSystem || null,
          modules: editModules,
        }),
      });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      setEditingWorldId(null);
      await load();
      addToast({ text: "Configuración guardada (lanza o recarga el mundo para aplicar)", kind: "info" });
    } catch (err) {
      addToast({ text: err instanceof Error ? err.message : "Error guardando mundo", kind: "error" });
    } finally {
      setBusy(false);
    }
  };

  const handleDelete = async (worldId: string) => {
    if (busy || !window.confirm(`¿Eliminar el mundo "${worldId}"? Esta acción no se puede deshacer.`)) return;
    setBusy(true);
    try {
      const res = await fetch(`/api/worlds/${encodeURIComponent(worldId)}`, {
        method: "DELETE",
        credentials: "include",
      });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      await load();
    } catch (err) {
      addToast({ text: err instanceof Error ? err.message : "Error eliminando mundo", kind: "error" });
    } finally {
      setBusy(false);
    }
  };

  const handleLaunch = async (worldId: string) => {
    if (busy) return;
    setBusy(true);
    try {
      const res = await fetch(`/api/worlds/${encodeURIComponent(worldId)}/launch`, {
        method: "POST",
        credentials: "include",
      });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      addToast({ text: `Cambiando al mundo "${worldId}"...`, kind: "info" });
      setTimeout(() => {
        window.location.reload();
      }, 450);
    } catch (err) {
      addToast({ text: err instanceof Error ? err.message : "Error lanzando mundo", kind: "error" });
      setBusy(false);
    }
  };

  const toggleItem = (list: string[], id: string): string[] =>
    list.includes(id) ? list.filter((x) => x !== id) : [...list, id];

  return (
    <div class="fixed inset-0 z-50 flex items-center justify-center bg-black/65 backdrop-blur-sm p-4">
      <div class="w-full max-w-2xl rounded-lg border border-white/15 bg-[#1b1e24] text-xs text-[#e7e9ee] shadow-2xl">
        <div class="flex items-center justify-between border-b border-white/10 px-4 py-3">
          <div class="flex items-center gap-2 font-semibold text-sm text-white">
            <LuGlobe className="h-4 w-4 text-accent" />
            <span>Mundos y Sistemas</span>
          </div>
          <button type="button" onClick={close} class="text-slate-400 hover:text-white" title="Cerrar">
            <LuX className="h-4 w-4" />
          </button>
        </div>

        <div class="max-h-[75vh] overflow-y-auto p-4 space-y-4">
          {loading && <div class="text-slate-400">Cargando mundos...</div>}

          {!loading && data && (
            <>
              <div class="flex items-center justify-between">
                <span class="text-slate-400">
                  Mundo activo: <strong class="text-white">{data.activeWorldId}</strong>
                </span>
                <button
                  type="button"
                  onClick={() => setCreating((v) => !v)}
                  class="inline-flex items-center gap-1 rounded bg-accent px-2.5 py-1 text-xs font-medium text-white hover:opacity-90"
                >
                  <LuPlus className="h-3.5 w-3.5" /> Nuevo mundo
                </button>
              </div>

              {creating && (
                <form onSubmit={handleCreate} class="space-y-3 rounded border border-white/10 bg-black/25 p-3">
                  <div class="grid grid-cols-2 gap-2">
                    <label class="space-y-1">
                      <span class="block text-slate-400">ID (slug)</span>
                      <input
                        type="text"
                        required
                        pattern="[a-zA-Z0-9_-]+"
                        placeholder="night-city"
                        value={newId}
                        onInput={(e) => setNewId((e.target as HTMLInputElement).value)}
                        class="w-full rounded border border-white/15 bg-black/40 px-2 py-1 text-white outline-none focus:border-accent"
                      />
                    </label>
                    <label class="space-y-1">
                      <span class="block text-slate-400">Título</span>
                      <input
                        type="text"
                        placeholder="Night City Campaign"
                        value={newTitle}
                        onInput={(e) => setNewTitle((e.target as HTMLInputElement).value)}
                        class="w-full rounded border border-white/15 bg-black/40 px-2 py-1 text-white outline-none focus:border-accent"
                      />
                    </label>
                  </div>

                  <label class="block space-y-1">
                    <span class="block text-slate-400">Sistema de juego</span>
                    <select
                      value={newSystem}
                      onChange={(e) => setNewSystem((e.target as HTMLSelectElement).value)}
                      class="w-full rounded border border-white/15 bg-black/40 px-2 py-1 text-white outline-none focus:border-accent"
                    >
                      <option value="">(Sin sistema — solo módulos base)</option>
                      {data.availableExtensions.systems.map((s) => (
                        <option key={s.id} value={s.id}>
                          {s.name} ({s.id} v{s.version})
                        </option>
                      ))}
                    </select>
                  </label>

                  <div class="space-y-1">
                    <span class="block text-slate-400">Módulos activos</span>
                    <div class="grid grid-cols-2 gap-1.5">
                      {data.availableExtensions.modules.map((m) => {
                        const compat = isModuleCompatible(m, newSystem || null);
                        return (
                          <label
                            key={m.id}
                            class={`flex items-center gap-2 rounded border border-white/10 px-2 py-1 ${
                              compat ? "bg-black/20" : "bg-amber-950/20 opacity-70"
                            }`}
                          >
                            <input
                              type="checkbox"
                              checked={newModules.includes(m.id)}
                              onChange={() => setNewModules((prev) => toggleItem(prev, m.id))}
                            />
                            <span class="truncate text-white">{m.name}</span>
                            {!compat && <span class="ml-auto text-[10px] text-amber-300">incompatible</span>}
                          </label>
                        );
                      })}
                    </div>
                  </div>

                  <div class="flex justify-end gap-2">
                    <button
                      type="button"
                      onClick={() => setCreating(false)}
                      class="rounded border border-white/15 px-2.5 py-1 text-slate-300 hover:bg-white/5"
                    >
                      Cancelar
                    </button>
                    <button
                      type="submit"
                      disabled={busy}
                      class="rounded bg-accent px-3 py-1 font-medium text-white hover:opacity-90 disabled:opacity-50"
                    >
                      Crear mundo
                    </button>
                  </div>
                </form>
              )}

              <div class="space-y-2">
                {data.worlds.map((w) => {
                  const isActive = w.id === data.activeWorldId;
                  const isEditing = editingWorldId === w.id;
                  return (
                    <div key={w.id} class="rounded border border-white/10 bg-black/25 p-3 space-y-2">
                      <div class="flex items-center justify-between gap-2">
                        <div>
                          <div class="flex items-center gap-2">
                            <strong class="text-sm text-white">{w.title}</strong>
                            <span class="text-[11px] text-slate-400">({w.id})</span>
                            {isActive && (
                              <span class="rounded bg-emerald-500/20 px-1.5 py-0.5 text-[10px] font-medium text-emerald-300">
                                Activo
                              </span>
                            )}
                          </div>
                          <div class="mt-0.5 text-[11px] text-slate-400">
                            Sistema:{" "}
                            <span class="text-slate-200">{w.system ?? "Ninguno"}</span> · Módulos:{" "}
                            <span class="text-slate-200">{w.modules.length}</span>
                          </div>
                        </div>

                        <div class="flex items-center gap-1.5">
                          <button
                            type="button"
                            onClick={() => (isEditing ? setEditingWorldId(null) : startEdit(w))}
                            class="rounded border border-white/15 px-2 py-1 text-slate-200 hover:bg-white/10"
                          >
                            {isEditing ? "Cerrar" : "Configurar"}
                          </button>
                          <button
                            type="button"
                            disabled={busy}
                            onClick={() => void handleLaunch(w.id)}
                            class="inline-flex items-center gap-1 rounded bg-emerald-600/80 px-2.5 py-1 font-medium text-white hover:bg-emerald-600 disabled:opacity-50"
                          >
                            <LuPlay className="h-3 w-3" /> {isActive ? "Reiniciar" : "Lanzar"}
                          </button>
                          {!isActive && (
                            <button
                              type="button"
                              disabled={busy}
                              onClick={() => void handleDelete(w.id)}
                              title="Eliminar mundo"
                              class="rounded border border-red-500/30 p-1 text-red-300 hover:bg-red-500/20"
                            >
                              <LuTrash2 className="h-3.5 w-3.5" />
                            </button>
                          )}
                        </div>
                      </div>

                      {isEditing && (
                        <div class="border-t border-white/10 pt-2 space-y-2">
                          <label class="block space-y-1">
                            <span class="block text-slate-400">Sistema</span>
                            <select
                              value={editSystem}
                              onChange={(e) => setEditSystem((e.target as HTMLSelectElement).value)}
                              class="w-full rounded border border-white/15 bg-black/40 px-2 py-1 text-white outline-none focus:border-accent"
                            >
                              <option value="">(Sin sistema)</option>
                              {data.availableExtensions.systems.map((s) => (
                                <option key={s.id} value={s.id}>
                                  {s.name} ({s.id})
                                </option>
                              ))}
                            </select>
                          </label>
                          <div class="grid grid-cols-2 gap-1.5">
                            {data.availableExtensions.modules.map((m) => {
                              const compat = isModuleCompatible(m, editSystem || null);
                              return (
                                <label
                                  key={m.id}
                                  class={`flex items-center gap-2 rounded border border-white/10 px-2 py-1 ${
                                    compat ? "bg-black/20" : "bg-amber-950/20 opacity-70"
                                  }`}
                                >
                                  <input
                                    type="checkbox"
                                    checked={editModules.includes(m.id)}
                                    onChange={() => setEditModules((prev) => toggleItem(prev, m.id))}
                                  />
                                  <span class="truncate text-white">{m.name}</span>
                                  {!compat && <span class="ml-auto text-[10px] text-amber-300">incompatible</span>}
                                </label>
                              );
                            })}
                          </div>
                          <div class="flex justify-end">
                            <button
                              type="button"
                              disabled={busy}
                              onClick={() => void handleSaveEdit()}
                              class="rounded bg-accent px-3 py-1 font-medium text-white hover:opacity-90"
                            >
                              Guardar cambios
                            </button>
                          </div>
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>
            </>
          )}
        </div>
      </div>
    </div>
  );
}
