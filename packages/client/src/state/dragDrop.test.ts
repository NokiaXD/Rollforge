import { describe, it, expect, vi, beforeEach } from "vitest";
import {
  DOCUMENT_DRAG_MIME,
  makeDocumentDraggable,
  makeDocumentDropZone,
  readDocumentDrop,
} from "./dragDrop";

describe("dragDrop helpers", () => {
  beforeEach(() => {
    vi.restoreAllMocks();
  });

  it("serializes and parses DocumentDragPayload via makeDocumentDraggable and readDocumentDrop", () => {
    const store = new Map<string, string>();
    const dataTransfer = {
      effectAllowed: "none",
      dropEffect: "none",
      types: [] as string[],
      setData(k: string, v: string) {
        store.set(k, v);
        this.types = [...store.keys()];
      },
      getData(k: string) {
        return store.get(k) ?? "";
      },
    };

    const dragProps = makeDocumentDraggable({
      documentId: "pack-goblin",
      type: "compendium-actor",
      scope: "compendium",
      importAs: "compendium-monster",
    });
    expect(dragProps.draggable).toBe(true);
    dragProps.onDragStart({ dataTransfer } as unknown as DragEvent);
    expect(dataTransfer.effectAllowed).toBe("copyMove");
    expect(store.has(DOCUMENT_DRAG_MIME)).toBe(true);

    const parsed = readDocumentDrop({ dataTransfer } as unknown as DragEvent);
    expect(parsed).toEqual({
      documentId: "pack-goblin",
      type: "compendium-actor",
      scope: "compendium",
      importAs: "compendium-monster",
    });
  });

  it("makeDocumentDropZone invokes onDrop with parsed payload and ignores invalid data", () => {
    const onDrop = vi.fn();
    const zone = makeDocumentDropZone(onDrop);
    const preventDefault = vi.fn();

    zone.onDrop({
      preventDefault,
      dataTransfer: { getData: () => "{bad-json" },
    } as unknown as DragEvent);
    expect(onDrop).not.toHaveBeenCalled();

    const payload = JSON.stringify({ documentId: "item-1", type: "Item", scope: "campaign" });
    zone.onDrop({
      preventDefault,
      dataTransfer: { getData: (k: string) => (k === DOCUMENT_DRAG_MIME ? payload : "") },
    } as unknown as DragEvent);
    expect(preventDefault).toHaveBeenCalledTimes(1);
    expect(onDrop).toHaveBeenCalledWith(
      { documentId: "item-1", type: "Item", scope: "campaign" },
      expect.anything(),
    );
  });
});
