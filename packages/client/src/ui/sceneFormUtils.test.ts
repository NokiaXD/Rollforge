import { describe, expect, it } from "vitest";
import {
  isHexColor,
  isImageUrl,
  isValidSceneId,
  slugifySceneId,
  tilesForImageSize,
} from "./sceneFormUtils";

describe("sceneFormUtils", () => {
  it("accepts http, https, relative /uploads paths, and data URLs as image URLs", () => {
    expect(isImageUrl("https://example.com/map.png")).toBe(true);
    expect(isImageUrl("http://localhost:3000/uploads/map.jpg")).toBe(true);
    expect(isImageUrl("/uploads/abc123.webp")).toBe(true);
    expect(isImageUrl("data:image/png;base64,iVBOR")).toBe(true);

    expect(isImageUrl("#0f1115")).toBe(false);
    expect(isImageUrl("")).toBe(false);
    expect(isImageUrl("   ")).toBe(false);
  });

  it("validates strict 6-digit hex colors", () => {
    expect(isHexColor("#0f1115")).toBe(true);
    expect(isHexColor("#ABCDEF")).toBe(true);
    expect(isHexColor("#fff")).toBe(false);
    expect(isHexColor("0f1115")).toBe(false);
    expect(isHexColor("/uploads/x.png")).toBe(false);
  });

  it("slugifies names into valid, unique scene IDs", () => {
    const existing = new Set(["callejon-de-watson", "callejon-de-watson-2"]);
    expect(slugifySceneId("Callejón de Watson", new Set())).toBe("callejon-de-watson");
    expect(slugifySceneId("Callejón de Watson", existing)).toBe("callejon-de-watson-3");
    expect(slugifySceneId("   !!!  ", new Set())).toBe("escena");
    expect(isValidSceneId("callejon-de-watson_3")).toBe(true);
    expect(isValidSceneId("tiene espacios")).toBe(false);
  });

  it("computes rounded tile dimensions for an image size", () => {
    expect(tilesForImageSize(2000, 1500, 50)).toEqual({ width: 40, height: 30 });
    expect(tilesForImageSize(1024, 768, 70)).toEqual({ width: 15, height: 11 });
    expect(tilesForImageSize(10, 10, 50)).toEqual({ width: 1, height: 1 });
  });
});
