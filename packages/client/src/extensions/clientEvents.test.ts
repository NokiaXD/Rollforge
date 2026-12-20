import { describe, it, expect, beforeEach, vi } from "vitest";
import {
  clearExtensionEvents,
  dispatchExtensionEvent,
  subscribeExtensionEvent,
  unsubscribeExtensionEvent,
} from "./clientEvents";

describe("clientEvents", () => {
  beforeEach(() => {
    clearExtensionEvents();
  });

  it("isolates events by extensionId and event name", () => {
    const a = vi.fn();
    const b = vi.fn();
    subscribeExtensionEvent("ext-a", "notice", a);
    subscribeExtensionEvent("ext-b", "notice", b);

    dispatchExtensionEvent({ extensionId: "ext-a", event: "notice", payload: { text: "hi" } });

    expect(a).toHaveBeenCalledTimes(1);
    expect(a).toHaveBeenCalledWith({ text: "hi" });
    expect(b).not.toHaveBeenCalled();
  });

  it("supports unsubscribe via returned disposer and off()", () => {
    const h1 = vi.fn();
    const h2 = vi.fn();
    const off1 = subscribeExtensionEvent("ext-a", "ping", h1);
    subscribeExtensionEvent("ext-a", "ping", h2);

    off1();
    unsubscribeExtensionEvent("ext-a", "ping", h2);
    dispatchExtensionEvent({ extensionId: "ext-a", event: "ping", payload: 1 });

    expect(h1).not.toHaveBeenCalled();
    expect(h2).not.toHaveBeenCalled();
  });

  it("contains throwing handlers without blocking subsequent listeners", () => {
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    const boom = vi.fn(() => {
      throw new Error("boom");
    });
    const ok = vi.fn();
    subscribeExtensionEvent("ext-a", "evt", boom);
    subscribeExtensionEvent("ext-a", "evt", ok);

    dispatchExtensionEvent({ extensionId: "ext-a", event: "evt", payload: "p" });

    expect(boom).toHaveBeenCalledTimes(1);
    expect(ok).toHaveBeenCalledWith("p");
    warn.mockRestore();
  });
});
