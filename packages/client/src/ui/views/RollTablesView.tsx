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
    </div>
  );
}
