import { useEffect, useState } from "preact/hooks";
import type { Folder, RollTable, RollTableRow } from "@rollforge/protocol";
import { listDocumentsByType, fetchDocuments } from "../../state/documents";
import { buildFolderTree, folders, createFolder, upsertFolder, type FolderTreeNode } from "../../state/folders";
import { currentUser } from "../../state/auth";
import { httpDeleteDocument, httpPatchDocument, httpPostDocument } from "../../extensions/documentTransport";
import { sendChatMessage } from "../../net/socket";
import { addToast } from "../../state/toasts";
import { Icon } from "../Icon";

export function RollTablesView() {
  const isGM = currentUser.value?.role === "GM";
  const [editing, setEditing] = useState<RollTable | null>(null);
  const [name, setName] = useState("");
  const [formula, setFormula] = useState("1d100");
  const [folderId, setFolderId] = useState("");
  const [rows, setRows] = useState<RollTableRow[]>([]);
  const [busy, setBusy] = useState(false);
  const [expandedFolders, setExpandedFolders] = useState<Record<string, boolean>>({});

  useEffect(() => {
    void fetchDocuments("RollTable").catch(() => {});
    void fetchDocuments("Folder")
      .then((list) => {
        for (const doc of list) {
          if (doc.type === "Folder") upsertFolder(doc as Folder);
        }
      })
      .catch(() => {});
  }, []);

  const tables = listDocumentsByType<RollTable>("RollTable");
  const tableFolders = [...folders.value.values()].filter(
    (f: Folder) => f.system.scope === "RollTable",
  );

  const openNew = () => {
    setEditing({
      id: "",
      type: "RollTable",
      name: "Nueva Tabla",
      system: { formula: "1d100", rows: [{ min: 1, max: 50, text: "Resultado A" }, { min: 51, max: 100, text: "Resultado B" }] },
      flags: {},
      ownership: { default: "OBSERVER" },
      schemaVersion: 0,
      migrationStatus: "ok",
      _rev: 0,
    });
    setName("Nueva Tabla");
    setFormula("1d100");
    setFolderId("");
    setRows([
      { min: 1, max: 50, text: "Resultado A" },
      { min: 51, max: 100, text: "Resultado B" },
    ]);
  };

  const openEdit = (t: RollTable) => {
    setEditing(t);
    setName(t.name);
    setFormula(t.system?.formula ?? "1d100");
    setFolderId(t.system?.folder ?? "");
    setRows(Array.isArray(t.system?.rows) ? t.system.rows.map((r) => ({ ...r })) : []);
  };

  const save = async () => {
    if (!editing || !name.trim()) return;
    setBusy(true);
    try {
      const system = {
        formula: formula.trim() || "1d100",
        folder: folderId || null,
        rows,
      };
      if (!editing.id) {
        await httpPostDocument({
          id: `table-${crypto.randomUUID().slice(0, 8)}`,
          type: "RollTable",
          name: name.trim(),
          system,
          ownership: { default: "OBSERVER" },
        });
      } else {
        await httpPatchDocument(editing.id, { name: name.trim(), system });
      }
      setEditing(null);
    } catch (err) {
      addToast({ text: err instanceof Error ? err.message : "Error al guardar tabla", kind: "error" });
    } finally {
      setBusy(false);
    }
  };

  const remove = async (id: string) => {
    try {
      await httpDeleteDocument(id);
    } catch (err) {
      addToast({ text: err instanceof Error ? err.message : "Error al eliminar", kind: "error" });
    }
  };

  const tableTree = buildFolderTree(folders.value.values(), tables, "RollTable");

  const toggleFolder = (folderId: string) => {
    setExpandedFolders((prev) => ({ ...prev, [folderId]: !(prev[folderId] ?? false) }));
  };

  const renderTableRow = (t: RollTable) => (
    <div
      key={t.id}
      class="flex items-center justify-between gap-1 rounded border border-white/10 bg-black/20 px-2 py-1.5"
    >
      <div class="min-w-0 flex-1">
        <div class="truncate font-medium text-white">{t.name}</div>
        <div class="text-[10px] text-muted">
          {t.system?.formula ?? "1d100"} · {(t.system?.rows ?? []).length} filas
        </div>
      </div>
      <div class="flex items-center gap-1 text-[10px]">
        <button
          type="button"
          onClick={() => sendChatMessage(`/table ${t.id}`)}
          class="rounded bg-accent px-2 py-1 font-semibold text-white hover:opacity-90"
        >
          Tirar
        </button>
        {isGM && (
          <>
            <button
              type="button"
              onClick={() => openEdit(t)}
              class="rounded border border-white/10 px-1.5 py-1 text-muted hover:text-white"
            >
              Editar
            </button>
            <button
              type="button"
              onClick={() => void remove(t.id)}
              class="rounded border border-red-500/30 px-1.5 py-1 text-red-400"
            >
              ×
            </button>
          </>
        )}
      </div>
    </div>
  );

  const renderFolderNode = (node: FolderTreeNode<RollTable>, depth = 0) => {
    const isExpanded = expandedFolders[node.folder.id] ?? false;
    return (
      <div key={node.folder.id} class="space-y-1">
        <button
          type="button"
          onClick={() => toggleFolder(node.folder.id)}
          style={{ paddingLeft: `${depth * 10 + 6}px` }}
          class="flex w-full items-center gap-1.5 rounded border border-white/5 bg-white/[0.04] py-1.5 pr-2 text-left text-[11px] font-semibold text-[#e7e9ee] hover:bg-white/[0.08]"
        >
          <Icon
            icon={isExpanded ? "nf-fa-chevron_down" : "nf-fa-chevron_right"}
            class="shrink-0 text-[9px] text-muted"
          />
          <span class="min-w-0 flex-1 truncate">{node.folder.name}</span>
          <span class="shrink-0 rounded bg-black/30 px-1.5 py-0.5 font-mono text-[10px] font-normal text-muted">
            {node.totalCount}
          </span>
        </button>
        {isExpanded && (
          <div class="space-y-1 pl-2">
            {node.children.map((child) => renderFolderNode(child, depth + 1))}
            {node.docs.map(renderTableRow)}
          </div>
        )}
      </div>
    );
  };

  return (
    <div class="flex h-full flex-col gap-2 p-2.5 text-xs text-[#e7e9ee]">
      <div class="flex items-center justify-between gap-1.5">
        <span class="text-[11px] font-semibold uppercase tracking-wider text-muted">Tablas Aleatorias</span>
        {isGM && (
          <div class="flex items-center gap-1">
            <button
              type="button"
              onClick={() => createFolder("RollTable")}
              class="rounded border border-white/15 bg-white/5 px-2 py-1 text-[11px] hover:bg-white/10"
            >
              +Carpeta
            </button>
            <button
              type="button"
              onClick={openNew}
              class="rounded bg-accent px-2.5 py-1 text-[11px] font-semibold text-white hover:opacity-90"
            >
              + Tabla
            </button>
          </div>
        )}
      </div>

      <div class="flex-1 space-y-1.5 overflow-y-auto">
        {tableTree.roots.map((node) => renderFolderNode(node, 0))}
        {tableTree.unfiled.map(renderTableRow)}
        {tables.length === 0 && (
          <p class="py-6 text-center text-muted">No hay tablas aleatorias.</p>
        )}
      </div>

      {editing && (
        <div class="rounded border border-accent/40 bg-[#14171d] p-2.5 space-y-2">
          <div class="flex gap-1.5">
            <input
              type="text"
              value={name}
              onInput={(e) => setName(e.currentTarget.value)}
              placeholder="Nombre"
              class="flex-1 rounded border border-white/10 bg-black/30 px-2 py-1 text-xs text-white"
            />
            <input
              type="text"
              value={formula}
              onInput={(e) => setFormula(e.currentTarget.value)}
              placeholder="1d100"
              class="w-20 rounded border border-white/10 bg-black/30 px-2 py-1 text-xs text-white font-mono"
            />
          </div>
          {tableFolders.length > 0 && (
            <select
              value={folderId}
              onChange={(e) => setFolderId(e.currentTarget.value)}
              class="w-full rounded border border-white/10 bg-black/30 px-2 py-1 text-xs text-white"
            >
              <option value="">Sin carpeta</option>
              {tableFolders.map((f) => (
                <option key={f.id} value={f.id}>{f.name}</option>
              ))}
            </select>
          )}
          <div class="max-h-36 space-y-1 overflow-y-auto">
            {rows.map((r, idx) => (
              <div key={idx} class="flex items-center gap-1">
                <input
                  type="number"
                  value={r.min}
                  onInput={(e) => {
                    const next = [...rows];
                    next[idx] = { ...r, min: Number(e.currentTarget.value) };
                    setRows(next);
                  }}
                  class="w-12 rounded border border-white/10 bg-black/30 px-1.5 py-0.5 text-white"
                />
                <span class="text-muted">-</span>
                <input
                  type="number"
                  value={r.max}
                  onInput={(e) => {
                    const next = [...rows];
                    next[idx] = { ...r, max: Number(e.currentTarget.value) };
                    setRows(next);
                  }}
                  class="w-12 rounded border border-white/10 bg-black/30 px-1.5 py-0.5 text-white"
                />
                <input
                  type="text"
                  value={r.text}
                  onInput={(e) => {
                    const next = [...rows];
                    next[idx] = { ...r, text: e.currentTarget.value };
                    setRows(next);
                  }}
                  placeholder="Resultado"
                  class="flex-1 rounded border border-white/10 bg-black/30 px-1.5 py-0.5 text-white"
                />
                <button
                  type="button"
                  onClick={() => setRows(rows.filter((_, i) => i !== idx))}
                  class="text-red-400 px-1"
                >
                  ×
                </button>
              </div>
            ))}
          </div>
          <button
            type="button"
            onClick={() => {
              const lastMax = rows.length > 0 ? rows[rows.length - 1]!.max : 0;
              setRows([...rows, { min: lastMax + 1, max: lastMax + 10, text: "" }]);
            }}
            class="w-full rounded border border-white/10 bg-white/5 py-1 text-[11px] hover:bg-white/10"
          >
            + Añadir fila
          </button>
          <div class="flex justify-end gap-1.5">
            <button type="button" onClick={() => setEditing(null)} class="rounded border border-white/15 px-2.5 py-1">
              Cancelar
            </button>
            <button
              type="button"
              disabled={busy}
              onClick={() => void save()}
              class="rounded bg-accent px-2.5 py-1 font-semibold text-white"
            >
              Guardar
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
