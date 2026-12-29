import { useEffect, useMemo, useState } from "preact/hooks";
import type { Folder, RollTable, RollTableRow } from "@rollforge/protocol";
import { LuFolder, LuListOrdered, LuPlus, LuTrash2, LuX } from "react-icons/lu";
import { rollTableModal } from "../state/ui";
import { documents } from "../state/documents";
import { folders } from "../state/folders";
import { currentUser } from "../state/auth";
import { httpPatchDocument, httpPostDocument } from "../extensions/documentTransport";
import { addToast } from "../state/toasts";

const DEFAULT_ROWS: RollTableRow[] = [
  { min: 1, max: 50, text: "Resultado A" },
  { min: 51, max: 100, text: "Resultado B" },
];

export function RollTableModal() {
  const ctx = rollTableModal.value;
  if (!ctx) return null;
  if (currentUser.value?.role !== "GM") return null;

  const table =
    ctx.mode === "create"
      ? null
      : ((documents.value.get(ctx.tableId) as RollTable | undefined) ?? null);

  if (ctx.mode === "edit" && !table) return null;

  const close = () => {
    rollTableModal.value = null;
  };

  return (
    <div
      class="fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-4 backdrop-blur-sm"
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) close();
      }}
    >
      <RollTableModalInner
        key={`${ctx.mode}:${ctx.mode === "create" ? (ctx.folderId ?? "") : ctx.tableId}`}
        mode={ctx.mode}
        table={table}
        initialFolderId={ctx.mode === "create" ? (ctx.folderId ?? "") : (table?.system?.folder ?? "")}
        onClose={close}
      />
    </div>
  );
}

function RollTableModalInner({
  mode,
  table,
  initialFolderId,
  onClose,
}: {
  mode: "create" | "edit";
  table: RollTable | null;
  initialFolderId: string;
  onClose: () => void;
}) {
  const [name, setName] = useState(mode === "create" ? "Nueva Tabla" : (table?.name ?? ""));
  const [formula, setFormula] = useState(
    mode === "create" ? "1d100" : (table?.system?.formula ?? "1d100"),
  );
  const [folderId, setFolderId] = useState(initialFolderId);
  const [rows, setRows] = useState<RollTableRow[]>(() =>
    mode === "create"
      ? DEFAULT_ROWS.map((r) => ({ ...r }))
      : Array.isArray(table?.system?.rows)
        ? table.system.rows.map((r) => ({ ...r }))
        : [],
  );
  const [busy, setBusy] = useState(false);

  const tableFolders = useMemo(
    () =>
      [...folders.value.values()]
        .filter((f: Folder) => f.system?.scope === "RollTable")
        .sort((a, b) => a.name.localeCompare(b.name)),
    [folders.value],
  );

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose]);

  const updateRow = (idx: number, patch: Partial<RollTableRow>) => {
    setRows((prev) => prev.map((r, i) => (i === idx ? { ...r, ...patch } : r)));
  };

  const removeRow = (idx: number) => {
    setRows((prev) => prev.filter((_, i) => i !== idx));
  };

  const addRow = () => {
    setRows((prev) => {
      const last = prev[prev.length - 1];
      const lastMax = last ? last.max : 0;
      return [...prev, { min: lastMax + 1, max: lastMax + 10, text: "" }];
    });
  };

  const save = async (e?: Event) => {
    e?.preventDefault();
    if (!name.trim() || busy) return;
    setBusy(true);
    try {
      const system = {
        formula: formula.trim() || "1d100",
        folder: folderId || null,
        rows,
      };
      if (mode === "create" || !table) {
        await httpPostDocument({
          id: `table-${crypto.randomUUID().slice(0, 8)}`,
          type: "RollTable",
          name: name.trim(),
          system,
          ownership: { default: "OBSERVER" },
        });
      } else {
        await httpPatchDocument(table.id, { name: name.trim(), system });
      }
      onClose();
    } catch (err) {
      addToast({
        text: err instanceof Error ? err.message : "Error al guardar tabla",
        kind: "error",
      });
    } finally {
      setBusy(false);
    }
  };

  return (
    <div class="rf-modal-surface flex max-h-[85vh] w-full max-w-2xl flex-col overflow-hidden text-xs text-[var(--rf-on-surface)]">
      <div class="rf-stripe-top" />
      <header class="flex items-center justify-between border-b border-[var(--rf-outline-variant)] bg-[var(--rf-surface-low)] px-5 py-3.5">
        <div class="flex items-center gap-2">
          <LuListOrdered className="h-4 w-4 text-[var(--rf-primary)]" aria-hidden="true" />
          <h2 class="rf-display-title text-sm font-bold text-[var(--rf-on-surface)]">
            {mode === "create" ? "Nueva tabla aleatoria" : `Configurar tabla: ${table?.name ?? ""}`}
          </h2>
        </div>
        <button
          type="button"
          onClick={onClose}
          class="rf-icon-btn grid h-7 w-7 place-items-center cursor-pointer"
          title="Cerrar (Esc)"
        >
          <LuX className="h-4 w-4" aria-hidden="true" />
        </button>
      </header>

      <form onSubmit={(e) => void save(e)} class="custom-scroll flex flex-1 flex-col gap-4 overflow-y-auto p-5">
        <div class="grid grid-cols-1 gap-3 sm:grid-cols-[1fr_10rem]">
          <label class="flex flex-col gap-1 text-[11px]">
            <span class="font-semibold text-[var(--rf-on-surface-variant)]">Nombre</span>
            <input
              type="text"
              value={name}
              onInput={(e) => setName(e.currentTarget.value)}
              placeholder="Nombre de la tabla"
              class="rounded-[var(--rf-r-md)] border border-[var(--rf-outline-variant)] bg-[var(--rf-surface-high)] px-3 py-2 text-xs text-[var(--rf-on-surface)] placeholder:text-[var(--rf-on-surface-variant)] outline-none focus:border-[var(--rf-primary)]"
            />
          </label>
          <label class="flex flex-col gap-1 text-[11px]">
            <span class="font-semibold text-[var(--rf-on-surface-variant)]">Fórmula</span>
            <input
              type="text"
              value={formula}
              onInput={(e) => setFormula(e.currentTarget.value)}
              placeholder="1d100"
              class="rounded-[var(--rf-r-md)] border border-[var(--rf-outline-variant)] bg-[var(--rf-surface-high)] px-3 py-2 font-mono text-xs text-[var(--rf-on-surface)] placeholder:text-[var(--rf-on-surface-variant)] outline-none focus:border-[var(--rf-primary)]"
            />
          </label>
        </div>

        <label class="flex flex-col gap-1 text-[11px]">
          <span class="flex items-center gap-1.5 font-semibold text-[var(--rf-on-surface-variant)]">
            <LuFolder className="h-3 w-3 text-[var(--rf-warning)]" aria-hidden="true" />
            Carpeta
          </span>
          <select
            value={folderId}
            onChange={(e) => setFolderId(e.currentTarget.value)}
            class="custom-select rounded-[var(--rf-r-md)] border px-3 py-2 text-xs outline-none focus:border-[var(--rf-primary)]"
          >
            <option value="">Sin carpeta</option>
            {tableFolders.map((f) => (
              <option key={f.id} value={f.id}>
                {f.name}
              </option>
            ))}
          </select>
        </label>

        <div class="flex flex-col gap-2">
          <div class="flex items-center justify-between">
            <span class="text-[11px] font-semibold text-[var(--rf-on-surface-variant)]">
              Resultados ({rows.length})
            </span>
            <button
              type="button"
              onClick={addRow}
              class="inline-flex items-center gap-1 rounded-[var(--rf-r-pill)] bg-[var(--rf-surface-high)] px-3 py-1.5 text-[11px] font-semibold text-[var(--rf-on-surface)] transition-colors hover:bg-[var(--rf-surface-highest)] cursor-pointer"
            >
              <LuPlus className="h-3 w-3" aria-hidden="true" />
              Añadir fila
            </button>
          </div>

          <div class="rounded-[var(--rf-r-md)] border border-[var(--rf-outline-variant)] bg-[var(--rf-surface-low)] p-3">
            {rows.length > 0 ? (
              <div class="space-y-2">
                <div class="grid grid-cols-[4rem_0.75rem_4rem_1fr_1.75rem] items-center gap-1.5 px-0.5 text-[10px] font-bold uppercase tracking-wider text-[var(--rf-on-surface-variant)]">
                  <span>Mín</span>
                  <span />
                  <span>Máx</span>
                  <span>Resultado</span>
                  <span />
                </div>
                <div class="custom-scroll max-h-[42vh] space-y-1.5 overflow-y-auto pr-1">
                  {rows.map((r, idx) => (
                    <div
                      key={idx}
                      class="grid grid-cols-[4rem_0.75rem_4rem_1fr_1.75rem] items-center gap-1.5"
                    >
                      <input
                        type="number"
                        value={r.min}
                        onInput={(e) => updateRow(idx, { min: Number(e.currentTarget.value) })}
                        class="w-full rounded-[var(--rf-r-sm)] border border-[var(--rf-outline-variant)] bg-[var(--rf-surface-high)] px-2 py-1.5 font-mono text-xs text-[var(--rf-on-surface)] outline-none focus:border-[var(--rf-primary)] tabular-nums"
                      />
                      <span class="text-center text-[var(--rf-on-surface-variant)]">-</span>
                      <input
                        type="number"
                        value={r.max}
                        onInput={(e) => updateRow(idx, { max: Number(e.currentTarget.value) })}
                        class="w-full rounded-[var(--rf-r-sm)] border border-[var(--rf-outline-variant)] bg-[var(--rf-surface-high)] px-2 py-1.5 font-mono text-xs text-[var(--rf-on-surface)] outline-none focus:border-[var(--rf-primary)] tabular-nums"
                      />
                      <input
                        type="text"
                        value={r.text}
                        onInput={(e) => updateRow(idx, { text: e.currentTarget.value })}
                        placeholder="Texto del resultado"
                        class="w-full rounded-[var(--rf-r-sm)] border border-[var(--rf-outline-variant)] bg-[var(--rf-surface-high)] px-2.5 py-1.5 text-xs text-[var(--rf-on-surface)] placeholder:text-[var(--rf-on-surface-variant)] outline-none focus:border-[var(--rf-primary)]"
                      />
                      <button
                        type="button"
                        onClick={() => removeRow(idx)}
                        class="rf-icon-btn grid h-7 w-7 place-items-center cursor-pointer hover:text-[var(--rf-error)]"
                        title="Eliminar fila"
                      >
                        <LuTrash2 className="h-3.5 w-3.5" aria-hidden="true" />
                      </button>
                    </div>
                  ))}
                </div>
              </div>
            ) : (
              <p class="py-6 text-center text-[11px] text-[var(--rf-on-surface-variant)]">
                No hay filas configuradas. Pulsa «Añadir fila» para agregar resultados.
              </p>
            )}
          </div>
        </div>
      </form>

      <footer class="flex items-center justify-end gap-2 border-t border-[var(--rf-outline-variant)] bg-[var(--rf-surface-low)] px-5 py-3">
        <button
          type="button"
          onClick={onClose}
          class="rounded-[var(--rf-r-pill)] bg-[var(--rf-surface-high)] px-4 py-1.5 text-xs font-semibold text-[var(--rf-on-surface)] transition-colors hover:bg-[var(--rf-surface-highest)] cursor-pointer"
        >
          Cancelar
        </button>
        <button
          type="button"
          disabled={busy || !name.trim()}
          onClick={() => void save()}
          class="rounded-[var(--rf-r-pill)] bg-[var(--rf-primary)] px-4 py-1.5 text-xs font-bold text-[var(--rf-on-primary)] transition-all hover:brightness-105 cursor-pointer disabled:cursor-not-allowed disabled:opacity-50"
        >
          {busy ? "Guardando..." : "Guardar"}
        </button>
      </footer>
    </div>
  );
}
