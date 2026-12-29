import { useEffect, useState } from "preact/hooks";
import type { Folder, RollTable } from "@rollforge/protocol";
import { listDocumentsByType, fetchDocuments } from "../../state/documents";
import { buildFolderTree, folders, createFolder, upsertFolder, type FolderTreeNode } from "../../state/folders";
import { currentUser } from "../../state/auth";
import { rollTableModal } from "../../state/ui";
import { httpDeleteDocument } from "../../extensions/documentTransport";
import { sendChatMessage } from "../../net/socket";
import { addToast } from "../../state/toasts";
import { Icon } from "../Icon";

export function RollTablesView() {
  const isGM = currentUser.value?.role === "GM";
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

  const openNew = () => {
    rollTableModal.value = { mode: "create" };
  };

  const openEdit = (t: RollTable) => {
    rollTableModal.value = { mode: "edit", tableId: t.id };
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
      class="rf-tonal-card flex items-center justify-between gap-2 px-2.5 py-2"
    >
      <div class="min-w-0 flex-1">
        <div class="truncate font-bold text-[var(--rf-on-surface)]">{t.name}</div>
        <div class="text-[10px] text-[var(--rf-on-surface-variant)]">
          <span class="font-mono">{t.system?.formula ?? "1d100"}</span> ·{" "}
          {(t.system?.rows ?? []).length} filas
        </div>
      </div>
      <div class="flex shrink-0 items-center gap-1 text-[10px]">
        <button
          type="button"
          onClick={() => sendChatMessage(`/table ${t.id}`)}
          class="rounded-[var(--rf-r-pill)] bg-[var(--rf-primary)] px-2.5 py-1 font-bold text-[var(--rf-on-primary)] transition-all hover:brightness-105 cursor-pointer"
        >
          Tirar
        </button>
        {isGM && (
          <>
            <button
              type="button"
              onClick={() => openEdit(t)}
              class="rounded-[var(--rf-r-pill)] bg-[var(--rf-surface-low)] px-2.5 py-1 font-semibold text-[var(--rf-on-surface)] transition-colors hover:bg-[var(--rf-surface-highest)] cursor-pointer"
            >
              Editar
            </button>
            <button
              type="button"
              onClick={() => void remove(t.id)}
              class="rf-icon-btn grid h-6 w-6 place-items-center cursor-pointer hover:text-[var(--rf-error)]"
              title="Eliminar tabla"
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
      <div key={node.folder.id} class="space-y-1.5">
        <button
          type="button"
          onClick={() => toggleFolder(node.folder.id)}
          style={{ paddingLeft: `${depth * 10 + 10}px` }}
          class="flex w-full items-center gap-1.5 rounded-[var(--rf-r-md)] bg-[var(--rf-surface-low)] py-1.5 pr-2.5 text-left text-[11px] font-bold text-[var(--rf-on-surface)] transition-colors hover:bg-[var(--rf-surface-high)] cursor-pointer"
        >
          <Icon
            icon={isExpanded ? "nf-fa-chevron_down" : "nf-fa-chevron_right"}
            class="shrink-0 text-[9px] text-[var(--rf-on-surface-variant)]"
          />
          <span class="min-w-0 flex-1 truncate">{node.folder.name}</span>
          <span class="shrink-0 rounded-[var(--rf-r-pill)] bg-[var(--rf-surface-container)] px-2 py-0.5 font-mono text-[10px] font-semibold text-[var(--rf-on-surface-variant)] tabular-nums">
            {node.totalCount}
          </span>
        </button>
        {isExpanded && (
          <div class="space-y-1.5 pl-2">
            {node.children.map((child) => renderFolderNode(child, depth + 1))}
            {node.docs.map(renderTableRow)}
          </div>
        )}
      </div>
    );
  };

  return (
    <div class="flex h-full flex-col gap-2.5 px-3 pb-3 pt-1 text-xs text-[var(--rf-on-surface)]">
      <div class="flex items-center justify-between gap-1.5 px-0.5">
        <span class="text-[10.5px] font-bold uppercase tracking-wider text-[var(--rf-on-surface-variant)]">
          Tablas Aleatorias
        </span>
        {isGM && (
          <div class="flex items-center gap-1.5">
            <button
              type="button"
              onClick={() => createFolder("RollTable")}
              class="rounded-[var(--rf-r-pill)] bg-[var(--rf-surface-high)] px-2.5 py-1 text-[11px] font-semibold text-[var(--rf-on-surface)] transition-colors hover:bg-[var(--rf-surface-highest)] cursor-pointer"
            >
              + Carpeta
            </button>
            <button
              type="button"
              onClick={openNew}
              class="rounded-[var(--rf-r-pill)] bg-[var(--rf-primary)] px-3 py-1 text-[11px] font-bold text-[var(--rf-on-primary)] transition-all hover:brightness-105 cursor-pointer"
            >
              + Tabla
            </button>
          </div>
        )}
      </div>

      <div class="custom-scroll flex-1 space-y-1.5 overflow-y-auto pr-0.5">
        {tableTree.roots.map((node) => renderFolderNode(node, 0))}
        {tableTree.unfiled.map(renderTableRow)}
        {tables.length === 0 && (
          <div class="rf-tonal-card p-6 text-center text-[11px] text-[var(--rf-on-surface-variant)]">
            No hay tablas aleatorias.
          </div>
        )}
      </div>
    </div>
  );
}
