import { Assets, Container, Sprite, type Texture } from "pixi.js";
import { effect } from "@preact/signals";
import type { TileRecord } from "@rollforge/protocol";
import { viewedScene } from "../state/scenes";
import { currentUser } from "../state/auth";

export class TilesRenderer {
  private sprites = new Map<string, { sprite: Sprite; img: string }>();
  private layer: Container;
  private dispose: () => void;

  constructor(layer: Container) {
    this.layer = layer;
    this.dispose = effect(() => {
      const scene = viewedScene.value;
      const isGM = currentUser.value?.role === "GM";
      this.reconcile(scene?.system.tiles ?? [], isGM);
    });
  }

  destroy(): void {
    this.dispose();
    for (const entry of this.sprites.values()) {
      this.layer.removeChild(entry.sprite);
      entry.sprite.destroy();
    }
    this.sprites.clear();
  }

  private reconcile(tiles: TileRecord[], isGM: boolean): void {
    const visible = tiles
      .filter((t) => isGM || !t.hidden)
      .slice()
      .sort((a, b) => (a.zIndex ?? 0) - (b.zIndex ?? 0));

    const keep = new Set(visible.map((t) => t.id));
    for (const [id, entry] of this.sprites) {
      if (!keep.has(id)) {
        this.layer.removeChild(entry.sprite);
        entry.sprite.destroy();
        this.sprites.delete(id);
      }
    }

    for (let i = 0; i < visible.length; i++) {
      const tile = visible[i]!;
      const existing = this.sprites.get(tile.id);
      if (existing && existing.img === tile.img) {
        existing.sprite.x = tile.x;
        existing.sprite.y = tile.y;
        existing.sprite.width = tile.w;
        existing.sprite.height = tile.h;
        existing.sprite.alpha = tile.hidden ? 0.45 : 1;
        this.layer.setChildIndex(existing.sprite, Math.min(i, this.layer.children.length - 1));
        continue;
      }
      if (existing) {
        this.layer.removeChild(existing.sprite);
        existing.sprite.destroy();
        this.sprites.delete(tile.id);
      }
      void Assets.load<Texture>(tile.img)
        .then((texture) => {
          if (!viewedScene.value?.system.tiles?.some((t) => t.id === tile.id)) return;
          const sprite = new Sprite(texture);
          sprite.x = tile.x;
          sprite.y = tile.y;
          sprite.width = tile.w;
          sprite.height = tile.h;
          sprite.alpha = tile.hidden ? 0.45 : 1;
          this.layer.addChild(sprite);
          this.sprites.set(tile.id, { sprite, img: tile.img });
        })
        .catch(() => {});
    }
  }
}
