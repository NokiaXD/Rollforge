import { describe, it, expect, beforeEach, vi } from "vitest";
import { clientHooks, emitClientHook, runClientFilter, clearClientHooks } from "./clientHooks";

describe("clientHooks", () => {
  beforeEach(() => {
    clearClientHooks();
  });

  it("registers, emits, and unregisters notify handlers", async () => {
    const fn = vi.fn();
    clientHooks.on("chatMessage", fn);
    await emitClientHook("chatMessage", { text: "hola" });
    expect(fn).toHaveBeenCalledTimes(1);
    expect(fn).toHaveBeenCalledWith({ text: "hola" });

    clientHooks.off("chatMessage", fn);
    await emitClientHook("chatMessage", { text: "adios" });
    expect(fn).toHaveBeenCalledTimes(1);
  });

  it("isolates throwing handlers so subsequent handlers still run", async () => {
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    const second = vi.fn();
    clientHooks.on("postDiceRoll", () => {
      throw new Error("boom");
    });
    clientHooks.on("postDiceRoll", second);

    await emitClientHook("postDiceRoll", { total: 20 });
    expect(second).toHaveBeenCalledWith({ total: 20 });
    warn.mockRestore();
  });

  it("runs filter handlers by priority and supports null short-circuit", async () => {
    clientHooks.filter("preChatMessage", (v: { text: string }) => ({ text: `${v.text}!` }), { priority: 10 });
    clientHooks.filter("preChatMessage", (v: { text: string }) => ({ text: v.text.toUpperCase() }), { priority: 1 });

    const out = await runClientFilter("preChatMessage", { text: "hola" });
    expect(out).toEqual({ text: "HOLA!" });

    clientHooks.filter("preChatMessage", () => null, { priority: 5 });
    const cancelled = await runClientFilter("preChatMessage", { text: "hola" });
    expect(cancelled).toBeNull();
  });
});
