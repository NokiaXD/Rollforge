import { AssetsLoader, type LoadedSprite } from "./assetsLoader.js";

export const D4_TRIPLET_VALUES = [
  [2, 4, 3],
  [1, 3, 4],
  [2, 1, 4],
  [1, 2, 3],
];

export type FaceContent = string | LoadedSprite | number | FaceContent[];

export class DicePreset {
  type: string;
  shape: string;
  scale = 1;
  fontScale?: number;
  labels: FaceContent[] = [];
  valueMap: Record<number, number> | null = null;
  values: number[] = [];
  bumps: FaceContent[] = [];
  mass = 300;
  inertia = 13;
  atlas: string | null = null;
  _d4Sources?: { labels?: LoadedSprite[]; bumps?: LoadedSprite[] };

  constructor(type: string, shape = "") {
    this.type = type;
    this.shape = shape || type;
  }

  setValues(min = 1, max = 20, step = 1): void {
    this.values = [];
    for (let i = min; i <= max; i += step) this.values.push(i);
    if (min !== 1 || step !== 1) {
      const map: Record<number, number> = {};
      let count = 1;
      for (let i = min; i <= max; i += step) {
        map[i] = count++;
      }
      this.valueMap = map;
    } else {
      this.valueMap = null;
    }
  }

  faceOf(result: number): number {
    let r = Math.trunc(result);
    if (this.shape === "d10" && r === 0) r = 10;
    return this.valueMap ? (this.valueMap[r] ?? r) : r;
  }

  resultOf(face: number): number {
    const shown = ((face - 1) % this.values.length) + 1;
    if (!this.valueMap) return shown;
    const entry = Object.entries(this.valueMap).find(([, v]) => v === shown);
    return entry ? Number(entry[0]) : shown;
  }

  setLabels(labels: string[]): void {
    this.labels = labels;
  }

  setBumpMaps(bumps: string[]): void {
    this.bumps = bumps;
  }

  setAtlas(atlas: string): void {
    this.atlas = atlas;
  }

  registerFaces(faces: { labels: Record<string, LoadedSprite>; bumps?: Record<string, LoadedSprite> }): void {
    if (this.shape === "d4") this._d4Sources = {};
    for (const kind of ["labels", "bumps"] as const) {
      const group = faces[kind];
      if (!group || Object.keys(group).length === 0) continue;
      const tab: FaceContent[] = [];
      if (this.shape === "d4") {
        const textures = Object.values(group);
        const [a, b, c, d] = textures;
        if (this._d4Sources && a && b && c && d) {
          this._d4Sources[kind] = [a, b, c, d];
          const d4Sources = [a, b, c, d];
          const row0 = D4_TRIPLET_VALUES.map((t) => t.map((v) => d4Sources[v - 1]!));
          tab.push(
            [[], [0, 0, 0], ...row0],
            [[], [0, 0, 0], [b, c, d], [c, a, d], [b, d, a], [c, b, a]],
            [[], [0, 0, 0], [d, c, b], [c, d, a], [d, b, a], [c, a, b]],
            [[], [0, 0, 0], [d, b, c], [a, d, c], [d, a, b], [a, c, b]],
          );
        }
      } else {
        tab.push("");
        if (!["d2", "d10"].includes(this.shape)) tab.push("");
        tab.push(...Object.values(group));
      }
      if (kind === "labels") this.labels = tab;
      else this.bumps = tab;
    }
  }

  async loadAtlasTextures(resolveAssetUrl: (rel: string) => string): Promise<void> {
    if (!this.atlas) return;
    const loader = new AssetsLoader();
    const url = resolveAssetUrl(this.atlas);
    const loaded = await loader.load([url]);
    const atlas = loaded[url] as Record<string, LoadedSprite> | undefined;
    if (!atlas) return;

    const labelsMap: Record<string, LoadedSprite> = {};
    for (const l of this.labels) {
      if (typeof l === "string" && atlas[l]) labelsMap[l] = atlas[l]!;
    }
    const bumpsMap: Record<string, LoadedSprite> = {};
    for (const b of this.bumps) {
      if (typeof b === "string" && atlas[b]) bumpsMap[b] = atlas[b]!;
    }
    if (Object.keys(labelsMap).length > 0) {
      this.registerFaces({ labels: labelsMap, bumps: bumpsMap });
    }
  }
}

export function createBasePresets(): Map<string, DicePreset> {
  const presets = new Map<string, DicePreset>();

  const add = (p: DicePreset) => presets.set(p.type, p);

  let d = new DicePreset("d2");
  d.setLabels(["1", "2"]);
  d.setValues(1, 2);
  d.inertia = 8;
  d.mass = 400;
  d.scale = 0.9;
  add(d);

  d = new DicePreset("dc", "d2");
  d.setAtlas("textures/standard.json");
  d.setLabels(["tail.webp", "heads.webp"]);
  d.setBumpMaps(["tail_bump.webp", "heads_bump.webp"]);
  d.setValues(0, 1);
  d.inertia = 8;
  d.mass = 400;
  d.scale = 0.9;
  add(d);

  d = new DicePreset("d4");
  d.setLabels(["1", "2", "3", "4"]);
  d.setValues(1, 4);
  d.inertia = 5;
  d.scale = 1.2;
  add(d);

  d = new DicePreset("d6");
  d.setLabels(["1", "2", "3", "4", "5", "6"]);
  d.setValues(1, 6);
  d.scale = 0.9;
  add(d);

  d = new DicePreset("d3", "d6");
  d.setLabels(["1", "2", "3"]);
  d.setValues(1, 3);
  d.scale = 0.9;
  add(d);

  d = new DicePreset("df", "d6");
  d.setLabels(["−", " ", "+"]);
  d.setValues(-1, 1);
  d.scale = 0.9;
  add(d);

  d = new DicePreset("d8");
  d.setLabels(["1", "2", "3", "4", "5", "6", "7", "8"]);
  d.setValues(1, 8);
  add(d);

  d = new DicePreset("d10");
  d.setLabels(["1", "2", "3", "4", "5", "6", "7", "8", "9", "10"]);
  d.setValues(1, 10);
  d.mass = 450;
  d.inertia = 9;
  d.scale = 0.9;
  add(d);

  d = new DicePreset("d10u", "d10");
  d.setLabels(["1", "2", "3", "4", "5", "6", "7", "8", "9", "0"]);
  d.setValues(1, 10);
  d.mass = 450;
  d.inertia = 9;
  d.scale = 0.9;
  add(d);

  d = new DicePreset("d5", "d10");
  d.setLabels(["1", "2", "3", "4", "5"]);
  d.setValues(1, 5);
  d.mass = 450;
  d.inertia = 9;
  d.scale = 0.9;
  add(d);

  d = new DicePreset("d100", "d10");
  d.setLabels(["10", "20", "30", "40", "50", "60", "70", "80", "90", "00"]);
  d.setValues(10, 100, 10);
  d.mass = 450;
  d.inertia = 9;
  d.scale = 0.9;
  add(d);

  d = new DicePreset("d1000", "d10");
  d.setLabels(["100", "200", "300", "400", "500", "600", "700", "800", "900", "000"]);
  d.setValues(100, 1000, 100);
  d.mass = 450;
  d.inertia = 9;
  d.scale = 0.9;
  d.fontScale = 0.55;
  add(d);

  d = new DicePreset("d12");
  d.setLabels(["1", "2", "3", "4", "5", "6", "7", "8", "9", "10", "11", "12"]);
  d.setValues(1, 12);
  d.mass = 450;
  d.inertia = 8;
  d.scale = 0.9;
  add(d);

  d = new DicePreset("d20");
  d.setLabels(["1", "2", "3", "4", "5", "6", "7", "8", "9", "10", "11", "12", "13", "14", "15", "16", "17", "18", "19", "20"]);
  d.setValues(1, 20);
  d.mass = 500;
  d.scale = 1;
  d.inertia = 6;
  add(d);

  return presets;
}
