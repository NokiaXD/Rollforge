import { useEffect, useCallback } from "preact/hooks";
import { FaTriangleExclamation } from "react-icons/fa6";
import { LuX } from "react-icons/lu";
import { folderDeleteConfirm } from "../state/ui";
import { currentUser } from "../state/auth";
import { folders as foldersSignal } from "../state/folders";
import { scenes as scenesSignal } from "../state/scenes";
import { documents as documentsSignal } from "../state/documents";
import { deleteFolderRequest } from "../net/socket";

function scopeLabel(scope: string | undefined): string {
  switch (scope) {
    case "Actor":
      return "actor(es)";
    case "Item":
      return "ítem(s)";
    case "Journal":
      return "diario(s)";
    case "RollTable":
      return "tabla(s)";
    case undefined:
    case "Scene":
      return "escena(s)";
    default:
      return "documento(s)";
  }
}

export function FolderDeleteModal() {
  const folderId = folderDeleteConfirm.value;
  const close = useCallback(() => {
    folderDeleteConfirm.value = null;
  }, []);

  useEffect(() => {
    if (!folderId) return;
    const handleKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") close();
    };
    window.addEventListener("keydown", handleKey);
    return () => window.removeEventListener("keydown", handleKey);
  }, [folderId, close]);

  if (!folderId) return null;
  if (currentUser.value?.role !== "GM") return null;

  const folder = foldersSignal.value.get(folderId);
  if (!folder) return null;

  const scope = folder.system?.scope;
  const isSceneScope = !scope || scope === "Scene";
  const affectedCount = isSceneScope
    ? [...scenesSignal.value.values()].filter((s) => s.system.folder === folderId).length
    : [...documentsSignal.value.values()].filter((d) => {
        if (d.type === "Scene" || d.type === "Folder") return false;
        const sys = d.system as { folder?: unknown } | undefined;
        return sys?.folder === folderId;
      }).length;
  const affectedSubfolders = [...foldersSignal.value.values()].filter(
    (f) => f.id !== folderId && f.system?.parent === folderId,
  );

  return (
    <div class="fixed inset-0 z-50 flex items-center justify-center bg-black/75 p-4 backdrop-blur-xs">
      <div class="flex max-h-[85vh] w-full max-w-md flex-col rounded-lg border border-white/10 bg-[#181a1f] shadow-2xl text-xs text-[#e7e9ee]">
        <header class="flex items-center justify-between border-b border-white/10 px-5 py-3.5 bg-[#14171c] rounded-t-lg">
          <div class="flex items-center gap-2">
            <FaTriangleExclamation className="h-4 w-4 text-amber-400" aria-hidden="true" />
            <h2 class="text-sm font-semibold tracking-wide text-white">Delete folder</h2>
          </div>
          <button type="button" onClick={close} class="rounded p-1 text-muted hover:bg-white/10 hover:text-white" title="Cerrar (Esc)">
            <LuX className="h-3.5 w-3.5" aria-hidden="true" />
          </button>
        </header>
        <div class="flex-1 overflow-y-auto p-5 space-y-3">
          <p>
            ¿Borrar la carpeta <strong class="text-white">"{folder.name}"</strong>?
          </p>
          <ul class="space-y-1 text-[11px] text-muted">
            <li>· {affectedCount} {scopeLabel(scope)} quedarán sin carpeta.</li>
            {affectedSubfolders.length > 0 && (
              <li>· {affectedSubfolders.length} subcarpeta(s) subirán al nivel superior.</li>
            )}
          </ul>
          <p class="text-[11px] text-amber-300/80">Esta acción no se puede deshacer.</p>
        </div>
        <footer class="flex items-center justify-end gap-2 border-t border-white/10 bg-[#14171c] px-5 py-3 rounded-b-lg">
          <button type="button" onClick={close} class="rounded border border-white/10 px-3 py-1 text-xs text-muted hover:text-white">
            Cancel
          </button>
          <button
            type="button"
            onClick={() => {
              deleteFolderRequest(folderId);
              close();
            }}
            class="rounded border border-red-500/40 bg-red-500/15 px-3 py-1 text-xs font-medium text-red-200 hover:bg-red-500/25"
          >
            Delete
          </button>
        </footer>
      </div>
    </div>
  );
}