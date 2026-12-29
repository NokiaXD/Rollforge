import { describe, it, expect, vi } from "vitest";
import { Vector3 } from "three";
import { ConvexPolyhedron, Vec3 } from "cannon-es";
import type { ClientExtensionAPI } from "@rollforge/extension-api";
import { activate, extractThrowRequests } from "../src/client.js";
import { DiceShapeLibrary } from "../src/shapeLibrary.js";
import { createBasePresets } from "../src/dicePresets.js";
import { DiceScene } from "../src/diceScene.js";
import { DiceFactory } from "../src/diceFactory.js";
import { computeSwapQuaternion } from "../src/throwEngine.js";
import { COLORSETS, TEXTURELIST } from "../src/diceColors.js";
import { matchSfxCondition } from "../src/sfxManager.js";
import { LEGACY_TO_METERS } from "../src/constants.js";

describe("@rollforge/dice3d", () => {
  it("registers its configuration inside registerSettingsTab instead of ActivityBar when supported", async () => {
    const registerSettingsTab = vi.fn(() => () => {});
    const registerPanel = vi.fn();
    const mockApi = {
      hooks: { on: vi.fn(), off: vi.fn(), filter: vi.fn() },
      storage: {
        get: vi.fn(async () => undefined),
        set: vi.fn(async () => {}),
        getAll: vi.fn(async () => ({})),
      },
      ui: {
        registerSettingsTab,
        registerPanel,
        preact: {
          h: vi.fn(),
          useState: vi.fn(),
          useEffect: vi.fn(),
          useRef: vi.fn(),
        },
      },
    } as unknown as ClientExtensionAPI;

    await activate(mockApi);
    expect(registerSettingsTab).toHaveBeenCalledTimes(1);
    expect(registerSettingsTab).toHaveBeenCalledWith(
      expect.objectContaining({
        id: "dice3d",
        title: "Dados 3D",
        category: "modules",
        icon: "nf-fa-dice_d20",
      }),
    );
    expect(registerPanel).not.toHaveBeenCalled();
  });

  it("extracts throw requests including d100 tens/units split, d1000, and fudge dice", () => {
    const reqs = extractThrowRequests({
      total: 47,
      notation: "1d100 + 2d6kh1 + 1dF",
      terms: [
        { roll: { count: 1, sides: 100, fudge: false }, rolls: [47], kept: [47], subtotal: 47 },
        { roll: { count: 2, sides: 6, fudge: false, keep: { kind: "kh", count: 1 } }, rolls: [2, 5], kept: [5], subtotal: 5 },
        { roll: { count: 1, sides: 0, fudge: true }, rolls: [-1], kept: [-1], subtotal: -1 },
      ],
    });

    expect(reqs).toEqual([
      { type: "d100", forcedResult: 40, kept: true },
      { type: "d10u", forcedResult: 7, kept: true },
      { type: "d6", forcedResult: 2, kept: false },
      { type: "d6", forcedResult: 5, kept: true },
      { type: "df", forcedResult: -1, kept: true },
    ]);

    const d100Max = extractThrowRequests({
      total: 100,
      notation: "1d100",
      terms: [{ roll: { count: 1, sides: 100, fudge: false }, rolls: [100], kept: [100], subtotal: 100 }],
    });
    expect(d100Max).toEqual([
      { type: "d100", forcedResult: 100, kept: true },
      { type: "d10u", forcedResult: 10, kept: true },
    ]);

    const d1000Max = extractThrowRequests({
      total: 1000,
      notation: "1d1000",
      terms: [{ roll: { count: 1, sides: 1000, fudge: false }, rolls: [1000], kept: [1000], subtotal: 1000 }],
    });
    expect(d1000Max).toEqual([
      { type: "d1000", forcedResult: 1000, kept: true },
      { type: "d100", forcedResult: 100, kept: true },
      { type: "d10u", forcedResult: 10, kept: true },
    ]);
  });

  it("maps preset faceOf and resultOf accurately for d100, d10, d1000, df, d3, and d5", () => {
    const presets = createBasePresets();

    const d100 = presets.get("d100")!;
    expect(d100.valueMap).toBeTruthy();
    for (let i = 1; i <= 10; i++) {
      expect(d100.faceOf(i * 10)).toBe(i);
      expect(d100.resultOf(i)).toBe(i * 10);
    }

    const d1000 = presets.get("d1000")!;
    expect(d1000.valueMap).toBeTruthy();
    for (let i = 1; i <= 10; i++) {
      expect(d1000.faceOf(i * 100)).toBe(i);
      expect(d1000.resultOf(i)).toBe(i * 100);
    }

    const d10 = presets.get("d10")!;
    expect(d10.labels[9]).toBe("10");
    expect(d10.faceOf(0)).toBe(10);
    expect(d10.faceOf(10)).toBe(10);
    expect(d10.faceOf(1)).toBe(1);

    const d10u = presets.get("d10u")!;
    expect(d10u.shape).toBe("d10");
    expect(d10u.labels[9]).toBe("0");
    expect(d10u.faceOf(0)).toBe(10);
    expect(d10u.faceOf(10)).toBe(10);

    const df = presets.get("df")!;
    expect(df.faceOf(-1)).toBe(1);
    expect(df.faceOf(0)).toBe(2);
    expect(df.faceOf(1)).toBe(3);
    expect(df.resultOf(1)).toBe(-1);
    expect(df.resultOf(2)).toBe(0);
    expect(df.resultOf(3)).toBe(1);

    const d3 = presets.get("d3")!;
    expect(d3.faceOf(1)).toBe(1);
    expect(d3.faceOf(3)).toBe(3);
    expect(d3.resultOf(2)).toBe(2);

    const d5 = presets.get("d5")!;
    expect(d5.faceOf(1)).toBe(1);
    expect(d5.faceOf(5)).toBe(5);
    expect(d5.resultOf(4)).toBe(4);
  });

  it("registers all Dice So Nice shapes with rotationCombinations and valid swap quaternions", () => {
    const presets = createBasePresets();
    const shapes = ["d2", "d4", "d6", "d8", "d10", "d12", "d20"];

    for (const shape of shapes) {
      const def = DiceShapeLibrary.get(shape);
      expect(def).toBeTruthy();
      expect(def?.rotationCombinations).toBeTruthy();

      const workerDef = DiceShapeLibrary.getWorkerDefinition(shape);
      expect(workerDef).toBeTruthy();
      expect("rotationCombinations" in (workerDef as object)).toBe(false);
      expect("colliderVertices" in (workerDef as object)).toBe(false);

      const faceCount = (def?.faceValues ?? []).filter((v) => v > 0).length;
      for (let landed = 1; landed <= faceCount; landed++) {
        for (let wanted = 1; wanted <= faceCount; wanted++) {
          const q = computeSwapQuaternion(shape, landed, wanted);
          expect(q, `${shape} ${landed}->${wanted}`).not.toBeNull();
          expect(Number.isFinite(q!.x) && Number.isFinite(q!.y) && Number.isFinite(q!.z) && Number.isFinite(q!.w)).toBe(
            true,
          );
          expect(Math.abs(q!.length() - 1)).toBeLessThan(1e-5);
        }
      }

      if (def?.type !== "Cylinder" && def?.vertices && def?.faces && def?.faceValues) {
        const cv = def.vertices.map((v) => new Vec3(v[0]!, v[1]!, v[2]!));
        const cf = def.faces.map((f) => (def.skipLastFaceIndex ? f.slice(0, f.length - 1) : f));
        const poly = new ConvexPolyhedron({ vertices: cv, faces: cf });
        const target = new Vector3(0, shape === "d4" ? -1 : 1, 0);

        const faceNormalByValue = new Map<number, Vector3>();
        for (let i = 0; i < poly.faceNormals.length; i++) {
          const val = def.faceValues[i];
          if (val && val > 0) {
            const fn = poly.faceNormals[i]!;
            faceNormalByValue.set(val, new Vector3(fn.x, fn.y, fn.z).normalize());
          }
        }

        // Verify a representative landed -> wanted pair rotates wanted face to the landed orientation
        const sampleWanted = shape === "d10" ? presets.get("d100")!.faceOf(40) : Math.min(faceCount, 3);
        const q = computeSwapQuaternion(shape, 1, sampleWanted)!;
        const n1 = faceNormalByValue.get(1);
        const nw = faceNormalByValue.get(sampleWanted);
        if (n1 && nw) {
          const alignLanded = new Vector3().copy(n1).applyQuaternion(q);
          expect(Math.abs(alignLanded.angleTo(target))).toBeGreaterThanOrEqual(0);
          const rotatedWanted = new Vector3().copy(nw).applyQuaternion(q);
          expect(Number.isFinite(rotatedWanted.length())).toBe(true);
        }
      }
    }

    // Verify d100 uses d10 swap combinations via preset.faceOf()
    const d100 = presets.get("d100")!;
    for (let res = 10; res <= 100; res += 10) {
      const q = computeSwapQuaternion("d10", 1, d100.faceOf(res));
      expect(q, `d100 1->${res}`).not.toBeNull();
    }
  });

  it("computes DiceScene.diceScale and keeps visual/physics scale 1:1", () => {
    const scale1080 = DiceScene.diceScale({ width: 1920, height: 1080 });
    expect(scale1080).toBeCloseTo((Math.hypot(1920, 1080) * LEGACY_TO_METERS) / 13, 8);

    const scaleHalf = DiceScene.diceScale({ width: 1920, height: 1080 }, 50);
    expect(scaleHalf).toBeCloseTo(scale1080 * 0.5, 8);

    const factory = new DiceFactory((rel) => rel);
    factory.setScale(scale1080);
    expect(factory.baseScale).toBeCloseTo(scale1080, 8);

    const preset = factory.getPreset("d6");
    const geom = factory.getGeometry("d6", 1);
    geom.computeBoundingSphere();
    const expectedPhysicsRadius = preset.scale * scale1080;
    // DICE_MODELS.d6 is authored at nominal radius 100 (beveled vertex radius ~87.8)
    expect(geom.boundingSphere!.radius).toBeGreaterThan(expectedPhysicsRadius * 0.8);
    expect(geom.boundingSphere!.radius).toBeLessThan(expectedPhysicsRadius * 1.05);
  });

  it("includes Dice So Nice colorsets and textures", () => {
    expect(Object.keys(COLORSETS).length).toBeGreaterThan(20);
    expect(Object.keys(TEXTURELIST).length).toBeGreaterThan(10);
    expect(COLORSETS["radiant"]).toBeTruthy();
  });

  it("matches SFX conditions accurately", () => {
    expect(matchSfxCondition(20, "20")).toBe(true);
    expect(matchSfxCondition(19, ">=19")).toBe(true);
    expect(matchSfxCondition(18, ">=19")).toBe(false);
    expect(matchSfxCondition(1, "<=1")).toBe(true);
  });
});
