import type { ClientExtensionAPI } from "@rollforge/extension-api";
import { CPR_ITEM_TYPES, type CprItemType } from "../../shared/datamodels";

const CPR_ITEM_TYPE_SET = new Set<string>(CPR_ITEM_TYPES);

function resolveTargetItemType(rawType: string, importAs?: string): CprItemType | null {
  if (importAs && CPR_ITEM_TYPE_SET.has(importAs)) {
    return importAs as CprItemType;
  }
  const normalized = rawType.replace(/^cpr-compendium-/, "cpr-");
  if (CPR_ITEM_TYPE_SET.has(normalized)) {
    return normalized as CprItemType;
  }
  return null;
}

/**
 * Returns drag-and-drop handlers (`onDragOver`, `onDrop`) so CPR actor sheets
 * accept items dragged from the generic Items or Compendiums directories.
 * Copies the source item (preserving `img`, dropping `system.folder`) without
 * mutating the source document.
 */
export function createActorDropZone(
  api: ClientExtensionAPI,
  actorId: string,
  onAdded: () => Promise<void> | void,
  onError?: (message: string) => void,
) {
  return api.ui.makeDocumentDropZone((payload) => {
    const targetType = resolveTargetItemType(payload.type, payload.importAs);
    if (!targetType) return;

    const source = api.documents.get(payload.documentId);
    if (!source) {
      onError?.("No se encontró el ítem arrastrado.");
      return;
    }

    const rawSys =
      source.system && typeof source.system === "object"
        ? (structuredClone(source.system) as Record<string, unknown>)
        : {};
    delete rawSys["folder"];

    const img =
      typeof source.img === "string" && source.img.length > 0 ? source.img : undefined;

    void (async () => {
      try {
        if (api.rpc) {
          await api.rpc.call("cpr:addItem", {
            actorId,
            type: targetType,
            name: source.name,
            ...(img ? { img } : {}),
            system: rawSys,
          });
        } else {
          const suffix = Math.random().toString(36).slice(2, 10);
          await api.documents.create({
            id: `${targetType}-${suffix}`,
            type: targetType,
            name: source.name,
            parentId: actorId,
            ...(img ? { img } : {}),
            system: rawSys,
          });
        }
        await onAdded();
        api.ui.notify(`Añadido "${source.name}"`);
      } catch (err) {
        onError?.(err instanceof Error ? err.message : "No se pudo añadir el ítem.");
      }
    })();
  });
}
