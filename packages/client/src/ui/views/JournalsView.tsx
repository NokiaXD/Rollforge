import { useEffect, useMemo, useState } from "preact/hooks";
import type { Journal } from "@rollforge/protocol";
import {
  LuChevronDown,
  LuChevronRight,
  LuCopy,
  LuEye,
  LuFolder,
  LuFolderPlus,
  LuGlobe,
  LuLock,
  LuPen,
  LuPlus,
  LuShield,
  LuTrash2,
} from "react-icons/lu";
import { listDocumentsByType, fetchDocuments } from "../../state/documents";
import { buildFolderTree, createFolder, folders, type FolderTreeNode } from "../../state/folders";
import { currentUser } from "../../state/auth";
import { httpDeleteDocument, httpPostDocument } from "../../extensions/documentTransport";
import {
  folderDeleteConfirm,
  folderFormModal,
  journalModal,
  journalShareModal,
  openContextMenu,
  openOwnershipModal,
  type ContextMenuItem,
} from "../../state/ui";
import { addToast } from "../../state/toasts";
import { isImageUrl } from "../sceneFormUtils";

function isVisibleToPlayers(j: Journal): boolean {
  const def = j.ownership?.default;
  return def === "LIMITED" || def === "OBSERVER" || def === "OWNER";
}

export function JournalsView() {
  const isGM = currentUser.value?.role === "GM";
  const [search, setSearch] = useState("");
  const [collapsed, setCollapsed] = useState<Set<string>>(new Set());

  useEffect(() => {
    void fetchDocuments("Journal").catch(() => {});
  }, []);

  const allJournals = listDocumentsByType<Journal>("Journal");
  const query = search.trim().toLowerCase();
  const filtered = useMemo(() => {
    if (!query) return allJournals;
    return allJournals.filter((j) => {
      if (j.name.toLowerCase().includes(query)) return true;
      const body = typeof j.system?.content === "string" ? j.system.content.toLowerCase() : "";
      return body.includes(query);
    });
  }, [allJournals, query]);

  const tree = useMemo(
    () => buildFolderTree<Journal>(folders.value.values(), filtered, "Journal"),
    [folders.value, filtered],
  );

  const toggleFolder = (folderId: string) => {
    setCollapsed((prev) => {
      const next = new Set(prev);
      if (next.has(folderId)) next.delete(folderId);
      else next.add(folderId);
      return next;
    });
  };

  const duplicate = async (journal: Journal) => {
    try {
      const newId = `journal-${crypto.randomUUID().slice(0, 8)}`;
      const cleanImg = (journal.img || journal.system?.img || "").trim();
      await httpPostDocument({
        id: newId,
        type: "Journal",
        name: `${journal.name} (copia)`,
        ...(cleanImg ? { img: cleanImg } : {}),
        system: {
          content: journal.system?.content ?? "",
          folder: journal.system?.folder ?? null,
          ...(cleanImg ? { img: cleanImg } : {}),
        },
        ownership: { default: "NONE" },
      });
      addToast({ text: `Diario duplicado: ${journal.name} (copia)`, kind: "info" });
    } catch (err) {
      addToast({ text: err instanceof Error ? err.message : "Error al duplicar", kind: "error" });
    }
  };

  const remove = async (journal: Journal) => {
    if (!window.confirm(`¿Eliminar el diario "${journal.name}"?`)) return;
    try {
      await httpDeleteDocument(journal.id);
      const modal = journalModal.value;
      if (modal && modal.mode !== "create" && modal.journalId === journal.id) {
        journalModal.value = null;
      }
    } catch (err) {
      addToast({ text: err instanceof Error ? err.message : "Error al eliminar", kind: "error" });
    }
  };

  const folderContextItems = (folderId: string): ContextMenuItem[] => [
    {
      label: "Nuevo diario aquí",
      onClick: () => {
        journalModal.value = { mode: "create", folderId };
      },
    },
    {
      label: "Nueva subcarpeta",
      onClick: () => createFolder("Journal", folderId),
    },
    { divider: true },
    {
      label: "Renombrar",
      onClick: () => {
        folderFormModal.value = { folderId };
      },
    },
    {
      label: "Eliminar carpeta",
      danger: true,
      onClick: () => {
        folderDeleteConfirm.value = folderId;
      },
    },
  ];

  const journalContextItems = (journal: Journal): ContextMenuItem[] => [
    {
      label: "Abrir",
      onClick: () => {
        journalModal.value = { mode: "view", journalId: journal.id };
      },
    },
    {
      label: "Editar",
      onClick: () => {
        journalModal.value = { mode: "edit", journalId: journal.id };
      },
    },
    {
      label: "Mostrar a jugadores…",
      onClick: () => {
        journalShareModal.value = { journalId: journal.id };
      },
    },
    { divider: true },
    {
      label: "Duplicar",
      onClick: () => void duplicate(journal),
    },
    {
      label: "Permisos",
      onClick: () => openOwnershipModal({ kind: "document", documentId: journal.id }),
    },
    { divider: true },
    {
      label: "Eliminar",
      danger: true,
      onClick: () => void remove(journal),
    },
  ];

  const renderFolder = (node: FolderTreeNode<Journal>, depth = 0) => {
    const isCollapsed = collapsed.has(node.folder.id) && !query;
    return (
      <div key={node.folder.id} class={depth > 0 ? "pl-3" : ""}>
        <div
          class="flex items-center gap-1 rounded-[var(--rf-r-md)] bg-[var(--rf-surface-low)] px-2 py-1.5 transition-colors hover:bg-[var(--rf-surface-high)]"
          onContextMenu={(e) => {
            if (!isGM) return;
            openContextMenu(e, folderContextItems(node.folder.id));
          }}
        >
          <button
            type="button"
            onClick={() => toggleFolder(node.folder.id)}
            class="flex flex-1 items-center gap-1.5 truncate text-left text-[11px] font-bold text-[var(--rf-on-surface)] cursor-pointer"
          >
            {isCollapsed ? (
              <LuChevronRight className="h-3 w-3 shrink-0 text-[var(--rf-on-surface-variant)]" aria-hidden="true" />
            ) : (
              <LuChevronDown className="h-3 w-3 shrink-0 text-[var(--rf-on-surface-variant)]" aria-hidden="true" />
            )}
            <LuFolder className="h-3.5 w-3.5 shrink-0 text-[var(--rf-warning)]" aria-hidden="true" />
            <span class="truncate">{node.folder.name}</span>
            <span class="ml-auto rounded-[var(--rf-r-pill)] bg-[var(--rf-surface-container)] px-2 py-0.5 font-mono text-[10px] font-semibold text-[var(--rf-on-surface-variant)] tabular-nums">
              {node.totalCount}
            </span>
          </button>
        </div>

        {!isCollapsed && (
          <div class="mt-1.5 space-y-1.5 pl-2 border-l border-[var(--rf-outline-variant)] ml-2.5">
            {node.children.map((child) => renderFolder(child, depth + 1))}
            {node.docs.map((j) => (
              <JournalRow
                key={j.id}
                journal={j}
                isGM={isGM}
                onView={() => {
                  journalModal.value = { mode: "view", journalId: j.id };
                }}
                onEdit={() => {
                  journalModal.value = { mode: "edit", journalId: j.id };
                }}
                onShow={() => {
                  journalShareModal.value = { journalId: j.id };
                }}
                onDuplicate={() => void duplicate(j)}
                onDelete={() => void remove(j)}
                onContextMenu={(e) => {
                  if (!isGM) return;
                  openContextMenu(e, journalContextItems(j));
                }}
              />
            ))}
            {node.children.length === 0 && node.docs.length === 0 && (
              <p class="py-1 pl-2 text-[10px] italic text-[var(--rf-on-surface-variant)] opacity-75">
                Carpeta vacía.
              </p>
            )}
          </div>
        )}
      </div>
    );
  };

  const hasAny = tree.roots.length > 0 || tree.unfiled.length > 0;

  return (
    <div
      class="flex h-full flex-col gap-2.5 px-3 pb-3 pt-1 text-xs text-[var(--rf-on-surface)]"
      onContextMenu={(e) => {
        if (!isGM || e.target !== e.currentTarget) return;
        openContextMenu(e, [
          { label: "Nuevo diario", onClick: () => (journalModal.value = { mode: "create" }) },
          { label: "Nueva carpeta", onClick: () => createFolder("Journal") },
        ]);
      }}
    >
      <div class="flex items-center gap-1.5">
        <input
          type="text"
          value={search}
          onInput={(e) => setSearch((e.target as HTMLInputElement).value)}
          placeholder="Buscar por título o texto..."
          class="flex-1 min-w-0 rounded-[var(--rf-r-pill)] border border-[var(--rf-outline-variant)] bg-[var(--rf-surface-high)] px-3 py-1.5 text-xs text-[var(--rf-on-surface)] placeholder:text-[var(--rf-on-surface-variant)] focus:border-[var(--rf-primary)] focus:outline-none"
        />
        {isGM && (
          <>
            <button
              type="button"
              onClick={() => createFolder("Journal")}
              class="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-[var(--rf-r-pill)] bg-[var(--rf-surface-high)] text-[var(--rf-on-surface)] transition-colors hover:bg-[var(--rf-surface-highest)] cursor-pointer"
              title="Nueva carpeta"
            >
              <LuFolderPlus className="h-3.5 w-3.5" aria-hidden="true" />
            </button>
            <button
              type="button"
              onClick={() => {
                journalModal.value = { mode: "create" };
              }}
              class="inline-flex h-8 shrink-0 items-center gap-1 rounded-[var(--rf-r-pill)] bg-[var(--rf-primary)] px-3 text-[11px] font-bold text-[var(--rf-on-primary)] transition-all hover:brightness-105 cursor-pointer"
            >
              <LuPlus className="h-3.5 w-3.5" aria-hidden="true" />
              Diario
            </button>
          </>
        )}
      </div>

      <div class="custom-scroll flex-1 space-y-2 overflow-y-auto pr-0.5">
        {tree.roots.map((node) => renderFolder(node))}

        {tree.unfiled.length > 0 && (
          <div class="space-y-1.5">
            {tree.roots.length > 0 && (
              <div class="px-1 pt-1 text-[10px] font-bold uppercase tracking-wider text-[var(--rf-on-surface-variant)] opacity-80">
                Sin carpeta
              </div>
            )}
            {tree.unfiled.map((j) => (
              <JournalRow
                key={j.id}
                journal={j}
                isGM={isGM}
                onView={() => {
                  journalModal.value = { mode: "view", journalId: j.id };
                }}
                onEdit={() => {
                  journalModal.value = { mode: "edit", journalId: j.id };
                }}
                onShow={() => {
                  journalShareModal.value = { journalId: j.id };
                }}
                onDuplicate={() => void duplicate(j)}
                onDelete={() => void remove(j)}
                onContextMenu={(e) => {
                  if (!isGM) return;
                  openContextMenu(e, journalContextItems(j));
                }}
              />
            ))}
          </div>
        )}

        {!hasAny && (
          <div class="rf-tonal-card p-6 text-center text-[11px] text-[var(--rf-on-surface-variant)]">
            {query ? "Sin resultados para la búsqueda." : "No hay diarios disponibles."}
          </div>
        )}
      </div>
    </div>
  );
}

function JournalRow({
  journal,
  isGM,
  onView,
  onEdit,
  onShow,
  onDuplicate,
  onDelete,
  onContextMenu,
}: {
  journal: Journal;
  isGM: boolean;
  onView: () => void;
  onEdit: () => void;
  onShow: () => void;
  onDuplicate: () => void;
  onDelete: () => void;
  onContextMenu: (e: MouseEvent) => void;
}) {
  const thumb = (journal.img || journal.system?.img || "").trim();
  const publicVisible = isVisibleToPlayers(journal);

  return (
    <div
      class="rf-tonal-card group flex items-center gap-2 px-2.5 py-2"
      onContextMenu={onContextMenu}
    >
      {thumb && isImageUrl(thumb) && (
        <img
          src={thumb}
          alt=""
          class="h-7 w-7 shrink-0 rounded-[var(--rf-r-sm)] bg-[var(--rf-surface-low)] object-cover"
        />
      )}
      <button
        type="button"
        onClick={onView}
        class="flex min-w-0 flex-1 items-center gap-1.5 text-left cursor-pointer"
      >
        <span class="truncate font-bold text-[var(--rf-on-surface)] group-hover:text-[var(--rf-primary)] transition-colors">
          {journal.name}
        </span>
        {isGM && (
          <span
            class="shrink-0 text-[var(--rf-on-surface-variant)]"
            title={publicVisible ? "Visible para jugadores" : "Solo GM"}
          >
            {publicVisible ? (
              <LuGlobe className="h-3 w-3 text-[var(--rf-success)]" aria-hidden="true" />
            ) : (
              <LuLock className="h-2.5 w-2.5 opacity-75" aria-hidden="true" />
            )}
          </span>
        )}
      </button>
      {isGM && (
        <div class="flex shrink-0 items-center gap-0.5 text-[10px]">
          <button
            type="button"
            onClick={onShow}
            class="rf-icon-btn grid h-6 w-6 place-items-center text-[var(--rf-primary)] cursor-pointer"
            title="Mostrar a jugadores…"
          >
            <LuEye className="h-3 w-3" aria-hidden="true" />
          </button>
          <button
            type="button"
            onClick={() => openOwnershipModal({ kind: "document", documentId: journal.id })}
            class="rf-icon-btn grid h-6 w-6 place-items-center cursor-pointer"
            title="Permisos"
          >
            <LuShield className="h-3 w-3" aria-hidden="true" />
          </button>
          <button
            type="button"
            onClick={onEdit}
            class="rf-icon-btn grid h-6 w-6 place-items-center cursor-pointer"
            title="Editar"
          >
            <LuPen className="h-3 w-3" aria-hidden="true" />
          </button>
          <button
            type="button"
            onClick={onDuplicate}
            class="rf-icon-btn hidden h-6 w-6 place-items-center cursor-pointer sm:grid"
            title="Duplicar"
          >
            <LuCopy className="h-3 w-3" aria-hidden="true" />
          </button>
          <button
            type="button"
            onClick={onDelete}
            class="rf-icon-btn grid h-6 w-6 place-items-center cursor-pointer hover:text-[var(--rf-error)]"
            title="Eliminar"
          >
            <LuTrash2 className="h-3 w-3" aria-hidden="true" />
          </button>
        </div>
      )}
    </div>
  );
}
