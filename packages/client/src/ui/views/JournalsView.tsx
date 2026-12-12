import { useEffect, useState } from "preact/hooks";
import type { Folder, Journal } from "@rollforge/protocol";
import { listDocumentsByType, fetchDocuments } from "../../state/documents";
import { folders, createFolder } from "../../state/folders";
import { currentUser } from "../../state/auth";
import { httpDeleteDocument, httpPatchDocument, httpPostDocument } from "../../extensions/documentTransport";
import { showJournalRequest } from "../../net/socket";
import { uploadImage } from "../../net/uploads";
import { sanitizeChatHtml } from "./sanitizeChatHtml";
import { openOwnershipModal } from "../../state/ui";
import { addToast } from "../../state/toasts";

export function JournalsView() {
  const isGM = currentUser.value?.role === "GM";
  const [search, setSearch] = useState("");
  const [editing, setEditing] = useState<Journal | null>(null);
  const [viewing, setViewing] = useState<Journal | null>(null);
  const [name, setName] = useState("");
  const [content, setContent] = useState("");
  const [img, setImg] = useState("");
  const [folderId, setFolderId] = useState<string>("");
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    void fetchDocuments("Journal").catch(() => {});
  }, []);

  const allJournals = listDocumentsByType<Journal>("Journal");
  const journalFolders = [...folders.value.values()].filter(
    (f: Folder) => f.system.scope === "Journal",
  );
  const query = search.trim().toLowerCase();
  const filtered = query
    ? allJournals.filter((j) => j.name.toLowerCase().includes(query))
    : allJournals;

  const openNew = () => {
    setEditing({
      id: "",
      type: "Journal",
      name: "Nuevo Diario",
      system: { content: "", folder: null },
      flags: {},
      ownership: { default: "NONE" },
      schemaVersion: 0,
      migrationStatus: "ok",
      _rev: 0,
    });
    setName("Nuevo Diario");
    setContent("");
    setImg("");
    setFolderId("");
  };

  const openEdit = (j: Journal) => {
    setEditing(j);
    setName(j.name);
    setContent(j.system?.content ?? "");
    setImg(j.img ?? j.system?.img ?? "");
    setFolderId(j.system?.folder ?? "");
  };

  const save = async () => {
    if (!editing || !name.trim()) return;
    setBusy(true);
    try {
      const system = {
        content,
        ...(img ? { img } : {}),
        folder: folderId || null,
      };
      if (!editing.id) {
        await httpPostDocument({
          id: `journal-${crypto.randomUUID().slice(0, 8)}`,
          type: "Journal",
          name: name.trim(),
          ...(img ? { img } : {}),
          system,
          ownership: { default: "NONE" },
        });
      } else {
        await httpPatchDocument(editing.id, {
          name: name.trim(),
          ...(img ? { img } : {}),
          system,
        });
      }
      setEditing(null);
    } catch (err) {
      addToast({ text: err instanceof Error ? err.message : "Error al guardar", kind: "error" });
    } finally {
      setBusy(false);
    }
  };

  const remove = async (id: string) => {
    try {
      await httpDeleteDocument(id);
      if (viewing?.id === id) setViewing(null);
    } catch (err) {
      addToast({ text: err instanceof Error ? err.message : "Error al eliminar", kind: "error" });
    }
  };

  const handleUploadImg = async (e: Event) => {
    const file = (e.currentTarget as HTMLInputElement).files?.[0];
    if (!file) return;
    try {
      const res = await uploadImage(file);
      setImg(res.url);
    } catch (err) {
      addToast({ text: err instanceof Error ? err.message : "Error al subir imagen", kind: "error" });
    }
  };

  return (
    <div class="flex h-full flex-col gap-2 p-2.5 text-xs text-[#e7e9ee]">
      <div class="flex items-center gap-1.5">
        <input
          type="text"
          value={search}
          onInput={(e) => setSearch(e.currentTarget.value)}
          placeholder="Buscar diarios..."
          class="flex-1 rounded border border-white/10 bg-black/30 px-2 py-1 text-xs text-white placeholder:text-muted focus:border-accent focus:outline-none"
        />
        {isGM && (
          <>
            <button
              type="button"
              onClick={() => createFolder("Journal")}
              class="rounded border border-white/15 bg-white/5 px-2 py-1 text-[11px] hover:bg-white/10"
              title="Nueva carpeta"
            >
              +Carpeta
            </button>
            <button
              type="button"
              onClick={openNew}
              class="rounded bg-accent px-2.5 py-1 text-[11px] font-semibold text-white hover:opacity-90"
            >
              + Diario
            </button>
          </>
        )}
      </div>

      {journalFolders.length > 0 && (
        <div class="space-y-1">
          {journalFolders.map((f) => {
            const items = filtered.filter((j) => j.system?.folder === f.id);
            return (
              <div key={f.id} class="rounded border border-white/10 bg-white/[0.02] p-1.5">
                <div class="mb-1 text-[11px] font-semibold text-muted">{f.name} ({items.length})</div>
                {items.map((j) => (
                  <JournalRow
                    key={j.id}
                    journal={j}
                    isGM={isGM}
                    onView={() => setViewing(j)}
                    onEdit={() => openEdit(j)}
                    onShow={() => showJournalRequest(j.id)}
                    onDelete={() => void remove(j.id)}
                  />
                ))}
              </div>
            );
          })}
        </div>
      )}

      <div class="flex-1 space-y-1 overflow-y-auto">
        {filtered
          .filter((j) => !j.system?.folder || !journalFolders.some((f) => f.id === j.system?.folder))
          .map((j) => (
            <JournalRow
              key={j.id}
              journal={j}
              isGM={isGM}
              onView={() => setViewing(j)}
              onEdit={() => openEdit(j)}
              onShow={() => showJournalRequest(j.id)}
              onDelete={() => void remove(j.id)}
            />
          ))}
        {filtered.length === 0 && (
          <p class="py-6 text-center text-muted">No hay diarios disponibles.</p>
        )}
      </div>

      {viewing && (
        <div class="rounded border border-white/15 bg-[#12151b] p-2.5 space-y-2">
          <div class="flex items-center justify-between">
            <strong class="text-sm text-white">{viewing.name}</strong>
            <button type="button" onClick={() => setViewing(null)} class="text-muted hover:text-white">
              Cerrar
            </button>
          </div>
          {(viewing.img ?? viewing.system?.img) && (
            <img
              src={viewing.img ?? viewing.system?.img}
              alt={viewing.name}
              class="max-h-40 w-full rounded object-contain bg-black/40"
            />
          )}
          <div
            class="max-h-48 overflow-y-auto text-xs leading-relaxed text-[#d7dbe4]"
            dangerouslySetInnerHTML={{ __html: sanitizeChatHtml(viewing.system?.content ?? "") }}
          />
        </div>
      )}

      {editing && (
        <div class="rounded border border-accent/40 bg-[#14171d] p-2.5 space-y-2">
          <input
            type="text"
            value={name}
            onInput={(e) => setName(e.currentTarget.value)}
            placeholder="Título"
            class="w-full rounded border border-white/10 bg-black/30 px-2 py-1 text-xs text-white"
          />
          {journalFolders.length > 0 && (
            <select
              value={folderId}
              onChange={(e) => setFolderId(e.currentTarget.value)}
              class="w-full rounded border border-white/10 bg-black/30 px-2 py-1 text-xs text-white"
            >
              <option value="">Sin carpeta</option>
              {journalFolders.map((f) => (
                <option key={f.id} value={f.id}>{f.name}</option>
              ))}
            </select>
          )}
          <div class="flex items-center gap-2">
            <input
              type="text"
              value={img}
              onInput={(e) => setImg(e.currentTarget.value)}
              placeholder="URL de imagen (opcional)"
              class="flex-1 rounded border border-white/10 bg-black/30 px-2 py-1 text-xs text-white"
            />
            <label class="cursor-pointer rounded border border-white/15 bg-white/5 px-2 py-1 text-[11px] hover:bg-white/10">
              Subir
              <input type="file" accept="image/*" class="hidden" onChange={(e) => void handleUploadImg(e)} />
            </label>
          </div>
          <textarea
            rows={4}
            value={content}
            onInput={(e) => setContent(e.currentTarget.value)}
            placeholder="Contenido del diario / handout..."
            class="w-full rounded border border-white/10 bg-black/30 px-2 py-1 text-xs text-white"
          />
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

function JournalRow({
  journal,
  isGM,
  onView,
  onEdit,
  onShow,
  onDelete,
}: {
  journal: Journal;
  isGM: boolean;
  onView: () => void;
  onEdit: () => void;
  onShow: () => void;
  onDelete: () => void;
}) {
  return (
    <div class="flex items-center justify-between gap-1 rounded border border-white/10 bg-black/20 px-2 py-1.5 hover:border-white/20">
      <button type="button" onClick={onView} class="flex-1 truncate text-left font-medium text-white hover:text-accent">
        {journal.name}
      </button>
      {isGM && (
        <div class="flex items-center gap-1 text-[10px]">
          <button
            type="button"
            onClick={onShow}
            class="rounded bg-accent/20 px-1.5 py-0.5 text-accent hover:bg-accent/30"
            title="Mostrar a los jugadores"
          >
            Mostrar
          </button>
          <button
            type="button"
            onClick={() => openOwnershipModal(journal.id)}
            class="rounded border border-white/10 px-1.5 py-0.5 text-muted hover:text-white"
            title="Permisos"
          >
            Perm
          </button>
          <button
            type="button"
            onClick={onEdit}
            class="rounded border border-white/10 px-1.5 py-0.5 text-muted hover:text-white"
          >
            Editar
          </button>
          <button
            type="button"
            onClick={onDelete}
            class="rounded border border-red-500/30 px-1.5 py-0.5 text-red-400 hover:bg-red-500/10"
          >
            ×
          </button>
        </div>
      )}
    </div>
  );
}
