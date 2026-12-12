export interface LoadedSprite {
  source: HTMLImageElement;
  frame: { x: number; y: number; w: number; h: number };
}

export class AssetsLoader {
  private static cache = new Map<string, Promise<unknown> | unknown>();

  async load(assets: string[]): Promise<Record<string, Record<string, LoadedSprite> | LoadedSprite>> {
    const results = await Promise.all(assets.map((asset) => this.loadAsset(asset)));
    const combined: Record<string, Record<string, LoadedSprite> | LoadedSprite> = {};
    for (const r of results) {
      for (const [k, v] of Object.entries(r)) {
        combined[k] = v;
      }
    }
    return combined;
  }

  async loadAsset(asset: string): Promise<Record<string, Record<string, LoadedSprite> | LoadedSprite>> {
    const cached = AssetsLoader.cache.get(asset);
    if (cached) {
      return (await cached) as Record<string, Record<string, LoadedSprite> | LoadedSprite>;
    }

    const promise = (async () => {
      if (asset.endsWith(".json")) {
        const res = await fetch(asset, { credentials: "include" });
        if (!res.ok) throw new Error(`Failed to load JSON asset: ${asset}`);
        const spritesheet = (await res.json()) as {
          meta: { image: string; related_multi_packs?: string[] };
          frames: Record<string, { frame: { x: number; y: number; w: number; h: number } }>;
        };
        const result = await this.loadSpriteSheet(asset, spritesheet);
        return { [asset]: result };
      }
      const image = await this.loadImage(asset);
      return { [asset]: { source: image, frame: { x: 0, y: 0, w: image.width, h: image.height } } };
    })();

    AssetsLoader.cache.set(asset, promise);
    const resolved = await promise;
    AssetsLoader.cache.set(asset, resolved);
    return resolved;
  }

  private async loadSpriteSheet(
    url: string,
    spritesheet: {
      meta: { image: string; related_multi_packs?: string[] };
      frames: Record<string, { frame: { x: number; y: number; w: number; h: number } }>;
    },
  ): Promise<Record<string, LoadedSprite>> {
    const dirPath = url.substring(0, url.lastIndexOf("/") + 1);
    const image = await this.loadImage(dirPath + spritesheet.meta.image);
    const sprites: Record<string, LoadedSprite> = {};
    for (const [name, info] of Object.entries(spritesheet.frames)) {
      sprites[name] = { source: image, frame: info.frame };
    }
    if (spritesheet.meta.related_multi_packs) {
      await Promise.all(
        spritesheet.meta.related_multi_packs.map(async (pack) => {
          const res = await fetch(dirPath + pack, { credentials: "include" });
          if (!res.ok) return;
          const addSheet = (await res.json()) as typeof spritesheet;
          const addImg = await this.loadImage(dirPath + addSheet.meta.image);
          for (const [name, info] of Object.entries(addSheet.frames)) {
            sprites[name] = { source: addImg, frame: info.frame };
          }
        }),
      );
    }
    return sprites;
  }

  loadImage(url: string): Promise<HTMLImageElement> {
    const cached = AssetsLoader.cache.get(url);
    if (cached) {
      return Promise.resolve(cached as HTMLImageElement);
    }
    return new Promise((resolve, reject) => {
      const img = new Image();
      img.crossOrigin = "Anonymous";
      img.onload = () => {
        AssetsLoader.cache.set(url, img);
        resolve(img);
      };
      img.onerror = () => reject(new Error(`Failed to load image: ${url}`));
      img.src = url;
    });
  }
}
