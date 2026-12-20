import { useEffect, useMemo, useRef, useState } from "preact/hooks";
import type { Folder, Journal, JournalPage } from "@rollforge/protocol";
import {
  LuBold,
  LuCode,
  LuEye,
  LuFolder,
  LuHeading1,
  LuHeading2,
  LuHeading3,
  LuImage,
  LuItalic,
  LuLink,
  LuList,
  LuListOrdered,
  LuMinus,
  LuPen,
  LuQuote,
  LuShield,
  LuStrikethrough,
  LuTrash2,
  LuUpload,
  LuX,
} from "react-icons/lu";
import { journalModal, journalShareModal, openOwnershipModal } from "../state/ui";
import { documents } from "../state/documents";
import { folders } from "../state/folders";
import { currentUser } from "../state/auth";
import { httpDeleteDocument, httpPatchDocument, httpPostDocument } from "../extensions/documentTransport";
import { listAssets, uploadImage, type AssetInfo } from "../net/uploads";
import { addToast } from "../state/toasts";
import { renderJournalContent } from "./views/journalContent";
import { isImageUrl } from "./sceneFormUtils";

export function JournalModal() {
  const ctx = journalModal.value;
  if (!ctx) return null;

  const isGM = currentUser.value?.role === "GM";
  const doc =
    ctx.mode === "create"
      ? null
      : ((documents.value.get(ctx.journalId) as Journal | undefined) ?? null);

  return (
    <div
      class="fixed inset-0 z-50 flex items-center justify-center bg-black/70 p-4 backdrop-blur-xs"
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) journalModal.value = null;
      }}
    >
      <JournalModalInner
        key={`${ctx.mode}:${ctx.mode === "create" ? (ctx.folderId ?? "") : ctx.journalId}`}
        mode={ctx.mode}
        journal={doc}
        initialFolderId={ctx.mode === "create" ? (ctx.folderId ?? "") : (doc?.system?.folder ?? "")}
        isGM={isGM}
      />
    </div>
  );
}

function JournalModalInner({
  mode,
  journal,
  initialFolderId,
  isGM,
}: {
  mode: "create" | "view" | "edit";
  journal: Journal | null;
  initialFolderId: string;
  isGM: boolean;
}) {
  const initialPages: JournalPage[] =
    mode === "create"
      ? [{ id: "page-1", name: "Página 1", type: "text", content: "", order: 0 }]
      : journal?.system?.pages && journal.system.pages.length > 0
        ? journal.system.pages.map((p, idx) => ({ ...p, order: p.order ?? idx }))
        : [
            {
              id: "page-1",
              name: "Página 1",
              type: "text",
              content: journal?.system?.content ?? "",
              ...(journal?.img || journal?.system?.img ? { img: journal?.img || journal?.system?.img } : {}),
              order: 0,
            },
          ];

  const [pages, setPages] = useState<JournalPage[]>(initialPages);
  const [activePageId, setActivePageId] = useState<string>(initialPages[0]?.id ?? "page-1");
  const activePage = pages.find((p) => p.id === activePageId) ?? pages[0]!;

  const [name, setName] = useState(mode === "create" ? "Nuevo diario" : (journal?.name ?? ""));
  const [content, setContent] = useState(activePage.content);
  const [img, setImg] = useState(activePage.img ?? (mode === "create" ? "" : (journal?.img || journal?.system?.img || "")));
  const [folderId, setFolderId] = useState(initialFolderId);

  const syncCurrentPage = (nextContent: string, nextImg: string) => {
    setPages((prev) =>
      prev.map((p) =>
        p.id === activePage.id
          ? {
              ...p,
              content: nextContent,
              ...(nextImg.trim() ? { img: nextImg.trim() } : { img: "" }),
            }
          : p,
      ),
    );
  };

  const selectPage = (pageId: string) => {
    if (pageId === activePage.id) return;
    const saved = pages.map((p) =>
      p.id === activePage.id ? { ...p, content, ...(img.trim() ? { img: img.trim() } : {}) } : p,
    );
    const target = saved.find((p) => p.id === pageId) ?? saved[0];
    if (!target) return;
    setPages(saved);
    setActivePageId(target.id);
    setContent(target.content);
    setImg(target.img ?? "");
  };

  const addPage = () => {
    const newId = `page-${crypto.randomUUID().slice(0, 8)}`;
    const nextPage: JournalPage = {
      id: newId,
      name: `Página ${pages.length + 1}`,
      type: "text",
      content: "",
      order: pages.length,
    };
    const saved = pages.map((p) =>
      p.id === activePage.id ? { ...p, content, ...(img.trim() ? { img: img.trim() } : {}) } : p,
    );
    setPages([...saved, nextPage]);
    setActivePageId(newId);
    setContent("");
    setImg("");
  };

  const removePage = (pageId: string) => {
    if (pages.length <= 1) return;
    const remaining = pages.filter((p) => p.id !== pageId);
    setPages(remaining);
    if (activePageId === pageId) {
      const next = remaining[0]!;
      setActivePageId(next.id);
      setContent(next.content);
      setImg(next.img ?? "");
    }
  };

  const renameActivePage = (nextName: string) => {
    setPages((prev) => prev.map((p) => (p.id === activePage.id ? { ...p, name: nextName } : p)));
  };
  const [editorTab, setEditorTab] = useState<"write" | "preview">("write");
  const [busy, setBusy] = useState(false);
  const [uploading, setUploading] = useState(false);
  const [dragOver, setDragOver] = useState(false);
  const [galleryOpen, setGalleryOpen] = useState(false);
  const [assets, setAssets] = useState<AssetInfo[]>([]);
  const textareaRef = useRef<HTMLTextAreaElement>(null);
  const fileRef = useRef<HTMLInputElement>(null);

  const journalFolders = useMemo(
    () =>
      [...folders.value.values()]
        .filter((f: Folder) => f.system?.scope === "Journal")
        .sort((a, b) => a.name.localeCompare(b.name)),
    [folders.value],
  );

  const folderName = useMemo(() => {
    const fId = journal?.system?.folder;
    if (!fId) return null;
    return journalFolders.find((f) => f.id === fId)?.name ?? null;
  }, [journal?.system?.folder, journalFolders]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        if (galleryOpen) {
          setGalleryOpen(false);
          return;
        }
        journalModal.value = null;
      }
      if ((e.ctrlKey || e.metaKey) && e.key === "Enter" && (mode === "create" || mode === "edit")) {
        e.preventDefault();
        void save();
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [galleryOpen, mode, name, content, img, folderId, busy]);

  useEffect(() => {
    if (!galleryOpen) return;
    void listAssets()
      .then((list) => setAssets(list.filter((a) => a.kind === "image")))
      .catch(() => setAssets([]));
  }, [galleryOpen]);

  const close = () => {
    journalModal.value = null;
  };

  const save = async () => {
    if (busy || !name.trim()) return;
    setBusy(true);
    try {
      const cleanImg = img.trim();
      const finalPages: JournalPage[] = pages.map((p, idx) =>
        p.id === activePage.id
          ? {
              ...p,
              content,
              order: idx,
              ...(cleanImg ? { img: cleanImg } : {}),
            }
          : { ...p, order: idx },
      );
      const firstPage = finalPages[0];
      const coverImg = (firstPage?.img ?? cleanImg).trim();
      const system: Journal["system"] = {
        content: firstPage?.content ?? content,
        folder: folderId || null,
        pages: finalPages,
        ...(coverImg ? { img: coverImg } : {}),
        ...(journal?.system?.order !== undefined ? { order: journal.system.order } : {}),
      };
      void syncCurrentPage;

      if (mode === "create" || !journal) {
        const newId = `journal-${crypto.randomUUID().slice(0, 8)}`;
        await httpPostDocument({
          id: newId,
          type: "Journal",
          name: name.trim(),
          ...(cleanImg ? { img: cleanImg } : {}),
          system,
          ownership: { default: "NONE" },
        });
        journalModal.value = { mode: "view", journalId: newId };
      } else {
        await httpPatchDocument(journal.id, {
          name: name.trim(),
          // Send empty string explicitly so removing an existing image persists.
          img: cleanImg,
          system,
        });
        journalModal.value = { mode: "view", journalId: journal.id };
      }
    } catch (err) {
      addToast({ text: err instanceof Error ? err.message : "Error al guardar", kind: "error" });
    } finally {
      setBusy(false);
    }
  };

  const handleDelete = async () => {
    if (!journal) return;
    if (!window.confirm(`¿Eliminar el diario "${journal.name}"?`)) return;
    try {
      await httpDeleteDocument(journal.id);
      close();
    } catch (err) {
      addToast({ text: err instanceof Error ? err.message : "Error al eliminar", kind: "error" });
    }
  };

  const uploadFile = async (file: File) => {
    if (!file.type.startsWith("image/")) {
      addToast({ text: "Selecciona un archivo de imagen válido", kind: "error" });
      return;
    }
    setUploading(true);
    try {
      const res = await uploadImage(file);
      setImg(res.url);
    } catch (err) {
      addToast({ text: err instanceof Error ? err.message : "Error al subir imagen", kind: "error" });
    } finally {
      setUploading(false);
    }
  };

  const wrapSelection = (before: string, after: string, fallback: string) => {
    const el = textareaRef.current;
    if (!el) {
      setContent((prev) => `${prev}${before}${fallback}${after}`);
      return;
    }
    const start = el.selectionStart;
    const end = el.selectionEnd;
    const selected = content.slice(start, end) || fallback;
    const next = content.slice(0, start) + before + selected + after + content.slice(end);
    setContent(next);
    requestAnimationFrame(() => {
      el.focus();
      el.setSelectionRange(start + before.length, start + before.length + selected.length);
    });
  };

  const prefixLines = (prefix: string) => {
    const el = textareaRef.current;
    if (!el) {
      setContent((prev) => `${prev}\n${prefix}`);
      return;
    }
    const start = el.selectionStart;
    const end = el.selectionEnd;
    const lineStart = content.lastIndexOf("\n", start - 1) + 1;
    const rawLineEnd = content.indexOf("\n", end);
    const lineEnd = rawLineEnd === -1 ? content.length : rawLineEnd;
    const block = content.slice(lineStart, lineEnd);
    const updated = block
      .split("\n")
      .map((line, i) =>
        prefix === "1. " ? `${i + 1}. ${line.replace(/^\d+\.\s+/, "")}` : `${prefix}${line}`,
      )
      .join("\n");
    const next = content.slice(0, lineStart) + updated + content.slice(lineEnd);
    setContent(next);
    requestAnimationFrame(() => {
      el.focus();
      el.setSelectionRange(lineStart, lineStart + updated.length);
    });
  };

  const previewHtml = useMemo(
    () => renderJournalContent(mode === "view" ? activePage.content : content),
    [mode, activePage.content, content],
  );

  const viewImg = (activePage.img || journal?.img || journal?.system?.img || "").trim();

  if (mode === "view") {
    if (!journal) {
      return (
        <div class="w-full max-w-md rounded-xl border border-white/15 bg-[#181a1f] p-5 text-xs text-[#e7e9ee] shadow-2xl">
          <p class="text-muted">Este diario ya no existe o no tienes acceso.</p>
          <div class="mt-4 flex justify-end">
            <button
              type="button"
              onClick={close}
              class="rounded border border-white/15 px-3 py-1.5 hover:bg-white/10"
            >
              Cerrar
            </button>
          </div>
        </div>
      );
    }

    return (
      <div class="flex max-h-[85vh] w-full max-w-3xl flex-col rounded-xl border border-white/15 bg-[#181a1f] text-xs text-[#e7e9ee] shadow-2xl">
        <header class="flex items-start justify-between gap-3 rounded-t-xl border-b border-white/10 bg-[#14171c] px-5 py-3.5">
          <div class="min-w-0">
            <h2 class="truncate text-base font-semibold text-white">{journal.name}</h2>
            {folderName && (
              <p class="mt-0.5 inline-flex items-center gap-1 text-[11px] text-muted">
                <LuFolder className="h-3 w-3" aria-hidden="true" />
                {folderName}
              </p>
            )}
          </div>
          <div class="flex shrink-0 items-center gap-1">
            {isGM && (
              <>
                <button
                  type="button"
                  onClick={() => {
                    journalShareModal.value = { journalId: journal.id };
                  }}
                  class="inline-flex items-center gap-1 rounded bg-accent/20 px-2.5 py-1 text-[11px] font-medium text-accent hover:bg-accent/30"
                  title="Mostrar a jugadores…"
                >
                  <LuEye className="h-3.5 w-3.5" aria-hidden="true" />
                  Mostrar
                </button>
                <button
                  type="button"
                  onClick={() =>
                    openOwnershipModal({ kind: "document", documentId: journal.id })
                  }
                  class="rounded border border-white/10 p-1.5 text-muted hover:bg-white/10 hover:text-white"
                  title="Permisos"
                >
                  <LuShield className="h-3.5 w-3.5" aria-hidden="true" />
                </button>
                <button
                  type="button"
                  onClick={() => {
                    journalModal.value = { mode: "edit", journalId: journal.id };
                  }}
                  class="rounded border border-white/10 p-1.5 text-muted hover:bg-white/10 hover:text-white"
                  title="Editar diario"
                >
                  <LuPen className="h-3.5 w-3.5" aria-hidden="true" />
                </button>
                <button
                  type="button"
                  onClick={() => void handleDelete()}
                  class="rounded border border-red-500/30 p-1.5 text-red-400 hover:bg-red-500/10"
                  title="Eliminar diario"
                >
                  <LuTrash2 className="h-3.5 w-3.5" aria-hidden="true" />
                </button>
              </>
            )}
            <button
              type="button"
              onClick={close}
              class="ml-1 rounded p-1.5 text-muted hover:bg-white/10 hover:text-white"
              title="Cerrar (Esc)"
            >
              <LuX className="h-4 w-4" aria-hidden="true" />
            </button>
          </div>
        </header>
        <div class="flex flex-1 min-h-0 overflow-hidden">
          {pages.length > 1 && (
            <aside class="w-44 shrink-0 border-r border-white/10 bg-[#14171c]/60 p-2 overflow-y-auto space-y-1">
              {pages.map((p) => (
                <button
                  key={p.id}
                  type="button"
                  onClick={() => selectPage(p.id)}
                  class={`w-full truncate rounded px-2 py-1.5 text-left text-[11px] transition-colors ${
                    p.id === activePage.id
                      ? "bg-accent/20 text-accent font-medium"
                      : "text-muted hover:bg-white/5 hover:text-white"
                  }`}
                >
                  {p.name || "Sin título"}
                </button>
              ))}
            </aside>
          )}
          <div class="custom-scroll flex-1 overflow-y-auto p-6 space-y-4">
            {viewImg && isImageUrl(viewImg) && (
              <div class="overflow-hidden rounded-lg border border-white/10 bg-black/40">
                <img
                  src={viewImg}
                  alt={activePage.name || journal.name}
                  class="max-h-96 w-full object-contain"
                />
              </div>
            )}
            {previewHtml ? (
              <div
                class="journal-prose text-sm leading-relaxed text-[#dfe4ee]"
                dangerouslySetInnerHTML={{ __html: previewHtml }}
              />
            ) : (
              <p class="py-8 text-center text-muted italic">Esta página aún no tiene contenido.</p>
            )}
          </div>
        </div>
      </div>
    );
  }

  return (
    <div class="flex max-h-[88vh] w-full max-w-3xl flex-col rounded-xl border border-white/15 bg-[#181a1f] text-xs text-[#e7e9ee] shadow-2xl">
      <header class="flex items-center justify-between gap-3 rounded-t-xl border-b border-white/10 bg-[#14171c] px-5 py-3">
        <h2 class="text-sm font-semibold text-white">
          {mode === "create" ? "Nuevo diario" : `Editar: ${journal?.name ?? ""}`}
        </h2>
        <button
          type="button"
          onClick={close}
          class="rounded p-1 text-muted hover:bg-white/10 hover:text-white"
          title="Cerrar (Esc)"
        >
          <LuX className="h-4 w-4" aria-hidden="true" />
        </button>
      </header>

      <div class="custom-scroll flex-1 overflow-y-auto p-5 space-y-4">
        {/* Title + Folder */}
        <div class="grid grid-cols-1 gap-3 sm:grid-cols-3">
          <label class="flex flex-col gap-1 sm:col-span-2">
            <span class="text-[11px] text-muted">Título</span>
            <input
              type="text"
              value={name}
              onInput={(e) => setName((e.target as HTMLInputElement).value)}
              placeholder="Título del diario o handout"
              class="rounded-md border border-white/10 bg-black/40 px-3 py-1.5 text-sm text-white outline-none focus:border-accent"
              autoFocus
            />
          </label>
          <label class="flex flex-col gap-1">
            <span class="text-[11px] text-muted">Carpeta</span>
            <select
              value={folderId}
              onChange={(e) => setFolderId((e.target as HTMLSelectElement).value)}
              class="custom-select rounded-md border border-white/10 bg-black/40 px-2.5 py-1.5 text-xs text-white outline-none focus:border-accent"
            >
              <option value="">Sin carpeta</option>
              {journalFolders.map((f) => (
                <option key={f.id} value={f.id}>
                  {f.name}
                </option>
              ))}
            </select>
          </label>
        </div>

        {/* Image dropzone / upload / gallery */}
        <div class="space-y-1.5">
          <span class="text-[11px] text-muted">Imagen destacada (opcional)</span>
          <div
            onDragOver={(e) => {
              e.preventDefault();
              setDragOver(true);
            }}
            onDragLeave={() => setDragOver(false)}
            onDrop={(e) => {
              e.preventDefault();
              setDragOver(false);
              const file = e.dataTransfer?.files?.[0];
              if (file) void uploadFile(file);
            }}
            class={`flex items-center gap-3 rounded-lg border border-dashed p-2.5 transition-colors ${
              dragOver
                ? "border-accent bg-accent/10"
                : "border-white/15 bg-black/25"
            }`}
          >
            {img.trim() && isImageUrl(img.trim()) ? (
              <img
                src={img.trim()}
                alt=""
                class="h-14 w-20 shrink-0 rounded border border-white/10 bg-black/40 object-cover"
              />
            ) : (
              <div class="flex h-14 w-20 shrink-0 items-center justify-center rounded border border-white/10 bg-black/40 text-muted/60">
                <LuImage className="h-5 w-5" aria-hidden="true" />
              </div>
            )}
            <div class="min-w-0 flex-1 space-y-1.5">
              <input
                type="text"
                value={img}
                onInput={(e) => setImg((e.target as HTMLInputElement).value)}
                placeholder="URL de imagen (/uploads/..., https://...) o arrastra un archivo"
                class="w-full rounded border border-white/10 bg-black/40 px-2.5 py-1 text-xs text-white outline-none focus:border-accent"
              />
              <div class="flex flex-wrap items-center gap-1.5">
                <input
                  ref={fileRef}
                  type="file"
                  accept="image/*"
                  class="hidden"
                  onChange={(e) => {
                    const input = e.currentTarget as HTMLInputElement;
                    const file = input.files?.[0];
                    if (file) void uploadFile(file);
                    input.value = "";
                  }}
                />
                <button
                  type="button"
                  disabled={uploading}
                  onClick={() => fileRef.current?.click()}
                  class="inline-flex items-center gap-1 rounded border border-white/15 bg-white/5 px-2 py-1 text-[11px] hover:bg-white/10 disabled:opacity-50"
                >
                  <LuUpload className="h-3 w-3" aria-hidden="true" />
                  {uploading ? "Subiendo…" : "Subir"}
                </button>
                <button
                  type="button"
                  onClick={() => setGalleryOpen(!galleryOpen)}
                  class="inline-flex items-center gap-1 rounded border border-white/15 bg-white/5 px-2 py-1 text-[11px] hover:bg-white/10"
                >
                  <LuImage className="h-3 w-3" aria-hidden="true" />
                  Galería
                </button>
                {img.trim() && (
                  <button
                    type="button"
                    onClick={() => setImg("")}
                    class="rounded border border-red-500/30 px-2 py-1 text-[11px] text-red-400 hover:bg-red-500/10"
                  >
                    Quitar imagen
                  </button>
                )}
              </div>
            </div>
          </div>

          {galleryOpen && (
            <div class="rounded-lg border border-white/10 bg-black/40 p-2">
              <div class="mb-1.5 flex items-center justify-between">
                <span class="text-[10px] font-semibold uppercase tracking-wide text-muted">
                  Imágenes subidas ({assets.length})
                </span>
                <button
                  type="button"
                  onClick={() => setGalleryOpen(false)}
                  class="text-[10px] text-muted hover:text-white"
                >
                  Cerrar
                </button>
              </div>
              {assets.length === 0 ? (
                <p class="py-3 text-center text-[11px] text-muted">No hay imágenes en la galería.</p>
              ) : (
                <div class="grid max-h-36 grid-cols-5 gap-1.5 overflow-y-auto">
                  {assets.map((a) => (
                    <button
                      key={a.url}
                      type="button"
                      onClick={() => {
                        setImg(a.url);
                        setGalleryOpen(false);
                      }}
                      title={a.filename}
                      class="aspect-square overflow-hidden rounded border border-white/10 bg-black/50 hover:border-accent"
                    >
                      <img src={a.url} alt={a.filename} class="h-full w-full object-cover" />
                    </button>
                  ))}
                </div>
              )}
            </div>
          )}

          {/* Barra de páginas */}
          <div class="flex flex-wrap items-center gap-1.5 rounded-lg border border-white/10 bg-black/25 p-2">
            {pages.map((p) => (
              <div
                key={p.id}
                class={`inline-flex items-center gap-1 rounded border px-2 py-0.5 text-[11px] ${
                  p.id === activePage.id
                    ? "border-accent/50 bg-accent/20 text-white"
                    : "border-white/10 bg-white/5 text-muted hover:text-white"
                }`}
              >
                <button type="button" onClick={() => selectPage(p.id)} class="max-w-28 truncate">
                  {p.name || "Página"}
                </button>
                {pages.length > 1 && (
                  <button
                    type="button"
                    onClick={() => removePage(p.id)}
                    class="text-red-400 hover:text-red-300"
                    title="Eliminar página"
                  >
                    ×
                  </button>
                )}
              </div>
            ))}
            <button
              type="button"
              onClick={addPage}
              class="rounded border border-dashed border-white/25 px-2 py-0.5 text-[11px] text-accent hover:bg-accent/10"
            >
              + Página
            </button>
            <input
              type="text"
              value={activePage.name}
              onInput={(e) => renameActivePage((e.currentTarget as HTMLInputElement).value)}
              placeholder="Título de página"
              class="ml-auto w-36 rounded border border-white/10 bg-black/30 px-2 py-0.5 text-[11px] text-white"
            />
          </div>
        </div>

        {/* Content editor with Markdown toolbar & preview tab */}
        <div class="overflow-hidden rounded-lg border border-white/10 bg-black/30">
          <div class="flex flex-wrap items-center justify-between gap-2 border-b border-white/10 bg-[#14171c] px-2 py-1.5">
            <div class="flex flex-wrap items-center gap-0.5">
              <ToolbarBtn title="Título 1" onClick={() => prefixLines("# ")}>
                <LuHeading1 className="h-3.5 w-3.5" aria-hidden="true" />
              </ToolbarBtn>
              <ToolbarBtn title="Título 2" onClick={() => prefixLines("## ")}>
                <LuHeading2 className="h-3.5 w-3.5" aria-hidden="true" />
              </ToolbarBtn>
              <ToolbarBtn title="Título 3" onClick={() => prefixLines("### ")}>
                <LuHeading3 className="h-3.5 w-3.5" aria-hidden="true" />
              </ToolbarBtn>
              <div class="mx-1 h-4 w-px bg-white/10" />
              <ToolbarBtn title="Negrita" onClick={() => wrapSelection("**", "**", "texto")}>
                <LuBold className="h-3.5 w-3.5" aria-hidden="true" />
              </ToolbarBtn>
              <ToolbarBtn title="Cursiva" onClick={() => wrapSelection("*", "*", "texto")}>
                <LuItalic className="h-3.5 w-3.5" aria-hidden="true" />
              </ToolbarBtn>
              <ToolbarBtn title="Tachado" onClick={() => wrapSelection("~~", "~~", "texto")}>
                <LuStrikethrough className="h-3.5 w-3.5" aria-hidden="true" />
              </ToolbarBtn>
              <ToolbarBtn title="Código en línea" onClick={() => wrapSelection("`", "`", "código")}>
                <LuCode className="h-3.5 w-3.5" aria-hidden="true" />
              </ToolbarBtn>
              <div class="mx-1 h-4 w-px bg-white/10" />
              <ToolbarBtn title="Cita" onClick={() => prefixLines("> ")}>
                <LuQuote className="h-3.5 w-3.5" aria-hidden="true" />
              </ToolbarBtn>
              <ToolbarBtn title="Lista" onClick={() => prefixLines("- ")}>
                <LuList className="h-3.5 w-3.5" aria-hidden="true" />
              </ToolbarBtn>
              <ToolbarBtn title="Lista numerada" onClick={() => prefixLines("1. ")}>
                <LuListOrdered className="h-3.5 w-3.5" aria-hidden="true" />
              </ToolbarBtn>
              <ToolbarBtn
                title="Enlace"
                onClick={() => wrapSelection("[", "](https://)", "texto")}
              >
                <LuLink className="h-3.5 w-3.5" aria-hidden="true" />
              </ToolbarBtn>
              <ToolbarBtn
                title="Separador"
                onClick={() => setContent((prev) => `${prev}\n\n---\n\n`)}
              >
                <LuMinus className="h-3.5 w-3.5" aria-hidden="true" />
              </ToolbarBtn>
            </div>

            <div class="flex rounded border border-white/10 bg-black/40 p-0.5 text-[11px]">
              <button
                type="button"
                onClick={() => setEditorTab("write")}
                class={`rounded px-2 py-0.5 transition-colors ${
                  editorTab === "write" ? "bg-accent text-white" : "text-muted hover:text-white"
                }`}
              >
                Editar
              </button>
              <button
                type="button"
                onClick={() => setEditorTab("preview")}
                class={`rounded px-2 py-0.5 transition-colors ${
                  editorTab === "preview" ? "bg-accent text-white" : "text-muted hover:text-white"
                }`}
              >
                Vista previa
              </button>
            </div>
          </div>

          {editorTab === "write" ? (
            <textarea
              ref={textareaRef}
              rows={12}
              value={content}
              onInput={(e) => setContent((e.target as HTMLTextAreaElement).value)}
              placeholder="Escribe el contenido del diario (soporta Markdown ligero y HTML seguro)..."
              class="custom-scroll w-full resize-y bg-transparent p-3 font-mono text-xs leading-relaxed text-[#e7e9ee] outline-none placeholder:text-muted/60"
            />
          ) : (
            <div class="custom-scroll min-h-[240px] max-h-[360px] overflow-y-auto p-4 text-sm leading-relaxed text-[#dfe4ee]">
              {previewHtml ? (
                <div dangerouslySetInnerHTML={{ __html: previewHtml }} />
              ) : (
                <p class="py-8 text-center text-xs text-muted italic">Sin contenido para previsualizar.</p>
              )}
            </div>
          )}
        </div>
      </div>

      <footer class="flex items-center justify-between gap-2 rounded-b-xl border-t border-white/10 bg-[#14171c] px-5 py-3">
        <span class="text-[10px] text-muted">Atajo: Ctrl+Enter para guardar</span>
        <div class="flex items-center gap-2">
          <button
            type="button"
            onClick={() =>
              mode === "edit" && journal
                ? (journalModal.value = { mode: "view", journalId: journal.id })
                : close()
            }
            class="rounded-md border border-white/15 px-3 py-1.5 text-xs hover:bg-white/10"
          >
            Cancelar
          </button>
          <button
            type="button"
            disabled={busy || !name.trim()}
            onClick={() => void save()}
            class="rounded-md bg-accent px-4 py-1.5 text-xs font-semibold text-white hover:opacity-90 disabled:opacity-50"
          >
            {busy ? "Guardando…" : "Guardar"}
          </button>
        </div>
      </footer>
    </div>
  );
}

function ToolbarBtn({
  title,
  onClick,
  children,
}: {
  title: string;
  onClick: () => void;
  children: preact.ComponentChildren;
}) {
  return (
    <button
      type="button"
      title={title}
      onClick={onClick}
      class="flex h-6 w-6 items-center justify-center rounded text-[#c8cdd6] hover:bg-white/10 hover:text-white"
    >
      {children}
    </button>
  );
}
