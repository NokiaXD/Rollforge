import { Assets, Container, Graphics, Sprite, type Texture } from "pixi.js";
import type { BackgroundFit } from "@rollforge/protocol";

export interface BackgroundHandle {
  destroy: () => void;
}

export interface BackgroundTransform {
  offsetX?: number;
  offsetY?: number;
  scale?: number;
  fit?: BackgroundFit;
  backgroundColor?: string | null;
}

export interface BackgroundPlacement {
  x: number;
  y: number;
  width: number;
  height: number;
}

/**
 * Computes the final world-space rectangle for a background image texture.
 */
export function computeBackgroundPlacement(
  texWidth: number,
  texHeight: number,
  worldWidth: number,
  worldHeight: number,
  opts: BackgroundTransform = {},
): BackgroundPlacement {
  const safeTexW = texWidth > 0 ? texWidth : worldWidth;
  const safeTexH = texHeight > 0 ? texHeight : worldHeight;
  const fit: BackgroundFit = opts.fit ?? "native";
  const scale = Number.isFinite(opts.scale) && (opts.scale ?? 0) > 0 ? (opts.scale as number) : 1;
  const offsetX = Number.isFinite(opts.offsetX) ? (opts.offsetX as number) : 0;
  const offsetY = Number.isFinite(opts.offsetY) ? (opts.offsetY as number) : 0;

  let baseW = safeTexW;
  let baseH = safeTexH;
  let baseX = 0;
  let baseY = 0;

  if (fit === "cover") {
    const ratio = Math.max(worldWidth / safeTexW, worldHeight / safeTexH);
    baseW = safeTexW * ratio;
    baseH = safeTexH * ratio;
    baseX = (worldWidth - baseW) / 2;
    baseY = (worldHeight - baseH) / 2;
  } else if (fit === "contain") {
    const ratio = Math.min(worldWidth / safeTexW, worldHeight / safeTexH);
    baseW = safeTexW * ratio;
    baseH = safeTexH * ratio;
    baseX = (worldWidth - baseW) / 2;
    baseY = (worldHeight - baseH) / 2;
  } else if (fit === "stretch") {
    baseW = worldWidth;
    baseH = worldHeight;
    baseX = 0;
    baseY = 0;
  }

  // Scale around the center of the base placement for cover/contain/stretch,
  // or from origin (0,0) for native mode so top-left grid alignment stays intuitive.
  if (fit === "native") {
    return {
      x: baseX + offsetX,
      y: baseY + offsetY,
      width: baseW * scale,
      height: baseH * scale,
    };
  }

  const scaledW = baseW * scale;
  const scaledH = baseH * scale;
  return {
    x: baseX + (baseW - scaledW) / 2 + offsetX,
    y: baseY + (baseH - scaledH) / 2 + offsetY,
    width: scaledW,
    height: scaledH,
  };
}

function parseHexColor(value: string | null | undefined): number | null {
  if (!value || !value.startsWith("#")) return null;
  const parsed = parseInt(value.slice(1), 16);
  return Number.isFinite(parsed) ? parsed : null;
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
      if (!container.destroyed) {
        parent.removeChild(container);
        container.destroy({ children: true });
      }
    },
  };
}

export async function drawImageBackground(
  parent: Container,
  url: string,
  worldWidth: number,
  worldHeight: number,
  transform: BackgroundTransform = {},
): Promise<BackgroundHandle | null> {
  try {
    const texture = await Assets.load<Texture>(url);
    const container = new Container();

    const fillColor = parseHexColor(transform.backgroundColor);
    if (fillColor !== null) {
      const backdrop = new Graphics();
      backdrop.rect(0, 0, worldWidth, worldHeight).fill(fillColor);
      container.addChild(backdrop);
    }

    const placement = computeBackgroundPlacement(
      texture.width,
      texture.height,
      worldWidth,
      worldHeight,
      transform,
    );
    const sprite = new Sprite(texture);
    sprite.x = placement.x;
    sprite.y = placement.y;
    sprite.width = placement.width;
    sprite.height = placement.height;
    container.addChild(sprite);

    parent.addChildAt(container, 0);
    return {
      destroy: () => {
        if (!container.destroyed) {
          parent.removeChild(container);
          container.destroy({ children: true });
        }
      },
    };
  } catch {
    return null;
  }
}

export async function drawBackground(
  parent: Container,
  background: string | null,
  worldWidth: number,
  worldHeight: number,
  transform: BackgroundTransform = {},
): Promise<BackgroundHandle | null> {
  if (!background) {
    const fillColor = parseHexColor(transform.backgroundColor);
    if (fillColor !== null) {
      return drawColorBackground(parent, fillColor, worldWidth, worldHeight);
    }
    return null;
  }
  if (background.startsWith("#")) {
    const color = parseHexColor(background);
    if (color === null) return null;
    return drawColorBackground(parent, color, worldWidth, worldHeight);
  }
  return drawImageBackground(parent, background, worldWidth, worldHeight, transform);
}
