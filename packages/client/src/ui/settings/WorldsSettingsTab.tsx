import { useEffect, useState } from "preact/hooks";
import { FaDownload, FaUpload } from "react-icons/fa6";
import { LuPlay, LuPlus, LuTrash2 } from "react-icons/lu";
import { addToast } from "../../state/toasts";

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

export function WorldsSettingsTab() {
  const [data, setData] = useState<WorldsResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [importing, setImporting] = useState(false);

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
      addToast({
        text: `Error cargando mundos: ${err instanceof Error ? err.message : String(err)}`,
        kind: "error",
      });
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    void load();
  }, []);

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
      addToast({
        text: err instanceof Error ? err.message : "Error al importar mundo",
        kind: "error",
      });
    } finally {
      setImporting(false);
    }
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
      addToast({
        text: err instanceof Error ? err.message : "Error creando mundo",
        kind: "error",
      });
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
      addToast({
        text: "Configuración guardada (lanza o reinicia el mundo para aplicar)",
        kind: "info",
      });
    } catch (err) {
      addToast({
        text: err instanceof Error ? err.message : "Error guardando mundo",
        kind: "error",
      });
    } finally {
      setBusy(false);
    }
  };

  const handleDelete = async (worldId: string) => {
    if (
      busy ||
      !window.confirm(`¿Eliminar el mundo "${worldId}"? Esta acción no se puede deshacer.`)
    ) {
      return;
    }
    setBusy(true);
    try {
      const res = await fetch(`/api/worlds/${encodeURIComponent(worldId)}`, {
        method: "DELETE",
        credentials: "include",
      });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      await load();
    } catch (err) {
      addToast({
        text: err instanceof Error ? err.message : "Error eliminando mundo",
        kind: "error",
      });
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
      addToast({
        text: err instanceof Error ? err.message : "Error lanzando mundo",
        kind: "error",
      });
      setBusy(false);
    }
  };

  const toggleItem = (list: string[], id: string): string[] =>
    list.includes(id) ? list.filter((x) => x !== id) : [...list, id];

  return (
    <div class="space-y-6">
      {/* Backup Export / Import */}
      <section class="space-y-2.5">
        <h3 class="text-xs font-bold uppercase tracking-wider text-[var(--rf-on-surface-variant)]">
          Respaldo del mundo activo (.tar.gz)
        </h3>
        <div class="flex flex-col gap-3 rounded-[var(--rf-r-lg)] bg-[var(--rf-surface-high)] p-4 sm:flex-row sm:items-center sm:justify-between">
          <div class="space-y-0.5">
            <div class="text-xs font-bold text-[var(--rf-on-surface)]">
              Exportar o restaurar copia de seguridad
            </div>
            <p class="text-[11px] text-[var(--rf-on-surface-variant)]">
              Descarga un paquete `.tar.gz` con la base de datos y assets del mundo actual, o restaura un respaldo previo.
            </p>
          </div>
          <div class="flex flex-wrap items-center gap-2 shrink-0">
            <a
              href="/api/world/export"
              download="rollforge-world.tar.gz"
              class="inline-flex items-center gap-1.5 rounded-[var(--rf-r-pill)] bg-[var(--rf-primary)] px-3.5 py-2 text-xs font-bold text-[var(--rf-on-primary)] hover:brightness-105"
            >
              <FaDownload className="h-3 w-3" aria-hidden="true" />
              <span>Exportar mundo</span>
            </a>
            <label class="inline-flex cursor-pointer items-center gap-1.5 rounded-[var(--rf-r-pill)] bg-[var(--rf-secondary-container)] px-3.5 py-2 text-xs font-bold text-[var(--rf-on-secondary-container)] hover:brightness-105">
              <FaUpload className="h-3 w-3" aria-hidden="true" />
              <span>{importing ? "Importando…" : "Importar respaldo"}</span>
              <input
                type="file"
                accept=".tar.gz,.tgz,application/gzip"
                class="hidden"
                disabled={importing}
                onChange={(e) => void handleImportWorld(e)}
              />
            </label>
          </div>
        </div>
      </section>

      {/* Worlds & Systems list */}
      <section class="space-y-3">
        <div class="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h3 class="text-xs font-bold uppercase tracking-wider text-[var(--rf-on-surface-variant)]">
              Mundos y sistemas instalados
            </h3>
            {data && (
              <p class="mt-0.5 text-[11px] text-[var(--rf-on-surface-variant)]">
                Mundo activo:{" "}
                <strong class="font-bold text-[var(--rf-on-surface)]">{data.activeWorldId}</strong>
              </p>
            )}
          </div>
          {!loading && data && (
            <button
              type="button"
              onClick={() => setCreating((v) => !v)}
              class="inline-flex items-center gap-1.5 rounded-[var(--rf-r-pill)] bg-[var(--rf-primary)] px-3.5 py-2 text-xs font-bold text-[var(--rf-on-primary)] hover:brightness-105 cursor-pointer"
            >
              <LuPlus className="h-3.5 w-3.5" aria-hidden="true" />
              <span>{creating ? "Cancelar" : "Nuevo mundo"}</span>
            </button>
          )}
        </div>

        {loading && (
          <p class="py-6 text-center text-xs text-[var(--rf-on-surface-variant)]">
            Cargando mundos…
          </p>
        )}

        {!loading && data && (
          <>
            {creating && (
              <form
                onSubmit={(e) => void handleCreate(e)}
                class="space-y-4 rounded-[var(--rf-r-lg)] bg-[var(--rf-surface-high)] p-5 ring-1 ring-[var(--rf-primary)]/35"
              >
                <div class="text-xs font-bold text-[var(--rf-on-surface)]">Crear nuevo mundo</div>
                <div class="grid grid-cols-1 gap-3 sm:grid-cols-2">
                  <label class="space-y-1">
                    <span class="block text-[11px] font-semibold text-[var(--rf-on-surface-variant)]">
                      ID (slug)
                    </span>
                    <input
                      type="text"
                      required
                      pattern="[a-zA-Z0-9_-]+"
                      placeholder="night-city"
                      value={newId}
                      onInput={(e) => setNewId((e.currentTarget as HTMLInputElement).value)}
                      class="w-full rounded-[var(--rf-r-sm)] border border-[var(--rf-outline-variant)] bg-[var(--rf-surface-low)] px-3 py-2 text-xs text-[var(--rf-on-surface)] outline-none focus:border-[var(--rf-primary)]"
                    />
                  </label>
                  <label class="space-y-1">
                    <span class="block text-[11px] font-semibold text-[var(--rf-on-surface-variant)]">
                      Título
                    </span>
                    <input
                      type="text"
                      placeholder="Night City Campaign"
                      value={newTitle}
                      onInput={(e) => setNewTitle((e.currentTarget as HTMLInputElement).value)}
                      class="w-full rounded-[var(--rf-r-sm)] border border-[var(--rf-outline-variant)] bg-[var(--rf-surface-low)] px-3 py-2 text-xs text-[var(--rf-on-surface)] outline-none focus:border-[var(--rf-primary)]"
                    />
                  </label>
                </div>

                <label class="block space-y-1">
                  <span class="block text-[11px] font-semibold text-[var(--rf-on-surface-variant)]">
                    Sistema de juego
                  </span>
                  <select
                    value={newSystem}
                    onChange={(e) => setNewSystem((e.currentTarget as HTMLSelectElement).value)}
                    class="custom-select w-full rounded-[var(--rf-r-sm)] border border-[var(--rf-outline-variant)] px-3 py-2 text-xs outline-none focus:border-[var(--rf-primary)]"
                  >
                    <option value="">(Sin sistema — solo módulos base)</option>
                    {data.availableExtensions.systems.map((s) => (
                      <option key={s.id} value={s.id}>
                        {s.name} ({s.id} v{s.version})
                      </option>
                    ))}
                  </select>
                </label>

                {data.availableExtensions.modules.length > 0 && (
                  <div class="space-y-1.5">
                    <span class="block text-[11px] font-semibold text-[var(--rf-on-surface-variant)]">
                      Módulos activos
                    </span>
                    <div class="grid grid-cols-1 gap-2 sm:grid-cols-2">
                      {data.availableExtensions.modules.map((m) => {
                        const compat = isModuleCompatible(m, newSystem || null);
                        return (
                          <label
                            key={m.id}
                            class={`flex items-center gap-2.5 rounded-[var(--rf-r-sm)] border border-[var(--rf-outline-variant)] px-3 py-2 text-xs cursor-pointer ${
                              compat
                                ? "bg-[var(--rf-surface-low)]"
                                : "bg-[color-mix(in_srgb,var(--rf-warning)_12%,var(--rf-surface-low))] opacity-80"
                            }`}
                          >
                            <input
                              type="checkbox"
                              checked={newModules.includes(m.id)}
                              onChange={() => setNewModules((prev) => toggleItem(prev, m.id))}
                              class="accent-[var(--rf-primary)]"
                            />
                            <span class="truncate font-medium text-[var(--rf-on-surface)]">
                              {m.name}
                            </span>
                            {!compat && (
                              <span class="ml-auto text-[10px] font-bold text-[var(--rf-warning)]">
                                incompatible
                              </span>
                            )}
                          </label>
                        );
                      })}
                    </div>
                  </div>
                )}

                <div class="flex justify-end gap-2 pt-1">
                  <button
                    type="button"
                    onClick={() => setCreating(false)}
                    class="rounded-[var(--rf-r-pill)] bg-[var(--rf-surface-low)] px-4 py-2 text-xs font-bold text-[var(--rf-on-surface-variant)] hover:text-[var(--rf-on-surface)] cursor-pointer"
                  >
                    Cancelar
                  </button>
                  <button
                    type="submit"
                    disabled={busy}
                    class="rounded-[var(--rf-r-pill)] bg-[var(--rf-primary)] px-4 py-2 text-xs font-bold text-[var(--rf-on-primary)] hover:brightness-105 disabled:opacity-45 cursor-pointer"
                  >
                    Crear mundo
                  </button>
                </div>
              </form>
            )}

            <div class="space-y-2.5">
              {data.worlds.map((w) => {
                const isActive = w.id === data.activeWorldId;
                const isEditing = editingWorldId === w.id;
                return (
                  <div
                    key={w.id}
                    class="space-y-3 rounded-[var(--rf-r-lg)] bg-[var(--rf-surface-high)] p-4"
                  >
                    <div class="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
                      <div class="min-w-0 space-y-1">
                        <div class="flex flex-wrap items-center gap-2">
                          <strong class="text-sm font-bold text-[var(--rf-on-surface)]">
                            {w.title}
                          </strong>
                          <span class="font-mono text-[11px] text-[var(--rf-on-surface-variant)]">
                            ({w.id})
                          </span>
                          {isActive && (
                            <span class="rounded-[var(--rf-r-pill)] bg-[color-mix(in_srgb,var(--rf-success)_18%,transparent)] px-2.5 py-0.5 text-[10px] font-bold text-[var(--rf-success)]">
                              Activo
                            </span>
                          )}
                        </div>
                        <div class="text-[11px] text-[var(--rf-on-surface-variant)]">
                          Sistema:{" "}
                          <span class="font-semibold text-[var(--rf-on-surface)]">
                            {w.system ?? "Ninguno"}
                          </span>{" "}
                          · Módulos:{" "}
                          <span class="font-semibold text-[var(--rf-on-surface)]">
                            {w.modules.length}
                          </span>
                        </div>
                      </div>

                      <div class="flex flex-wrap items-center gap-1.5 shrink-0">
                        <button
                          type="button"
                          onClick={() => (isEditing ? setEditingWorldId(null) : startEdit(w))}
                          class="rounded-[var(--rf-r-pill)] bg-[var(--rf-surface-low)] px-3 py-1.5 text-xs font-bold text-[var(--rf-on-surface)] hover:bg-[var(--rf-surface-highest)] cursor-pointer"
                        >
                          {isEditing ? "Cerrar" : "Configurar"}
                        </button>
                        <button
                          type="button"
                          disabled={busy}
                          onClick={() => void handleLaunch(w.id)}
                          class="inline-flex items-center gap-1.5 rounded-[var(--rf-r-pill)] bg-[var(--rf-secondary-container)] px-3.5 py-1.5 text-xs font-bold text-[var(--rf-on-secondary-container)] hover:brightness-105 disabled:opacity-45 cursor-pointer"
                        >
                          <LuPlay className="h-3.5 w-3.5" aria-hidden="true" />
                          <span>{isActive ? "Reiniciar" : "Lanzar"}</span>
                        </button>
                        {!isActive && (
                          <button
                            type="button"
                            disabled={busy}
                            onClick={() => void handleDelete(w.id)}
                            title="Eliminar mundo"
                            class="grid h-8 w-8 place-items-center rounded-[var(--rf-r-pill)] bg-[var(--rf-error-container)] text-[var(--rf-on-error-container)] hover:brightness-105 disabled:opacity-45 cursor-pointer"
                          >
                            <LuTrash2 className="h-3.5 w-3.5" aria-hidden="true" />
                          </button>
                        )}
                      </div>
                    </div>

                    {isEditing && (
                      <div class="space-y-3 border-t border-[var(--rf-outline-variant)] pt-3">
                        <label class="block space-y-1">
                          <span class="block text-[11px] font-semibold text-[var(--rf-on-surface-variant)]">
                            Sistema de juego
                          </span>
                          <select
                            value={editSystem}
                            onChange={(e) =>
                              setEditSystem((e.currentTarget as HTMLSelectElement).value)
                            }
                            class="custom-select w-full rounded-[var(--rf-r-sm)] border border-[var(--rf-outline-variant)] px-3 py-2 text-xs outline-none focus:border-[var(--rf-primary)]"
                          >
                            <option value="">(Sin sistema)</option>
                            {data.availableExtensions.systems.map((s) => (
                              <option key={s.id} value={s.id}>
                                {s.name} ({s.id})
                              </option>
                            ))}
                          </select>
                        </label>

                        {data.availableExtensions.modules.length > 0 && (
                          <div class="grid grid-cols-1 gap-2 sm:grid-cols-2">
                            {data.availableExtensions.modules.map((m) => {
                              const compat = isModuleCompatible(m, editSystem || null);
                              return (
                                <label
                                  key={m.id}
                                  class={`flex items-center gap-2.5 rounded-[var(--rf-r-sm)] border border-[var(--rf-outline-variant)] px-3 py-2 text-xs cursor-pointer ${
                                    compat
                                      ? "bg-[var(--rf-surface-low)]"
                                      : "bg-[color-mix(in_srgb,var(--rf-warning)_12%,var(--rf-surface-low))] opacity-80"
                                  }`}
                                >
                                  <input
                                    type="checkbox"
                                    checked={editModules.includes(m.id)}
                                    onChange={() =>
                                      setEditModules((prev) => toggleItem(prev, m.id))
                                    }
                                    class="accent-[var(--rf-primary)]"
                                  />
                                  <span class="truncate font-medium text-[var(--rf-on-surface)]">
                                    {m.name}
                                  </span>
                                  {!compat && (
                                    <span class="ml-auto text-[10px] font-bold text-[var(--rf-warning)]">
                                      incompatible
                                    </span>
                                  )}
                                </label>
                              );
                            })}
                          </div>
                        )}

                        <div class="flex justify-end">
                          <button
                            type="button"
                            disabled={busy}
                            onClick={() => void handleSaveEdit()}
                            class="rounded-[var(--rf-r-pill)] bg-[var(--rf-primary)] px-4 py-2 text-xs font-bold text-[var(--rf-on-primary)] hover:brightness-105 disabled:opacity-45 cursor-pointer"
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
      </section>
    </div>
  );
}
