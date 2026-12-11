import type { DocumentDragPayload } from "@rollforge/extension-api";
import { getViewport } from "../canvas/currentViewport";
import { createTokenRequest } from "../net/socket";
import { documentTypes } from "./extensionSources";
import { currentSceneId } from "./scene";

export const DOCUMENT_DRAG_MIME = "application/x-rollforge-doc";

export function makeDocumentDraggable(payload: DocumentDragPayload): {
  draggable: true;
  onDragStart: (e: DragEvent) => void;
} {
  return {
    draggable: true,
    onDragStart: (e: DragEvent) => {
      if (!e.dataTransfer) return;
      e.dataTransfer.setData(DOCUMENT_DRAG_MIME, JSON.stringify(payload));
      e.dataTransfer.effectAllowed = "copyMove";
    },
  };
}

export function readDocumentDrop(e: DragEvent): DocumentDragPayload | null {
  const raw = e.dataTransfer?.getData(DOCUMENT_DRAG_MIME);
  if (!raw) return null;
  try {
    const parsed = JSON.parse(raw) as Partial<DocumentDragPayload>;
    if (
      typeof parsed.documentId !== "string" ||
      typeof parsed.type !== "string" ||
      (parsed.scope !== "campaign" && parsed.scope !== "compendium")
    ) {
      return null;
    }
    return {
      documentId: parsed.documentId,
      type: parsed.type,
      scope: parsed.scope,
      ...(typeof parsed.importAs === "string" ? { importAs: parsed.importAs } : {}),
    };
  } catch {
    return null;
  }
}

export function makeDocumentDropZone(
  onDrop: (payload: DocumentDragPayload, e: DragEvent) => void,
): {
  onDragOver: (e: DragEvent) => void;
  onDrop: (e: DragEvent) => void;
} {
  return {
    onDragOver: (e: DragEvent) => {
      if (e.dataTransfer?.types.includes(DOCUMENT_DRAG_MIME)) {
        e.preventDefault();
        e.dataTransfer.dropEffect = "copy";
      }
    },
    onDrop: (e: DragEvent) => {
      const payload = readDocumentDrop(e);
      if (!payload) return;
      e.preventDefault();
      onDrop(payload, e);
    },
  };
}

export async function handleSceneCanvasDrop(
  e: DragEvent,
  fetchImpl: typeof fetch = fetch,
): Promise<boolean> {
  const payload = readDocumentDrop(e);
  const sceneId = currentSceneId.value;
  if (!payload || !sceneId) return false;
  e.preventDefault();

  const targetEl = e.currentTarget as HTMLElement | null;
  const rect = targetEl?.getBoundingClientRect();
  const localPoint = {
    x: rect ? e.clientX - rect.left : e.clientX,
    y: rect ? e.clientY - rect.top : e.clientY,
  };
  const vp = getViewport();
  const world = vp ? vp.toWorld(localPoint) : localPoint;

  let actorId = payload.documentId;
  if (payload.scope === "compendium") {
    const typeEntry = documentTypes.value.find((t) => t.id === payload.type);
    const targetType = payload.importAs ?? typeEntry?.importAs ?? "Actor";
    const newId = `${targetType}-${crypto.randomUUID().slice(0, 8)}`;
    const res = await fetchImpl("/api/documents", {
      method: "POST",
      credentials: "include",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        id: newId,
        type: targetType,
        sourceId: payload.documentId,
      }),
    });
    if (!res.ok) return false;
    const created = (await res.json()) as { id: string };
    actorId = created.id;
  }

  createTokenRequest(sceneId, world.x, world.y, { actorId });
  return true;
}
