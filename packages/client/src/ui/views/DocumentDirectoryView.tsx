import { useEffect, useState } from "preact/hooks";
import type { Document, Folder } from "@rollforge/protocol";
import {
  documents,
  fetchDocuments,
  removeDocument,
  upsertDocument,
} from "../../state/documents";
import { buildFolderTree, folders, upsertFolder, type FolderTreeNode } from "../../state/folders";
import { documentTypes, type DocumentTypeEntry } from "../../state/extensionSources";
import { currentUser } from "../../state/auth";
import {
  httpDeleteDocument,
  httpPostDocument,
} from "../../extensions/documentTransport";
import { makeDocumentDraggable } from "../../state/dragDrop";
import { openContextMenu, openDocument, openOwnershipModal } from "../../state/ui";
import { addToast } from "../../state/toasts";
import { Icon } from "../Icon";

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
  const [busy, setBusy] = useState(false);
  const [expandedFolders, setExpandedFolders] = useState<Record<string, boolean>>({});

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
        upsertDocument(created);
        setNewName("");
        openDocument(created.id);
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

  const onRowContextMenu = (e: MouseEvent, doc: Document) => {
    e.preventDefault();
    const items = [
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

  const folderScope = mode === "compendium" ? "compendium" : (base ?? "Actor");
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
        onClick={() => openDocument(doc.id)}
        onContextMenu={(e) => onRowContextMenu(e, doc)}
        class="group flex cursor-pointer items-center gap-2 rounded border border-transparent bg-white/[0.03] px-2 py-1.5 transition hover:border-white/10 hover:bg-white/[0.07]"
      >
        {doc.img ? (
          <img
            src={doc.img}
            alt=""
            class="h-7 w-7 shrink-0 rounded object-cover"
          />
        ) : (
          <div class="flex h-7 w-7 shrink-0 items-center justify-center rounded bg-black/40 text-muted">
            <Icon icon={baseFallbackIcon(docBase)} class="text-sm" />
          </div>
        )}
        <div class="min-w-0 flex-1">
          <div class="truncate font-medium text-[#e7e9ee]">{doc.name}</div>
          <div class="truncate text-[10px] text-muted">
            {typeLabel(doc.type)}
            {doc.migrationStatus === "blocked" ? " · bloqueado" : ""}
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
            class="rounded border border-white/10 bg-black/30 px-1.5 py-0.5 text-[10px] text-muted opacity-0 transition hover:text-white group-hover:opacity-100"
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
    return (
      <div key={node.folder.id} class="flex flex-col gap-1">
        <button
          type="button"
          onClick={() => toggleFolder(node.folder.id)}
          style={{ paddingLeft: `${depth * 10 + 6}px` }}
          class="flex w-full items-center gap-1.5 rounded border border-white/5 bg-white/[0.04] py-1.5 pr-2 text-left text-[11px] font-semibold text-[#e7e9ee] transition hover:bg-white/[0.08]"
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
          <div class="flex flex-col gap-1 pl-2">
            {node.children.map((child) => renderFolderNode(child, depth + 1))}
            {node.docs.length > 0 && (
              <ul class="flex flex-col gap-1">{node.docs.map(renderDocRow)}</ul>
            )}
          </div>
        )}
      </div>
    );
  };

  return (
    <div class="flex h-full flex-col gap-2 p-2.5 text-xs text-[#e7e9ee]">
      <div class="flex items-center justify-between gap-2">
        <span class="text-[11px] font-semibold uppercase tracking-wider text-muted">
          {title}
        </span>
        <span class="rounded bg-white/5 px-1.5 py-0.5 font-mono text-[10px] text-muted">
          {entries.length}
        </span>
      </div>

      {mode === "campaign" && isGM && matchingTypeIds.length > 0 && (
        <form class="flex flex-col gap-1.5 rounded border border-white/10 bg-black/20 p-2" onSubmit={handleCreate}>
          <input
            type="text"
            class="w-full rounded border border-white/10 bg-black/30 px-2 py-1 text-xs text-white outline-none focus:border-accent"
            placeholder="Nombre..."
            value={newName}
            onInput={(e) => setNewName((e.currentTarget as HTMLInputElement).value)}
          />
          <div class="flex items-center gap-1.5">
            <select
              class="min-w-0 flex-1 rounded border border-white/10 bg-black/30 px-2 py-1 text-xs text-white outline-none focus:border-accent"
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
              class="rounded bg-accent px-2.5 py-1 text-[11px] font-medium text-white transition hover:brightness-110 disabled:opacity-50"
            >
              Crear
            </button>
          </div>
        </form>
      )}

      <div class="flex flex-col gap-1.5">
        <input
          type="text"
          class="w-full rounded border border-white/10 bg-black/30 px-2 py-1 text-xs text-white outline-none focus:border-accent"
          placeholder="Buscar por nombre o tipo..."
          value={search}
          onInput={(e) => setSearch((e.currentTarget as HTMLInputElement).value)}
        />
        <div class="flex items-center gap-1.5">
          {mode === "compendium" && (
            <select
              class="rounded border border-white/10 bg-black/30 px-2 py-1 text-[11px] text-white outline-none focus:border-accent"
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
              class="min-w-0 flex-1 rounded border border-white/10 bg-black/30 px-2 py-1 text-[11px] text-white outline-none focus:border-accent"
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
      </div>

      <div class="flex-1 overflow-y-auto pr-0.5">
        {matchingTypes.length === 0 ? (
          <div class="rounded border border-dashed border-white/10 p-3 text-center text-[11px] text-muted">
            {mode === "compendium"
              ? "No hay tipos de compendio registrados."
              : "No hay tipos registrados para este directorio."}
          </div>
        ) : entries.length === 0 ? (
          <div class="rounded border border-dashed border-white/10 p-3 text-center text-[11px] text-muted">
            Sin documentos que coincidan.
          </div>
        ) : (
          <div class="flex flex-col gap-1.5">
            {folderTree.roots.map((node) => renderFolderNode(node, 0))}
            {folderTree.unfiled.length > 0 && (
              <ul class="flex flex-col gap-1">
                {folderTree.unfiled.map(renderDocRow)}
              </ul>
            )}
          </div>
        )}
      </div>
    </div>
  );
}
