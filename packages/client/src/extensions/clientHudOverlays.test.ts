import { describe, it, expect, beforeEach } from "vitest";
import type { ClientExtensionAPI } from "@rollforge/extension-api";
import {
  clearHudOverlays,
  listHudOverlaysForSlot,
  registerHudOverlay,
} from "./clientHudOverlays";

const fakeApi = {} as ClientExtensionAPI;
const Stub = () => null;

describe("clientHudOverlays", () => {
  beforeEach(() => {
    clearHudOverlays();
  });

  it("orders overlays within a slot and isolates other slots", () => {
    registerHudOverlay("ext-a", { id: "second", slot: "top-center", order: 20, component: Stub }, fakeApi);
    registerHudOverlay("ext-b", { id: "first", slot: "top-center", order: 5, component: Stub }, fakeApi);
    registerHudOverlay("ext-a", { id: "side", slot: "left", component: Stub }, fakeApi);

    expect(listHudOverlaysForSlot("top-center").map((e) => e.registration.id)).toEqual([
      "first",
      "second",
    ]);
    expect(listHudOverlaysForSlot("left").map((e) => e.registration.id)).toEqual(["side"]);
    expect(listHudOverlaysForSlot("right")).toEqual([]);
  });

  it("disposes registered overlays when calling the returned cleanup function", () => {
    const dispose = registerHudOverlay(
      "ext-a",
      { id: "hud", slot: "bottom-right", component: Stub },
      fakeApi,
    );
    expect(listHudOverlaysForSlot("bottom-right")).toHaveLength(1);
    dispose();
    expect(listHudOverlaysForSlot("bottom-right")).toHaveLength(0);
  });

  it("replaces duplicate extensionId:id registrations cleanly", () => {
    registerHudOverlay("ext-a", { id: "hud", slot: "top-right", order: 1, component: Stub }, fakeApi);
    registerHudOverlay("ext-a", { id: "hud", slot: "top-right", order: 9, component: Stub }, fakeApi);
    const list = listHudOverlaysForSlot("top-right");
    expect(list).toHaveLength(1);
    expect(list[0]?.registration.order).toBe(9);
  });
});
