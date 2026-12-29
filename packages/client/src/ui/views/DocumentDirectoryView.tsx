import { useEffect, useRef, useState } from "preact/hooks";
import type { Document, Folder } from "@rollforge/protocol";
import { LuFolder, LuFolderPlus } from "react-icons/lu";
import {
  documents,
  fetchDocuments,
  removeDocument,
  upsertDocument,
} from "../../state/documents";
import {
  buildFolderTree,
  createFolder,
  folders,
  upsertFolder,
  type FolderTreeNode,
} from "../../state/folders";
import { documentTypes, type DocumentTypeEntry } from "../../state/extensionSources";
import { currentUser } from "../../state/auth";
import {
  httpDeleteDocument,
  httpPatchDocument,
  httpPostDocument,
} from "../../extensions/documentTransport";
import {
  DOCUMENT_DRAG_MIME,
  makeDocumentDraggable,
  readDocumentDrop,
} from "../../state/dragDrop";
import {
  folderDeleteConfirm,
  folderFormModal,
  openContextMenu,
  openDocument,
  openOwnershipModal,
  type ContextMenuItem,
} from "../../state/ui";
import { addToast } from "../../state/toasts";
import { Icon } from "../Icon";

const ROOT_DROP_ID = "__root__";

function getDocFolderId(doc: Document): string | null {
  const sys = doc.system as { folder?: unknown } | undefined;
  return typeof sys?.folder === "string" && sys.folder ? sys.folder : null;
}

export interface DocumentDirectoryViewProps {
  mode: "campaign" | "compendium";
  base?: "Actor" | "Item";
  title: string;
}

function baseFallbackIcon(base: "Actor" | "Item" | "Scene" | undefined): string {
  if (base === "Actor") return "nf-fa-user";
  if (base === "Item") return "nf-fa-cube";
  return "nf-cod-map";
}

function makeDocumentId(type: string): string {
  const safe = type.toLowerCase().replace(/[^a-z0-9_-]/g, "-").slice(0, 40) || "doc";
  const suffix =
    typeof crypto !== "undefined" && typeof crypto.randomUUID === "function"
      ? crypto.randomUUID().slice(0, 8)
      : Math.random().toString(36).slice(2, 10);
  return `${safe}-${suffix}`;
}

export function DocumentDirectoryView({ mode, base, title }: DocumentDirectoryViewProps) {
  const isGM = currentUser.value?.role === "GM";
  const [search, setSearch] = useState("");
  const [selectedType, setSelectedType] = useState<string>("all");
  const [selectedBase, setSelectedBase] = useState<"all" | "Actor" | "Item">("all");
  const [newName, setNewName] = useState("");
  const [newType, setNewType] = useState<string>("");
  const [newFolderId, setNewFolderId] = useState<string>("");
  const [busy, setBusy] = useState(false);
  const [expandedFolders, setExpandedFolders] = useState<Record<string, boolean>>({});
  const [dragOverTarget, setDragOverTarget] = useState<string | null>(null);
  const nameInputRef = useRef<HTMLInputElement>(null);

  const folderScope = mode === "compendium" ? "compendium" : (base ?? "Actor");
  const canManageFolders = mode === "campaign" && isGM;
  const scopedFolders = [...folders.value.values()]
    .filter((f) => f.system?.scope === folderScope)
    .sort((a, b) => a.name.localeCompare(b.name));
  const scopedFolderIds = new Set(scopedFolders.map((f) => f.id));

  const allTypes = documentTypes.value;
  const typeMetaById = new Map<string, DocumentTypeEntry>();
  for (const t of allTypes) typeMetaById.set(t.id, t);

  const matchingTypes: DocumentTypeEntry[] = (() => {
    if (mode === "compendium") {
      return allTypes.filter(
        (t) =>
          t.scope === "compendium" &&
          (selectedBase === "all" || t.base === selectedBase),
      );
    }
    const contributed = allTypes.filter(
      (t) => (t.scope ?? "campaign") === "campaign" && t.base === base,
    );
    if (base === "Actor" && !contributed.some((t) => t.id === "Actor")) {
      return [
        {
          id: "Actor",
          extensionId: "core",
          base: "Actor",
          schemaVersion: 0,
          scope: "campaign",
          label: "Actor",
        },
        ...contributed,
      ];
    }
    return contributed;
  })();

  const matchingTypeIds = matchingTypes.map((t) => t.id);

  useEffect(() => {
    for (const typeId of matchingTypeIds) {
      void fetchDocuments(typeId).catch(() => {});
    }
    void fetchDocuments("Folder")
      .then((list) => {
        for (const doc of list) {
          if (doc.type === "Folder") upsertFolder(doc as Folder);
        }
      })
      .catch(() => {});
  }, [matchingTypeIds.join(",")]);

  useEffect(() => {
    if (mode !== "campaign") return;
    if (matchingTypeIds.length === 0) {
      if (newType !== "") setNewType("");
      return;
    }
    if (!matchingTypeIds.includes(newType)) {
      setNewType(matchingTypeIds[0] ?? "");
    }
  }, [mode, matchingTypeIds.join(","), newType]);

  useEffect(() => {
    if (newFolderId && !scopedFolderIds.has(newFolderId)) {
      setNewFolderId("");
    }
  }, [newFolderId, scopedFolders.map((f) => f.id).join(",")]);

  const typeLabel = (typeId: string): string => {
    const meta = typeMetaById.get(typeId);
    return meta?.label ?? typeId;
  };

  const resolveBase = (typeId: string): "Actor" | "Item" | "Scene" | undefined => {
    if (typeId === "Actor" || typeId === "Item" || typeId === "Scene") return typeId;
    return typeMetaById.get(typeId)?.base ?? base;
  };

  const typeSet = new Set(matchingTypeIds);
  const query = search.trim().toLowerCase();

  const entries: Document[] = [...documents.value.values()]
    .filter((doc) => {
      if (doc.parentId !== undefined) return false;
      if (!typeSet.has(doc.type)) return false;
      if (selectedType !== "all" && doc.type !== selectedType) return false;
      if (!query) return true;
      const label = typeLabel(doc.type).toLowerCase();
      return (
        doc.name.toLowerCase().includes(query) ||
        doc.type.toLowerCase().includes(query) ||
        label.includes(query)
      );
    })
    .sort((a, b) => a.name.localeCompare(b.name));

  const handleCreate = async (e: Event) => {
    e.preventDefault();
    if (mode !== "campaign" || !isGM || busy || !newType) return;
    const label = typeLabel(newType);
    const trimmed = newName.trim() || `Nuevo ${label}`;
    setBusy(true);
    try {
      const id = makeDocumentId(newType);
      const { body } = await httpPostDocument({
        id,
        type: newType,
        name: trimmed,
      });
      const created = body as Document | null;
      if (created && typeof created.id === "string") {
        let finalDoc = created;
        const targetFolder =
          newFolderId && scopedFolderIds.has(newFolderId) ? newFolderId : null;
        if (targetFolder) {
          try {
            const { body: patchedBody } = await httpPatchDocument(created.id, {
              "system.folder": targetFolder,
            });
            if (patchedBody && typeof (patchedBody as Document).id === "string") {
              finalDoc = patchedBody as Document;
            }
          } catch (err) {
            addToast({
              text: err instanceof Error ? err.message : "No se pudo asignar la carpeta",
              kind: "error",
            });
          }
        }
        upsertDocument(finalDoc);
        setNewName("");
        openDocument(finalDoc.id);
      }
    } catch (err) {
      addToast({
        text: err instanceof Error ? err.message : "No se pudo crear el documento",
        kind: "error",
      });
    } finally {
      setBusy(false);
    }
  };

  const handleImportOrDuplicate = async (doc: Document) => {
    if (!isGM || busy) return;
    const meta = typeMetaById.get(doc.type);
    const targetType =
      mode === "compendium"
        ? (meta?.importAs ?? meta?.base ?? "Actor")
        : doc.type;
    const targetName = mode === "compendium" ? doc.name : `${doc.name} (Copia)`;
    setBusy(true);
    try {
      const { body } = await httpPostDocument({
        id: makeDocumentId(targetType),
        type: targetType,
        name: targetName,
        sourceId: doc.id,
      });
      const created = body as Document | null;
      if (created && typeof created.id === "string") {
        upsertDocument(created);
        addToast({
          text:
            mode === "compendium"
              ? `Importado "${created.name}"`
              : `Duplicado "${created.name}"`,
          kind: "info",
        });
        openDocument(created.id);
      }
    } catch (err) {
      addToast({
        text:
          err instanceof Error
            ? err.message
            : mode === "compendium"
              ? "No se pudo importar"
              : "No se pudo duplicar",
        kind: "error",
      });
    } finally {
      setBusy(false);
    }
  };

  const handleDelete = async (doc: Document) => {
    if (mode !== "campaign" || !isGM || busy) return;
    setBusy(true);
    try {
      await httpDeleteDocument(doc.id);
      removeDocument(doc.id);
    } catch (err) {
      addToast({
        text: err instanceof Error ? err.message : "No se pudo eliminar",
        kind: "error",
      });
    } finally {
      setBusy(false);
    }
  };

  const moveDocToFolder = async (doc: Document, targetFolderId: string | null) => {
    if (!canManageFolders || busy) return;
    if (getDocFolderId(doc) === targetFolderId) return;
    setBusy(true);
    try {
      const { body } = await httpPatchDocument(doc.id, {
        "system.folder": targetFolderId,
      });
      const updated = body as Document | null;
      if (updated && typeof updated.id === "string") {
        upsertDocument(updated);
      }
    } catch (err) {
      addToast({
        text: err instanceof Error ? err.message : "No se pudo mover a la carpeta",
        kind: "error",
      });
    } finally {
      setBusy(false);
    }
  };

  const makeFolderDropHandlers = (targetFolderId: string | null, dropKey: string) => {
    if (!canManageFolders) return {};
    return {
      onDragOver: (e: DragEvent) => {
        if (!e.dataTransfer?.types.includes(DOCUMENT_DRAG_MIME)) return;
        e.preventDefault();
        e.stopPropagation();
        e.dataTransfer.dropEffect = "move";
        if (dragOverTarget !== dropKey) setDragOverTarget(dropKey);
      },
      onDragLeave: (e: DragEvent) => {
        const current = e.currentTarget as HTMLElement | null;
        const related = e.relatedTarget as Node | null;
        if (current && related && current.contains(related)) return;
        if (dragOverTarget === dropKey) setDragOverTarget(null);
      },
      onDrop: (e: DragEvent) => {
        const payload = readDocumentDrop(e);
        if (!payload || payload.scope !== "campaign" || !typeSet.has(payload.type)) return;
        e.preventDefault();
        e.stopPropagation();
        setDragOverTarget(null);
        const doc = documents.value.get(payload.documentId);
        if (!doc) return;
        void moveDocToFolder(doc, targetFolderId);
      },
    };
  };

  const onRowContextMenu = (e: MouseEvent, doc: Document) => {
    e.preventDefault();
    const currentFolder = getDocFolderId(doc);
    const inScopedFolder = currentFolder !== null && scopedFolderIds.has(currentFolder);
    const items: ContextMenuItem[] = [
      {
        label: "Abrir",
        onClick: () => openDocument(doc.id),
      },
      ...(isGM
        ? mode === "compendium"
          ? [
              {
                label: "Importar a la campaña",
                onClick: () => void handleImportOrDuplicate(doc),
              },
            ]
          : [
              {
                label: "Duplicar",
                onClick: () => void handleImportOrDuplicate(doc),
              },
              ...(inScopedFolder
                ? [
                    {
                      label: "Quitar de carpeta",
                      onClick: () => void moveDocToFolder(doc, null),
                    },
                  ]
                : []),
              {
                label: "Permisos",
                onClick: () => openOwnershipModal(doc.id),
              },
              { divider: true },
              {
                label: "Eliminar",
                danger: true,
                onClick: () => void handleDelete(doc),
              },
            ]
        : []),
    ];
    openContextMenu({ clientX: e.clientX, clientY: e.clientY }, items);
  };

  const folderContextItems = (folderId: string): ContextMenuItem[] => [
    ...(matchingTypeIds.length > 0
      ? [
          {
            label: "Nuevo aquí",
            onClick: () => {
              setNewFolderId(folderId);
              setExpandedFolders((prev) => ({ ...prev, [folderId]: true }));
              nameInputRef.current?.focus();
            },
          },
        ]
      : []),
    {
      label: "Nueva subcarpeta",
      onClick: () => {
        setExpandedFolders((prev) => ({ ...prev, [folderId]: true }));
        createFolder(folderScope, folderId);
      },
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

  const isFiltering = Boolean(query) || selectedType !== "all" || (mode === "compendium" && selectedBase !== "all");
  const folderTree = buildFolderTree(folders.value.values(), entries, folderScope);

  const toggleFolder = (folderId: string) => {
    setExpandedFolders((prev) => {
      const current = prev[folderId] ?? (mode !== "compendium");
      return { ...prev, [folderId]: !current };
    });
  };

  const renderDocRow = (doc: Document) => {
    const meta = typeMetaById.get(doc.type);
    const dragProps = makeDocumentDraggable({
      documentId: doc.id,
      type: doc.type,
      scope: mode,
      ...(meta?.importAs !== undefined ? { importAs: meta.importAs } : {}),
    });
    const docBase = resolveBase(doc.type);
    return (
      <li
        key={doc.id}
        {...dragProps}
        onDragEnd={() => setDragOverTarget(null)}
        onClick={() => openDocument(doc.id)}
        onContextMenu={(e) => onRowContextMenu(e, doc)}
        class="rf-tonal-card group flex cursor-pointer items-center gap-2.5 px-2.5 py-2"
      >
        {doc.img ? (
          <img
            src={doc.img}
            alt=""
            class="h-8 w-8 shrink-0 rounded-[var(--rf-r-sm)] bg-[var(--rf-surface-low)] object-cover"
          />
        ) : (
          <div class="flex h-8 w-8 shrink-0 items-center justify-center rounded-[var(--rf-r-sm)] bg-[var(--rf-surface-low)] text-[var(--rf-primary)]">
            <Icon icon={baseFallbackIcon(docBase)} class="text-sm" />
          </div>
        )}
        <div class="min-w-0 flex-1">
          <div class="truncate font-bold text-[var(--rf-on-surface)]">{doc.name}</div>
          <div class="truncate text-[10px] text-[var(--rf-on-surface-variant)]">
            {typeLabel(doc.type)}
            {doc.migrationStatus === "blocked" ? (
              <span class="text-[var(--rf-error)]"> · bloqueado</span>
            ) : (
              ""
            )}
          </div>
        </div>
        {mode === "compendium" && isGM && (
          <button
            type="button"
            disabled={busy}
            title="Importar a la campaña"
            onClick={(e) => {
              e.stopPropagation();
              void handleImportOrDuplicate(doc);
            }}
            class="rounded-[var(--rf-r-pill)] bg-[var(--rf-primary-container)] px-2.5 py-1 text-[10px] font-bold text-[var(--rf-on-primary-container)] opacity-0 transition-opacity hover:brightness-110 group-hover:opacity-100 cursor-pointer disabled:opacity-40"
          >
            Importar
          </button>
        )}
      </li>
    );
  };

  const renderFolderNode = (node: FolderTreeNode<Document>, depth = 0) => {
    if (isFiltering && node.totalCount === 0) return null;
    const isExpanded = isFiltering
      ? true
      : (expandedFolders[node.folder.id] ?? (mode !== "compendium"));
    const isDropOver = dragOverTarget === node.folder.id;
    return (
      <div
        key={node.folder.id}
        class="flex flex-col gap-1"
        {...makeFolderDropHandlers(node.folder.id, node.folder.id)}
      >
        <button
          type="button"
          onClick={() => toggleFolder(node.folder.id)}
          onContextMenu={(e) => {
            if (!canManageFolders) return;
            openContextMenu(e, folderContextItems(node.folder.id));
          }}
          style={{ paddingLeft: `${depth * 10 + 10}px` }}
          class={`flex w-full items-center gap-1.5 rounded-[var(--rf-r-md)] py-1.5 pr-2.5 text-left text-[11px] font-bold transition-colors cursor-pointer ${
            isDropOver
              ? "bg-[var(--rf-primary-container)] text-[var(--rf-on-primary-container)] ring-1 ring-[var(--rf-primary)]"
              : "bg-[var(--rf-surface-low)] text-[var(--rf-on-surface)] hover:bg-[var(--rf-surface-high)]"
          }`}
        >
          <Icon
            icon={isExpanded ? "nf-fa-chevron_down" : "nf-fa-chevron_right"}
            class="shrink-0 text-[9px] text-[var(--rf-on-surface-variant)]"
          />
          {canManageFolders && (
            <LuFolder className="h-3.5 w-3.5 shrink-0 text-[var(--rf-warning)]" aria-hidden="true" />
          )}
          <span class="min-w-0 flex-1 truncate">{node.folder.name}</span>
          <span class="shrink-0 rounded-[var(--rf-r-pill)] bg-[var(--rf-surface-container)] px-2 py-0.5 font-mono text-[10px] font-semibold text-[var(--rf-on-surface-variant)] tabular-nums">
            {node.totalCount}
          </span>
        </button>
        {isExpanded && (
          <div class="flex flex-col gap-1.5 pl-2">
            {node.children.map((child) => renderFolderNode(child, depth + 1))}
            {node.docs.length > 0 && (
              <ul class="flex flex-col gap-1.5">{node.docs.map(renderDocRow)}</ul>
            )}
            {node.children.length === 0 && node.docs.length === 0 && !isFiltering && (
              <div class="py-1 pl-2 text-[10px] italic text-[var(--rf-on-surface-variant)] opacity-75">
                Carpeta vacía.
              </div>
            )}
          </div>
        )}
      </div>
    );
  };

  return (
    <div
      class="flex h-full flex-col gap-2.5 px-3 pb-3 pt-1 text-xs text-[var(--rf-on-surface)]"
      onContextMenu={(e) => {
        if (!canManageFolders || e.target !== e.currentTarget) return;
        openContextMenu(e, [
          { label: "Nueva carpeta", onClick: () => createFolder(folderScope) },
        ]);
      }}
    >
      <div class="flex items-center justify-between gap-2 px-0.5">
        <div class="flex items-center gap-1.5">
          <span class="text-[10.5px] font-bold uppercase tracking-wider text-[var(--rf-on-surface-variant)]">
            {title}
          </span>
          <span class="rounded-[var(--rf-r-pill)] bg-[var(--rf-surface-high)] px-2 py-0.5 font-mono text-[10px] font-semibold text-[var(--rf-on-surface-variant)] tabular-nums">
            {entries.length}
          </span>
        </div>
        {canManageFolders && (
          <button
            type="button"
            onClick={() => createFolder(folderScope)}
            class="inline-flex h-7 items-center gap-1 rounded-[var(--rf-r-pill)] bg-[var(--rf-surface-high)] px-2.5 text-[11px] font-semibold text-[var(--rf-on-surface)] transition-colors hover:bg-[var(--rf-surface-highest)] cursor-pointer"
            title="Nueva carpeta"
          >
            <LuFolderPlus className="h-3.5 w-3.5" aria-hidden="true" />
            <span>Carpeta</span>
          </button>
        )}
      </div>

      {mode === "campaign" && isGM && matchingTypeIds.length > 0 && (
        <form
          class="flex flex-col gap-2 rounded-[var(--rf-r-md)] bg-[var(--rf-surface-low)] p-2.5 border border-[var(--rf-outline-variant)]"
          onSubmit={handleCreate}
        >
          <input
            ref={nameInputRef}
            type="text"
            class="w-full rounded-[var(--rf-r-pill)] border border-[var(--rf-outline-variant)] bg-[var(--rf-surface-high)] px-3 py-1.5 text-xs text-[var(--rf-on-surface)] placeholder:text-[var(--rf-on-surface-variant)] outline-none focus:border-[var(--rf-primary)]"
            placeholder="Nombre..."
            value={newName}
            onInput={(e) => setNewName((e.currentTarget as HTMLInputElement).value)}
          />
          {scopedFolders.length > 0 && (
            <select
              class="custom-select w-full rounded-[var(--rf-r-pill)] border px-3 py-1.5 text-xs outline-none focus:border-[var(--rf-primary)]"
              value={newFolderId}
              onChange={(e) => setNewFolderId((e.currentTarget as HTMLSelectElement).value)}
            >
              <option value="">Sin carpeta</option>
              {scopedFolders.map((f) => (
                <option key={f.id} value={f.id}>
                  {f.name}
                </option>
              ))}
            </select>
          )}
          <div class="flex items-center gap-1.5">
            <select
              class="custom-select min-w-0 flex-1 rounded-[var(--rf-r-pill)] border px-3 py-1.5 text-xs outline-none focus:border-[var(--rf-primary)]"
              value={newType}
              onChange={(e) => setNewType((e.currentTarget as HTMLSelectElement).value)}
            >
              {matchingTypes.map((t) => (
                <option key={t.id} value={t.id}>
                  {t.label ?? t.id}
                </option>
              ))}
            </select>
            <button
              type="submit"
              disabled={busy || !newType}
              class="rounded-[var(--rf-r-pill)] bg-[var(--rf-primary)] px-3.5 py-1.5 text-[11px] font-bold text-[var(--rf-on-primary)] transition-all hover:brightness-105 cursor-pointer disabled:opacity-50"
            >
              Crear
            </button>
          </div>
        </form>
      )}

      <div class="flex flex-col gap-1.5">
        <input
          type="text"
          class="w-full rounded-[var(--rf-r-pill)] border border-[var(--rf-outline-variant)] bg-[var(--rf-surface-high)] px-3 py-1.5 text-xs text-[var(--rf-on-surface)] placeholder:text-[var(--rf-on-surface-variant)] outline-none focus:border-[var(--rf-primary)]"
          placeholder="Buscar por nombre o tipo..."
          value={search}
          onInput={(e) => setSearch((e.currentTarget as HTMLInputElement).value)}
        />
        {(mode === "compendium" || matchingTypes.length > 1) && (
          <div class="flex items-center gap-1.5">
            {mode === "compendium" && (
              <select
                class="custom-select rounded-[var(--rf-r-pill)] border px-3 py-1 text-[11px] outline-none focus:border-[var(--rf-primary)]"
                value={selectedBase}
                onChange={(e) => {
                  setSelectedBase((e.currentTarget as HTMLSelectElement).value as "all" | "Actor" | "Item");
                  setSelectedType("all");
                }}
              >
                <option value="all">Todos</option>
                <option value="Actor">Actores</option>
                <option value="Item">Ítems</option>
              </select>
            )}
            {matchingTypes.length > 1 && (
              <select
                class="custom-select min-w-0 flex-1 rounded-[var(--rf-r-pill)] border px-3 py-1 text-[11px] outline-none focus:border-[var(--rf-primary)]"
                value={selectedType}
                onChange={(e) => setSelectedType((e.currentTarget as HTMLSelectElement).value)}
              >
                <option value="all">Todos los tipos</option>
                {matchingTypes.map((t) => (
                  <option key={t.id} value={t.id}>
                    {t.label ?? t.id}
                  </option>
                ))}
              </select>
            )}
          </div>
        )}
      </div>

      <div
        class="custom-scroll flex-1 overflow-y-auto pr-0.5"
        onContextMenu={(e) => {
          if (!canManageFolders || e.target !== e.currentTarget) return;
          openContextMenu(e, [
            { label: "Nueva carpeta", onClick: () => createFolder(folderScope) },
          ]);
        }}
      >
        {matchingTypes.length === 0 ? (
          <div class="rf-tonal-card p-5 text-center text-[11px] text-[var(--rf-on-surface-variant)]">
            {mode === "compendium"
              ? "No hay tipos de compendio registrados."
              : "No hay tipos registrados para este directorio."}
          </div>
        ) : entries.length === 0 && (isFiltering || folderTree.roots.length === 0) ? (
          <div class="rf-tonal-card p-5 text-center text-[11px] text-[var(--rf-on-surface-variant)]">
            Sin documentos que coincidan.
          </div>
        ) : (
          <div class="flex flex-col gap-2">
            {folderTree.roots.map((node) => renderFolderNode(node, 0))}
            {(folderTree.unfiled.length > 0 || (canManageFolders && folderTree.roots.length > 0)) && (
              <div
                class={`flex flex-col gap-1.5 rounded-[var(--rf-r-md)] transition-colors ${
                  dragOverTarget === ROOT_DROP_ID
                    ? "bg-[color-mix(in_srgb,var(--rf-primary)_14%,transparent)] ring-1 ring-dashed ring-[var(--rf-primary)] p-1.5"
                    : ""
                }`}
                {...makeFolderDropHandlers(null, ROOT_DROP_ID)}
              >
                {folderTree.roots.length > 0 && (
                  <div class="px-1 pt-1 text-[10px] font-bold uppercase tracking-wider text-[var(--rf-on-surface-variant)] opacity-80">
                    Sin carpeta
                  </div>
                )}
                {folderTree.unfiled.length > 0 && (
                  <ul class="flex flex-col gap-1.5">
                    {folderTree.unfiled.map(renderDocRow)}
                  </ul>
                )}
              </div>
            )}
          </div>
        )}
      </div>
    </div>
  );
}
