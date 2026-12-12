import { Assets, Container, Graphics, Sprite, type Texture } from "pixi.js";

export interface BackgroundHandle {
  destroy: () => void;
}

export function drawColorBackground(
  parent: Container,
  color: number,
  worldWidth: number,
  worldHeight: number,
): BackgroundHandle {
  const container = new Container();
  const graphics = new Graphics();
  graphics.rect(0, 0, worldWidth, worldHeight).fill(color);
  container.addChild(graphics);
  parent.addChildAt(container, 0);
  return {
    destroy: () => {
      parent.removeChild(container);
      container.destroy({ children: true });
    },
  };
}

export async function drawImageBackground(parent: Container, url: string): Promise<BackgroundHandle | null> {
  try {
    const texture = await Assets.load<Texture>(url);
    const sprite = new Sprite(texture);
    sprite.x = 0;
    sprite.y = 0;
    parent.addChildAt(sprite, 0);
    return {
      destroy: () => {
        if (!sprite.destroyed) {
          parent.removeChild(sprite);
          sprite.destroy();
        }
      },
    };
  } catch {
    return null;
  }
}

// background lives at world (0,0) at native size — grid shares origin so they coincide
// automatically when the GM picks the right grid.size. See plan Paso 10 image-upload section.
export async function drawBackground(
  parent: Container,
  background: string | null,
  worldWidth: number,
  worldHeight: number,
): Promise<BackgroundHandle | null> {
  if (!background) return null;
  if (background.startsWith("#")) {
    const color = parseInt(background.slice(1), 16);
    if (!Number.isFinite(color)) return null;
    return drawColorBackground(parent, color, worldWidth, worldHeight);
  }
  return drawImageBackground(parent, background);
}
