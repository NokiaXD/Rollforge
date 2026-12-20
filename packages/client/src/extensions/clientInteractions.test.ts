import { afterEach, describe, expect, it, vi } from "vitest";
import { clearClientHooks, clientHooks } from "./clientHooks";
import { clearKeybindings, dispatchKeybinding, registerKeybinding } from "./clientKeybindings";
import { clearTokenHudButtons, registerTokenHudButton, tokenHudButtons } from "./clientTokenHud";
import { openDocument, openDocuments } from "../state/ui";
import { DOCUMENT_DRAG_MIME, handleSceneCanvasDrop } from "../state/dragDrop";
import { currentSceneId } from "../state/scene";

afterEach(() => {
  clearClientHooks();
  clearKeybindings();
  clearTokenHudButtons();
});

describe("preOpenDocument filter", () => {
  it("cancels opening the core sheet when a filter returns null", async () => {
    const beforeCount = openDocuments.value.length;
    clientHooks.filter("preOpenDocument", () => null);
    await openDocument("actor-pile-1", { tokenId: "tok-1", source: "token-dblclick" });
    expect(openDocuments.value.length).toBe(beforeCount);
    expect(openDocuments.value).not.toContain("actor-pile-1");
  });

  it("opens the document when the filter passes it through", async () => {
    clientHooks.filter("preOpenDocument", (p) => p);
    await openDocument("actor-pc-1", { source: "api" });
    expect(openDocuments.value).toContain("actor-pc-1");
  });
});

describe("preCanvasDrop filter", () => {
  it("cancels default token creation when preCanvasDrop returns null", async () => {
    currentSceneId.value = "scene-1";
    const fetchSpy = vi.fn();
    clientHooks.filter("preCanvasDrop", () => null);

    const payload = { documentId: "item-1", type: "Item", scope: "campaign" as const };
    const event = {
      clientX: 100,
      clientY: 120,
      preventDefault: vi.fn(),
      currentTarget: null,
      dataTransfer: {
        getData: (mime: string) => (mime === DOCUMENT_DRAG_MIME ? JSON.stringify(payload) : ""),
      },
    } as unknown as DragEvent;

    const handled = await handleSceneCanvasDrop(event, fetchSpy as unknown as typeof fetch);
    expect(handled).toBe(true);
    expect(fetchSpy).not.toHaveBeenCalled();
  });
});

describe("clientKeybindings", () => {
  it("ignores editable elements by default and dispatches on non-editable targets", () => {
    const handler = vi.fn();
    const dispose = registerKeybinding({ key: "p", ctrl: true, handler });

    const input = document.createElement("input");
    const blocked = dispatchKeybinding(
      new KeyboardEvent("keydown", { key: "p", ctrlKey: true, bubbles: true }) as KeyboardEvent,
    );
    expect(blocked).toBe(true);
    expect(handler).toHaveBeenCalledTimes(1);

    Object.defineProperty(input, "tagName", { value: "INPUT" });
    const inputEvt = new KeyboardEvent("keydown", { key: "p", ctrlKey: true });
    Object.defineProperty(inputEvt, "target", { value: input });
    expect(dispatchKeybinding(inputEvt)).toBe(false);
    expect(handler).toHaveBeenCalledTimes(1);

    dispose();
    expect(dispatchKeybinding(new KeyboardEvent("keydown", { key: "p", ctrlKey: true }))).toBe(false);
  });
});

describe("clientTokenHud", () => {
  it("registers and disposes token HUD buttons", () => {
    const dispose = registerTokenHudButton("cpr", {
      id: "dv-table",
      label: "DV",
      onClick: () => {},
    });
    expect(tokenHudButtons.value).toHaveLength(1);
    expect(tokenHudButtons.value[0]?.extensionId).toBe("cpr");
    dispose();
    expect(tokenHudButtons.value).toHaveLength(0);
  });
});
