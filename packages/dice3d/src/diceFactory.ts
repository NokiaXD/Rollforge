import {
  BufferGeometry,
  BufferGeometryLoader,
  CanvasTexture,
  Color,
  DoubleSide,
  LinearFilter,
  Mesh,
  MeshPhysicalMaterial,
  MeshStandardMaterial,
  SRGBColorSpace,
  Vector2,
  type Material,
  type Texture,
} from "three";
import { TARGET_D6_EDGE_METERS } from "./constants.js";
import { DICE_MODELS } from "./diceModels.js";
import { DiceColors, DICE_SCALE, type ResolvedTexture } from "./diceColors.js";
import { createBasePresets, D4_TRIPLET_VALUES, type DicePreset, type FaceContent } from "./dicePresets.js";
import type { LoadedSprite } from "./assetsLoader.js";
import { DiceShapeLibrary } from "./shapeLibrary.js";
import type { PhysicsWorkerClient } from "./physicsWorkerClient.js";

export interface ScopedTextureCache {
  textureCube?: Texture;
  [key: string]: unknown;
}

export interface DiceUserConfig {
  colorset: string;
  foreground: string;
  background: string;
  outline: string;
  edge: string;
  texture: string;
  material: string;
  font: string;
  scale: number;
  throwingForce: "weak" | "medium" | "strong";
  speed: number;
  shadows: boolean;
  shadowQuality: "low" | "medium" | "high";
  realisticLighting: boolean;
  ambiance: string;
  postProcessing: boolean;
  bloom: boolean;
  sounds: boolean;
  volume: number;
  soundsSurface: "felt" | "wood" | "metal" | "glass";
  hideAfterMs: number;
  sfxRules: SfxRule[];
}

export interface SfxRule {
  id: string;
  diceType: string;
  condition: string; // e.g. "20", "1", ">=19"
  effect: "confetti1" | "confetti2" | "confetti3" | "sparkles" | "spiral" | "vortex" | "impact" | "outline" | "epicwin" | "epicfail";
  color: string;
}

export const DEFAULT_DICE_CONFIG: DiceUserConfig = {
  colorset: "radiant",
  foreground: "#ffffff",
  background: "#111827",
  outline: "#000000",
  edge: "",
  texture: "none",
  material: "auto",
  font: "Arial",
  scale: 1,
  throwingForce: "medium",
  speed: 1,
  shadows: true,
  shadowQuality: "medium",
  realisticLighting: true,
  ambiance: "foyer_1k",
  postProcessing: false,
  bloom: false,
  sounds: true,
  volume: 0.85,
  soundsSurface: "felt",
  hideAfterMs: 4500,
  sfxRules: [
    { id: "crit20", diceType: "d20", condition: "20", effect: "confetti2", color: "#fbbf24" },
    { id: "fumble1", diceType: "d20", condition: "1", effect: "epicfail", color: "#ef4444" },
  ],
};

interface MaterialSpec {
  type: "standard" | "physical";
  options: Record<string, unknown>;
  scopedOptions: Record<string, unknown>;
}

export interface ResolvedAppearance {
  colorset: string;
  foreground: string;
  background: string;
  outline: string;
  edge: string;
  texture: ResolvedTexture;
  material: string;
  font: string;
  system: string;
}

export class DiceFactory {
  geometries: Record<string, BufferGeometry> = {};
  baseMaterialCache: Record<string, Material> = {};
  materialOptions: Record<string, MaterialSpec> = {};
  presets: Map<string, DicePreset>;
  baseScale = TARGET_D6_EDGE_METERS;
  realisticLighting = true;
  normalMapStrength = 1.5;
  shadows = true;
  shadowQuality: "low" | "medium" | "high" = "medium";
  ambiance = "foyer_1k";
  physicsWorker: PhysicsWorkerClient | null = null;
  private shapesRegisteredInWorker = false;
  private lastWorkerScaleMultiplier = 1;

  constructor(private readonly resolveAssetUrl: (rel: string) => string) {
    this.presets = createBasePresets();
    this.initializeMaterials();
  }

  getPreset(type: string): DicePreset {
    return this.presets.get(type) ?? this.presets.get("d6")!;
  }

  setScale(scale: number): void {
    if (!Number.isFinite(scale) || scale <= 0) return;
    if (Math.abs(this.baseScale - scale) < 1e-9) return;
    this.baseScale = scale;
    for (const key of Object.keys(this.geometries)) {
      this.geometries[key]?.dispose();
      delete this.geometries[key];
    }
    this.shapesRegisteredInWorker = false;
  }

  async ensureWorkerShapes(worker: PhysicsWorkerClient, scaleMultiplier = 1): Promise<void> {
    if (
      this.shapesRegisteredInWorker &&
      this.physicsWorker === worker &&
      Math.abs(this.lastWorkerScaleMultiplier - scaleMultiplier) < 1e-9
    ) {
      return;
    }
    this.physicsWorker = worker;
    const seen = new Set<string>();
    for (const preset of this.presets.values()) {
      if (seen.has(preset.shape)) continue;
      seen.add(preset.shape);
      const def = DiceShapeLibrary.getWorkerDefinition(preset.shape);
      if (!def) continue;
      const radius = preset.scale * this.baseScale * scaleMultiplier;
      await worker.exec("createShape", { name: preset.shape, radius, definition: def });
    }
    this.lastWorkerScaleMultiplier = scaleMultiplier;
    this.shapesRegisteredInWorker = true;
  }

  initializeMaterials(): void {
    this.materialOptions = {
      plastic: {
        type: "standard",
        options: { metalness: this.realisticLighting ? 1 : 0.05, roughness: 0.45 },
        scopedOptions: { roughnessMap: "roughnessMap_plastic", metalnessMap: "roughnessMap_plastic", envMap: true },
      },
      metal: {
        type: "standard",
        options: { metalness: 1, roughness: 0.28 },
        scopedOptions: {
          roughnessMap: "roughnessMap_metal",
          metalnessMap: "roughnessMap_metal",
          normalMap: "normalMap_metal",
          envMap: true,
        },
      },
      wood: {
        type: "standard",
        options: { metalness: this.realisticLighting ? 1 : 0.02, roughness: 0.72 },
        scopedOptions: {
          roughnessMap: "roughnessMap_wood",
          metalnessMap: "roughnessMap_wood",
          normalMap: "normalMap_wood",
          envMap: true,
        },
      },
      stone: {
        type: "standard",
        options: { metalness: this.realisticLighting ? 1 : 0.04, roughness: 0.78 },
        scopedOptions: {
          roughnessMap: "roughnessMap_stone",
          metalnessMap: "roughnessMap_stone",
          normalMap: "normalMap_stone",
          envMap: true,
        },
      },
      glass: {
        type: "physical",
        options: {
          metalness: 0.1,
          roughness: 0.12,
          transmission: 0.72,
          ior: 1.49,
          thickness: TARGET_D6_EDGE_METERS * 1.2,
          side: DoubleSide,
          transparent: true,
          opacity: 0.9,
        },
        scopedOptions: { roughnessMap: "roughnessMap_glass", metalnessMap: "roughnessMap_glass", envMap: true },
      },
      resin: {
        type: "physical",
        options: {
          metalness: 0.1,
          roughness: 0.32,
          transmission: 0.55,
          ior: 1.49,
          thickness: TARGET_D6_EDGE_METERS * 1.2,
          side: DoubleSide,
          transparent: true,
          opacity: 0.92,
        },
        scopedOptions: { roughnessMap: "roughnessMap_resin", metalnessMap: "roughnessMap_resin", envMap: true },
      },
      frosted: {
        type: "physical",
        options: {
          metalness: 0.1,
          roughness: 0.45,
          transmission: 0.5,
          ior: 1.49,
          side: DoubleSide,
          transparent: true,
          opacity: 0.94,
        },
        scopedOptions: { roughnessMap: "roughnessMap_frosted", metalnessMap: "roughnessMap_frosted", envMap: true },
      },
      chrome: {
        type: "standard",
        options: { metalness: 1, roughness: 0.12 },
        scopedOptions: { roughnessMap: "roughnessMap_chrome", metalnessMap: "roughnessMap_chrome", envMap: true },
      },
      pristine: {
        type: "physical",
        options: { metalness: 0, roughness: 0.25, clearcoat: 1, clearcoatRoughness: 0.08 },
        scopedOptions: { envMap: true },
      },
      iridescent: {
        type: "physical",
        options: {
          metalness: 0.9,
          roughness: 0.2,
          iridescence: 1,
          iridescenceIOR: 1.8,
          iridescenceThicknessRange: [300, 700],
        },
        scopedOptions: { roughnessMap: "roughnessMap_iridescent", metalnessMap: "roughnessMap_iridescent", envMap: true },
      },
    };
  }

  resolveAppearance(config: DiceUserConfig, diceType: string): ResolvedAppearance {
    let foreground = config.foreground;
    let background = config.background;
    let outline = config.outline;
    let edge = config.edge;
    let textureName = config.texture;
    let material = config.material;
    let font = config.font || "Arial";

    if (config.colorset && config.colorset !== "custom") {
      const cs = DiceColors.getColorSet(config.colorset);
      if (cs) {
        foreground = Array.isArray(cs.foreground) ? cs.foreground[0]! : cs.foreground;
        background = Array.isArray(cs.background) ? cs.background[0]! : cs.background;
        outline = Array.isArray(cs.outline) ? cs.outline[0]! : cs.outline;
        edge = cs.edge ? (Array.isArray(cs.edge) ? cs.edge[0]! : cs.edge) : "";
        if (!textureName || textureName === "none") {
          textureName = Array.isArray(cs.texture) ? cs.texture[0]! : cs.texture;
        }
        if (material === "auto" && cs.material) {
          material = cs.material;
        }
        if (cs.font) font = cs.font;
      }
    }

    const texture = DiceColors.getTexture(textureName || "none");
    if (material === "auto") {
      material = texture.material || "plastic";
    }

    return {
      colorset: config.colorset,
      foreground,
      background,
      outline,
      edge,
      texture,
      material: material || "plastic",
      font,
      system: "standard",
    };
  }

  disposeCachedMaterials(): void {
    for (const key of Object.keys(this.baseMaterialCache)) {
      const mat = this.baseMaterialCache[key] as MeshStandardMaterial | undefined;
      if (!mat) continue;
      if (mat.map instanceof CanvasTexture) mat.map.dispose();
      if (mat.normalMap instanceof CanvasTexture) mat.normalMap.dispose();
      mat.dispose();
      delete this.baseMaterialCache[key];
    }
  }

  getGeometry(type: string, scaleMultiplier = 1): BufferGeometry {
    const preset = this.getPreset(type);
    const cacheKey = `${preset.shape}_${scaleMultiplier}`;
    if (this.geometries[cacheKey]) return this.geometries[cacheKey]!;

    const rawModel = DICE_MODELS[preset.shape] ?? DICE_MODELS["d6"];
    const loader = new BufferGeometryLoader();
    const geometry = loader.parse(rawModel as Parameters<BufferGeometryLoader["parse"]>[0]);
    const scopedScale = preset.scale * this.baseScale * scaleMultiplier;
    const modelScale = scopedScale / 100;
    geometry.scale(modelScale, modelScale, modelScale);
    if (preset.shape === "d2") {
      geometry.rotateX(Math.PI / 2);
    }
    geometry.computeBoundingSphere();
    this.geometries[cacheKey] = geometry;
    return geometry;
  }

  async create(
    scopedTextureCache: ScopedTextureCache,
    type: string,
    appearance: ResolvedAppearance,
    scaleMultiplier = 1,
  ): Promise<Mesh> {
    const preset = this.getPreset(type);
    if (preset.atlas && typeof preset.labels[0] === "string" && preset.labels[0].endsWith(".webp")) {
      await preset.loadAtlasTextures(this.resolveAssetUrl);
    }

    const geometry = this.getGeometry(type, scaleMultiplier);
    const cacheKey = `${preset.type}_${appearance.colorset}_${appearance.foreground}_${appearance.background}_${appearance.outline}_${appearance.edge}_${appearance.texture.name}_${appearance.material}_${appearance.font}_${this.realisticLighting}`;
    const material = this.createMaterial(scopedTextureCache, cacheKey, preset, appearance);

    const mesh = new Mesh(geometry, material) as Mesh & { shape?: string; notation?: unknown; forcedResult?: number };
    mesh.shape = preset.shape;
    return mesh;
  }

  private createMaterial(
    scopedTextureCache: ScopedTextureCache,
    cacheKey: string,
    diceobj: DicePreset,
    appearance: ResolvedAppearance,
  ): Material {
    if (this.baseMaterialCache[cacheKey]) {
      return this.baseMaterialCache[cacheKey]!;
    }

    const spec = this.materialOptions[appearance.material] ?? this.materialOptions["plastic"]!;
    const opts: Record<string, unknown> = { ...spec.options };

    if (this.realisticLighting) {
      for (const [prop, cacheProp] of Object.entries(spec.scopedOptions)) {
        if (prop === "envMap" && scopedTextureCache.textureCube) {
          opts["envMap"] = scopedTextureCache.textureCube;
        } else if (typeof cacheProp === "string" && scopedTextureCache[cacheProp]) {
          opts[prop] = scopedTextureCache[cacheProp];
        }
      }
    } else if (scopedTextureCache.textureCube) {
      opts["envMap"] = scopedTextureCache.textureCube;
    }

    const { map, normalMap } = this.createTextTexture(diceobj, appearance);
    opts["map"] = map;
    if (normalMap && !opts["normalMap"]) {
      opts["normalMap"] = normalMap;
      opts["normalScale"] = new Vector2(1, 1);
    }

    const mat =
      spec.type === "physical"
        ? new MeshPhysicalMaterial(opts as ConstructorParameters<typeof MeshPhysicalMaterial>[0])
        : new MeshStandardMaterial(opts as ConstructorParameters<typeof MeshStandardMaterial>[0]);

    this.baseMaterialCache[cacheKey] = mat;
    return mat;
  }

  private createTextTexture(
    diceobj: DicePreset,
    appearance: ResolvedAppearance,
  ): { map: CanvasTexture; normalMap: CanvasTexture | null } {
    const labels: FaceContent[] =
      diceobj.shape === "d4"
        ? Array.isArray(diceobj.labels[0])
          ? (diceobj.labels[0] as FaceContent[])
          : [
              "",
              [0, 0, 0],
              ...D4_TRIPLET_VALUES.map((t) => t.map((v) => String(v))),
            ]
        : ["", ...(diceobj.shape === "d2" || diceobj.shape === "d10" ? [] : [""]), ...diceobj.labels];

    let labelsTotal = labels.length;
    const isInherited = ["d3", "d5", "d7"].includes(diceobj.type) || (diceobj.type === "df" && diceobj.shape === "d6");
    if (isInherited) {
      labelsTotal = labelsTotal * 2 - 2;
      if (diceobj.shape === "d2" || diceobj.shape === "d10") labelsTotal += 1;
    }

    const texturesPerLine = Math.ceil(Math.sqrt(labelsTotal));
    const sizeTexture = 256;
    const ts = this.calcTextureSize(Math.sqrt(labelsTotal) * sizeTexture, true);

    const canvas = document.createElement("canvas");
    const ctx = canvas.getContext("2d", { alpha: true })!;
    const canvasBump = document.createElement("canvas");
    const ctxBump = canvasBump.getContext("2d", { alpha: true })!;
    canvas.width = canvas.height = canvasBump.width = canvasBump.height = ts;

    let x = 0;
    let y = 0;
    let onLine = 0;

    const drawTile = (labelIdx: number) => {
      if (onLine === texturesPerLine) {
        y += sizeTexture;
        x = 0;
        onLine = 0;
      }
      this.drawFaceTile(ctx, ctxBump, x, y, sizeTexture, diceobj, labels, labelIdx, appearance);
      onLine++;
      x += sizeTexture;
    };

    for (let i = 0; i < labels.length; i++) {
      drawTile(i);
    }

    if (isInherited) {
      const startI = diceobj.shape === "d2" || diceobj.shape === "d10" ? 1 : 2;
      for (let i = startI; i < labels.length; i++) {
        drawTile(i);
      }
    }

    const map = new CanvasTexture(canvas);
    map.colorSpace = SRGBColorSpace;
    map.minFilter = LinearFilter;
    map.flipY = false;

    const normalCanvas = this.heightCanvasToNormalCanvas(canvasBump, this.normalMapStrength);
    const normalMap = new CanvasTexture(normalCanvas);
    normalMap.flipY = false;
    normalMap.minFilter = LinearFilter;

    return { map, normalMap };
  }

  private drawFaceTile(
    ctx: CanvasRenderingContext2D,
    ctxBump: CanvasRenderingContext2D,
    x: number,
    y: number,
    ts: number,
    diceobj: DicePreset,
    labels: FaceContent[],
    index: number,
    appearance: ResolvedAppearance,
  ): void {
    const backcolor = index > 0 ? appearance.background : appearance.edge || appearance.background;
    const forecolor = appearance.foreground;
    const outlinecolor = appearance.outline;
    const tex = appearance.texture;

    ctx.fillStyle = backcolor;
    ctx.fillRect(x, y, ts, ts);
    ctxBump.fillStyle = "#FFFFFF";
    ctxBump.fillRect(x, y, ts, ts);

    if (index > 0 || tex.composite !== "source-over") {
      if (tex.name && tex.name !== "none" && tex.texture && typeof tex.texture !== "string") {
        ctx.save();
        ctx.beginPath();
        ctx.rect(x, y, ts, ts);
        ctx.clip();
        ctx.globalCompositeOperation = (tex.composite as GlobalCompositeOperation) || "multiply";
        const s = tex.texture;
        ctx.drawImage(s.source, s.frame.x, s.frame.y, s.frame.w, s.frame.h, x, y, ts, ts);
        ctx.restore();

        if (tex.bump && typeof tex.bump !== "string") {
          const b = tex.bump;
          ctxBump.drawImage(b.source, b.frame.x, b.frame.y, b.frame.w, b.frame.h, x, y, ts, ts);
        }
      }
    }

    const content = labels[index];
    if (!content) return;

    ctx.save();
    ctxBump.save();
    ctx.globalCompositeOperation = "source-over";
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    ctxBump.textAlign = "center";
    ctxBump.textBaseline = "middle";

    const fontScale = diceobj.fontScale ?? DICE_SCALE[diceobj.type] ?? DICE_SCALE[diceobj.shape] ?? 1;
    const baseFontSize = diceobj.shape === "d4" ? (ts / 128) * 24 : ts / (1 + 2 * 1.0);
    const fontSize = Math.round(baseFontSize * fontScale);
    const fontStr = `${fontSize}pt ${appearance.font || "Arial"}`;
    ctx.font = fontStr;
    ctxBump.font = fontStr;

    const textYByShape: Record<string, number> = {
      d6: 0.55,
      d8: 0.55,
      d10: 0.65,
      d12: 0.54,
      d20: 0.6,
    };

    if (diceobj.shape === "d4" && Array.isArray(content)) {
      const hw = ts / 2;
      const hh = ts / 2;
      const corners: ReadonlyArray<[number, number]> = [
        [1, 1.13],
        [1.13, 0.87],
        [0.87, 0.87],
      ];
      const cornerOffset = 0.3;
      for (let i = 0; i < content.length; i++) {
        const val = String(content[i] ?? "");
        const corner = corners[i] ?? [1, 1];
        const destX = x + hw * corner[0];
        const destY = y + hh * corner[1] - ts * cornerOffset;
        if (val !== "0") {
          if (outlinecolor && outlinecolor !== "none" && outlinecolor !== backcolor) {
            ctx.strokeStyle = outlinecolor;
            ctx.lineWidth = 5;
            ctx.strokeText(val, destX, destY);
            ctxBump.strokeStyle = "#555555";
            ctxBump.lineWidth = 5;
            ctxBump.strokeText(val, destX, destY);
          }
          ctx.fillStyle = forecolor;
          ctx.fillText(val, destX, destY);
          ctxBump.fillStyle = "#555555";
          ctxBump.fillText(val, destX, destY);
        }
        ctx.translate(hw + x, hh + y);
        ctx.rotate((Math.PI * 2) / 3);
        ctx.translate(-hw - x, -hh - y);
        ctxBump.translate(hw + x, hh + y);
        ctxBump.rotate((Math.PI * 2) / 3);
        ctxBump.translate(-hw - x, -hh - y);
      }
    } else if (typeof content === "object" && "source" in content) {
      const spr = content as LoadedSprite;
      ctx.drawImage(spr.source, spr.frame.x, spr.frame.y, spr.frame.w, spr.frame.h, x, y, ts, ts);
      const bumpSpr = diceobj.bumps[index];
      if (bumpSpr && typeof bumpSpr === "object" && "source" in bumpSpr) {
        const bs = bumpSpr as LoadedSprite;
        ctxBump.drawImage(bs.source, bs.frame.x, bs.frame.y, bs.frame.w, bs.frame.h, x, y, ts, ts);
      }
    } else {
      let text = String(content);
      const hasBothSixAndNine =
        diceobj.labels.includes("6") && diceobj.labels.includes("9");
      if (hasBothSixAndNine && (text === "6" || text === "9")) {
        text = `${text}.`;
      }
      if (text.trim().length > 0) {
        const cx = x + ts / 2;
        const cy = y + ts * (textYByShape[diceobj.shape] ?? 0.5);
        if (outlinecolor && outlinecolor !== "none" && outlinecolor !== backcolor) {
          ctx.strokeStyle = outlinecolor;
          ctx.lineWidth = 5;
          ctx.strokeText(text, cx, cy);
          ctxBump.strokeStyle = "#555555";
          ctxBump.lineWidth = 5;
          ctxBump.strokeText(text, cx, cy);
        }
        ctx.fillStyle = forecolor;
        ctx.fillText(text, cx, cy);
        ctxBump.fillStyle = "#555555";
        ctxBump.fillText(text, cx, cy);
      }
    }

    ctx.restore();
    ctxBump.restore();
  }

  private calcTextureSize(approx: number, powerOfTwo = true): number {
    if (!powerOfTwo) return Math.ceil(approx);
    return Math.pow(2, Math.ceil(Math.log(approx) / Math.LN2));
  }

  private heightCanvasToNormalCanvas(srcCanvas: HTMLCanvasElement, strength: number): HTMLCanvasElement {
    const w = srcCanvas.width;
    const h = srcCanvas.height;
    const srcData = srcCanvas.getContext("2d")!.getImageData(0, 0, w, h).data;
    const heights = new Float32Array(w * h);
    for (let i = 0; i < w * h; i++) {
      heights[i] = srcData[i * 4]! / 255;
    }

    const dstCanvas = document.createElement("canvas");
    dstCanvas.width = w;
    dstCanvas.height = h;
    const dstCtx = dstCanvas.getContext("2d")!;
    const out = dstCtx.createImageData(w, h);
    const d = out.data;

    for (let y = 0; y < h; y++) {
      const ym = y > 0 ? y - 1 : 0;
      const yp = y < h - 1 ? y + 1 : h - 1;
      for (let x = 0; x < w; x++) {
        const xm = x > 0 ? x - 1 : 0;
        const xp = x < w - 1 ? x + 1 : w - 1;
        const dx = (heights[y * w + xp]! - heights[y * w + xm]!) * strength;
        const dy = (heights[yp * w + x]! - heights[ym * w + x]!) * strength;
        const nx = -dx;
        const ny = -dy;
        const nz = 1;
        const invLen = 1 / Math.sqrt(nx * nx + ny * ny + nz * nz);
        const idx = (y * w + x) * 4;
        d[idx] = Math.round((nx * invLen * 0.5 + 0.5) * 255);
        d[idx + 1] = Math.round((ny * invLen * 0.5 + 0.5) * 255);
        d[idx + 2] = Math.round((nz * invLen * 0.5 + 0.5) * 255);
        d[idx + 3] = 255;
      }
    }
    dstCtx.putImageData(out, 0, 0);
    return dstCanvas;
  }
}
