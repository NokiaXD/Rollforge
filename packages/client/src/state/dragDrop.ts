import type { DocumentDragPayload } from "@rollforge/extension-api";
import type { TileRecord } from "@rollforge/protocol";
import { getViewport } from "../canvas/currentViewport";
import { computeTilePlacement, nextTileZIndex } from "../canvas/tileMath";
import { runClientFilter } from "../extensions/clientHooks";
import { createTokenRequest, sendIntent } from "../net/socket";
import { uploadImage } from "../net/uploads";
import { currentUser } from "./auth";
import { documentTypes } from "./extensionSources";
import {
  activeCanvasTool,
  cellSize,
  currentSceneId,
  selectedTileId,
  viewedScene,
} from "./scene";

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

  const filtered = await runClientFilter("preCanvasDrop", { payload, sceneId, world });
  if (filtered === null) return true;

  let actorId = filtered.payload.documentId;
  if (filtered.payload.scope === "compendium") {
    const typeEntry = documentTypes.value.find((t) => t.id === filtered.payload.type);
    const targetType = filtered.payload.importAs ?? typeEntry?.importAs ?? "Actor";
    const newId = `${targetType}-${crypto.randomUUID().slice(0, 8)}`;
    const res = await fetchImpl("/api/documents", {
      method: "POST",
      credentials: "include",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        id: newId,
        type: targetType,
        sourceId: filtered.payload.documentId,
      }),
    });
    if (!res.ok) return false;
    const created = (await res.json()) as { id: string };
    actorId = created.id;
  }

  createTokenRequest(filtered.sceneId, filtered.world.x, filtered.world.y, { actorId });
  return true;
}

export function hasImageFileDrag(e: DragEvent): boolean {
  const dt = e.dataTransfer;
  if (!dt) return false;
  if (!dt.types.includes("Files")) return false;
  if (dt.items && dt.items.length > 0) {
    for (const item of Array.from(dt.items)) {
      if (item.kind === "file" && item.type.startsWith("image/")) return true;
    }
    // Some browsers omit MIME type during dragover; allow Files cautiously.
    return Array.from(dt.items).every((it) => it.kind === "file" && it.type === "");
  }
  return true;
}

function probeImageSize(url: string): Promise<{ w: number; h: number }> {
  return new Promise((resolve) => {
    const img = new Image();
    img.onload = () =>
      resolve({
        w: img.naturalWidth || 200,
        h: img.naturalHeight || 200,
      });
    img.onerror = () => resolve({ w: 200, h: 200 });
    img.src = url;
  });
}

export async function createTileFromFile(
  file: File,
  worldPoint: { x: number; y: number },
): Promise<boolean> {
  if (currentUser.value?.role !== "GM") return false;
  const sceneId = currentSceneId.value;
  if (!sceneId || !file.type.startsWith("image/")) return false;

  const uploaded = await uploadImage(file);
  const dims = await probeImageSize(uploaded.url);
  const placement = computeTilePlacement(dims.w, dims.h, worldPoint.x, worldPoint.y, cellSize.value);
  const existingTiles = viewedScene.value?.system.tiles ?? [];
  const id = `tile-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 7)}`;

  const tile: TileRecord = {
    id,
    x: placement.x,
    y: placement.y,
    w: placement.w,
    h: placement.h,
    img: uploaded.url,
    zIndex: nextTileZIndex(existingTiles),
  };

  sendIntent({
    type: "AddSceneAnnotation",
    sceneId,
    target: "tiles",
    item: tile,
  });
  activeCanvasTool.value = "tiles";
  selectedTileId.value = id;
  return true;
}

export async function handleImageTileDrop(e: DragEvent): Promise<boolean> {
  if (currentUser.value?.role !== "GM") return false;
  const files = e.dataTransfer?.files;
  if (!files || files.length === 0) return false;
  const imageFiles = Array.from(files).filter((f) => f.type.startsWith("image/"));
  if (imageFiles.length === 0) return false;

  e.preventDefault();
  const targetEl = e.currentTarget as HTMLElement | null;
  const rect = targetEl?.getBoundingClientRect();
  const localPoint = {
    x: rect ? e.clientX - rect.left : e.clientX,
    y: rect ? e.clientY - rect.top : e.clientY,
  };
  const vp = getViewport();
  const world = vp ? vp.toWorld(localPoint) : localPoint;

  for (let i = 0; i < imageFiles.length; i++) {
    const file = imageFiles[i]!;
    await createTileFromFile(file, {
      x: world.x + i * 24,
      y: world.y + i * 24,
    });
  }
  return true;
}
