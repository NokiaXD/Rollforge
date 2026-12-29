import { afterEach, describe, expect, it, vi } from "vitest";
import type {
  ClientCanvasToolRegistration,
  ClientExtensionAPI,
} from "@rollforge/extension-api";
import { activeCanvasTool } from "../state/scene";
import {
  clearExtensionCanvasTools,
  extensionCanvasTools,
  listExtensionToolsForGroup,
  makeExtensionToolId,
  registerCanvasTool,
} from "./clientCanvasTools";

const api = {} as ClientExtensionAPI;
const reg = (over: Partial<ClientCanvasToolRegistration> & { id: string }) =>
  ({ label: over.id, ...over }) as unknown as ClientCanvasToolRegistration;

afterEach(() => {
  activeCanvasTool.value = "select";
  clearExtensionCanvasTools();
});

describe("clientCanvasTools", () => {
  it("registers, replaces by id and unregisters", () => {
    const off = registerCanvasTool("ruler", reg({ id: "ruler" }), api);
    registerCanvasTool("ruler", reg({ id: "ruler" }), api);
    expect(extensionCanvasTools.value).toHaveLength(1);
    expect(extensionCanvasTools.value[0]?.toolId).toBe(makeExtensionToolId("ruler", "ruler"));
    off();
    expect(extensionCanvasTools.value).toHaveLength(1); // stale disposer is a no-op for the replaced entry
  });

  it("filters gmOnly and sorts by order", () => {
    registerCanvasTool("e", reg({ id: "b", group: "interact", order: 20 } as never), api);
    registerCanvasTool("e", reg({ id: "a", group: "interact", order: 10 } as never), api);
    registerCanvasTool("e", reg({ id: "g", group: "interact", gmOnly: true } as never), api);
    expect(listExtensionToolsForGroup("interact", false).map((t) => t.registration.id)).toEqual([
      "a",
      "b",
    ]);
    expect(listExtensionToolsForGroup("interact", true)).toHaveLength(3);
  });

  it("fires onActivate / onDeactivate when the active tool changes", () => {
    const onActivate = vi.fn();
    const onDeactivate = vi.fn();
    registerCanvasTool("e", reg({ id: "t", onActivate, onDeactivate } as never), api);
    activeCanvasTool.value = makeExtensionToolId("e", "t");
    expect(onActivate).toHaveBeenCalledTimes(1);
    activeCanvasTool.value = "select";
    expect(onDeactivate).toHaveBeenCalledTimes(1);
  });

  it("falls back to select when the active tool is unregistered", () => {
    const off = registerCanvasTool("e", reg({ id: "t" }), api);
    activeCanvasTool.value = makeExtensionToolId("e", "t");
    off();
    expect(activeCanvasTool.value).toBe("select");
  });
});
