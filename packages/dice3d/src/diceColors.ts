import { AssetsLoader, type LoadedSprite } from "./assetsLoader.js";
import { TEXTURELIST, COLORSETS, DICE_SCALE, type ColorsetEntry, type TextureEntry } from "./diceColorsData.js";

export { TEXTURELIST, COLORSETS, DICE_SCALE };
export type { ColorsetEntry, TextureEntry };

export interface ResolvedTexture {
  name: string;
  texture: LoadedSprite | "";
  bump: LoadedSprite | "";
  material: string;
  composite: string;
}

export class DiceColors {
  static diceTextures: Record<string, LoadedSprite | ""> = {};
  static diceBumps: Record<string, LoadedSprite | ""> = {};
  static texturesLoaded = false;

  static async loadTextures(resolveAssetUrl: (rel: string) => string): Promise<void> {
    if (DiceColors.texturesLoaded) return;

    const toLoad = new Set<string>();
    const entries = Object.entries(TEXTURELIST);
    for (const [, value] of entries) {
      if (value.atlas) {
        toLoad.add(resolveAssetUrl(value.atlas));
      } else {
        if (value.source) toLoad.add(resolveAssetUrl(value.source));
        if (value.bump) toLoad.add(resolveAssetUrl(value.bump));
      }
    }

    const loader = new AssetsLoader();
    const resources = await loader.load([...toLoad]);

    for (const [key, value] of entries) {
      if (value.atlas) {
        const atlasKey = resolveAssetUrl(value.atlas);
        const atlas = resources[atlasKey] as Record<string, LoadedSprite> | undefined;
        if (atlas) {
          if (value.source && atlas[value.source]) DiceColors.diceTextures[key] = atlas[value.source]!;
          if (value.bump && atlas[value.bump]) DiceColors.diceBumps[key] = atlas[value.bump]!;
        }
      } else {
        if (value.source) {
          const srcKey = resolveAssetUrl(value.source);
          if (resources[srcKey]) DiceColors.diceTextures[key] = resources[srcKey] as LoadedSprite;
        }
        if (value.bump) {
          const bumpKey = resolveAssetUrl(value.bump);
          if (resources[bumpKey]) DiceColors.diceBumps[key] = resources[bumpKey] as LoadedSprite;
        }
      }
    }

    DiceColors.texturesLoaded = true;
  }

  static getTexture(texturename: string): ResolvedTexture {
    if (!texturename || texturename === "none") {
      return { name: "none", texture: "", bump: "", material: "plastic", composite: "source-over" };
    }
    if (texturename === "random") {
      const names = Object.keys(DiceColors.diceTextures);
      if (names.length === 0) {
        return { name: "none", texture: "", bump: "", material: "plastic", composite: "source-over" };
      }
      const pick = names[Math.floor(Math.random() * names.length)]!;
      return DiceColors.getTexture(pick);
    }
    const entry = TEXTURELIST[texturename];
    const tex = DiceColors.diceTextures[texturename];
    if (entry && tex) {
      return {
        name: texturename,
        texture: tex,
        bump: DiceColors.diceBumps[texturename] ?? "",
        material: entry.material ?? "plastic",
        composite: entry.composite ?? "multiply",
      };
    }
    return { name: texturename, texture: "", bump: "", material: "plastic", composite: "source-over" };
  }

  static getColorSet(colorsetId: string): ColorsetEntry | null {
    if (colorsetId === "random") {
      const keys = Object.keys(COLORSETS);
      const pick = keys[Math.floor(Math.random() * keys.length)]!;
      return COLORSETS[pick] ?? null;
    }
    return COLORSETS[colorsetId] ?? null;
  }
}
