import { describe, it, expect, vi } from "vitest";
import { runLayerSafe } from "./safeRender";

describe("runLayerSafe", () => {
  it("runs the layer callback normally when no error occurs", () => {
    let ran = false;
    runLayerSafe("grid", () => {
      ran = true;
    });
    expect(ran).toBe(true);
  });

  it("isolates thrown errors so sibling layers keep rendering", () => {
    const spy = vi.spyOn(console, "error").mockImplementation(() => {});
    try {
      expect(() =>
        runLayerSafe("tiles", () => {
          throw new Error("boom");
        }),
      ).not.toThrow();
      expect(spy).toHaveBeenCalledOnce();
    } finally {
      spy.mockRestore();
    }
  });
});
