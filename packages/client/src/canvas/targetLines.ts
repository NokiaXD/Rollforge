import { Container, Graphics } from "pixi.js";
import { effect } from "@preact/signals";
import {
  cellSize,
  draggedTokenPosition,
  hoveredTokenId,
  selectedTokenIds,
  targetedTokenIds,
  tokens,
} from "../state/scene";

const TARGET_LINE_COLOR = 0xef4444;
const HOVER_LINE_COLOR = 0x38bdf8;
const TARGET_BACKING_COLOR = 0x0f172a;
const DASH_LENGTH = 10;
const GAP_LENGTH = 8;
const DASH_PERIOD = DASH_LENGTH + GAP_LENGTH;
const DASH_SPEED_PX_PER_SEC = 40;

export interface Point2D {
  x: number;
  y: number;
}

/**
 * Renders animated dashed targeting lines from each selected token (A)
 * to each targeted token (B) on the canvas.
 */
export class TargetLinesOverlay {
  private gfx: Graphics;
  private rafHandle: number | null = null;
  private disposeEffect: () => void;
  private destroyed = false;
  private getSpritePos: (tokenId: string) => Point2D | null;

  constructor(layer: Container, getSpritePos: (tokenId: string) => Point2D | null) {
    this.getSpritePos = getSpritePos;
    this.gfx = new Graphics();
    this.gfx.label = "targetLinesOverlay";
    this.gfx.zIndex = 200;
    this.gfx.eventMode = "none";
    layer.addChild(this.gfx);

    this.disposeEffect = effect(() => {
      const selected = selectedTokenIds.value;
      const targeted = targetedTokenIds.value;
      const hovered = hoveredTokenId.value;
      const tokMap = tokens.value;
      draggedTokenPosition.value;
      cellSize.value;

      const hasPair = this.hasActivePair(selected, targeted, hovered, tokMap);
      if (hasPair) {
        this.draw();
        this.startLoop();
      } else {
        this.stopLoop();
        this.gfx.clear();
      }
    });
  }

  private hasActivePair(
    selected: ReadonlySet<string>,
    targeted: ReadonlySet<string>,
    hovered: string | null,
    tokMap: ReadonlyMap<string, { x: number; y: number }>,
  ): boolean {
    if (selected.size === 0) return false;
    const hasHovered = hovered !== null && tokMap.has(hovered);
    if (targeted.size === 0 && !hasHovered) return false;
    for (const sourceId of selected) {
      if (!tokMap.has(sourceId)) continue;
      if (hasHovered && hovered !== sourceId) return true;
      for (const targetId of targeted) {
        if (sourceId !== targetId && tokMap.has(targetId)) {
          return true;
        }
      }
    }
    return false;
  }

  private startLoop(): void {
    if (this.rafHandle !== null || this.destroyed) return;
    const tick = (now: number) => {
      if (this.destroyed) {
        this.rafHandle = null;
        return;
      }
      if (
        !this.hasActivePair(
          selectedTokenIds.value,
          targetedTokenIds.value,
          hoveredTokenId.value,
          tokens.value,
        )
      ) {
        this.rafHandle = null;
        this.gfx.clear();
        return;
      }
      this.draw(now);
      this.rafHandle = requestAnimationFrame(tick);
    };
    this.rafHandle = requestAnimationFrame(tick);
  }

  private stopLoop(): void {
    if (this.rafHandle !== null) {
      cancelAnimationFrame(this.rafHandle);
      this.rafHandle = null;
    }
  }

  private draw(now = performance.now()): void {
    if (this.destroyed) return;
    this.gfx.clear();

    const selected = selectedTokenIds.value;
    const targeted = targetedTokenIds.value;
    const hovered = hoveredTokenId.value;
    const tokMap = tokens.value;
    if (selected.size === 0) return;

    const phase = ((now / 1000) * DASH_SPEED_PX_PER_SEC) % DASH_PERIOD;

    const drawPair = (sourceId: string, targetId: string, color: number, alphaScale: number) => {
      if (sourceId === targetId) return;
      const tokA = tokMap.get(sourceId);
      const tokB = tokMap.get(targetId);
      if (!tokA || !tokB) return;
      const posA = this.getSpritePos(sourceId) ?? tokA;
      const posB = this.getSpritePos(targetId) ?? tokB;

      const dx = posB.x - posA.x;
      const dy = posB.y - posA.y;
      const dist = Math.hypot(dx, dy);
      if (dist < 4) return;

      const ux = dx / dist;
      const uy = dy / dist;
      const px = -uy;
      const py = ux;

      // Subtle continuous guide underneath
      this.gfx
        .moveTo(posA.x, posA.y)
        .lineTo(posB.x, posB.y)
        .stroke({ color: TARGET_BACKING_COLOR, width: 3.5, alpha: 0.25 * alphaScale, cap: "round" });

      // Animated dashes flowing from A -> B
      for (let d = phase - DASH_PERIOD; d < dist; d += DASH_PERIOD) {
        const segStart = Math.max(0, d);
        const segEnd = Math.min(dist, d + DASH_LENGTH);
        if (segEnd <= segStart + 0.5) continue;
        this.gfx
          .moveTo(posA.x + ux * segStart, posA.y + uy * segStart)
          .lineTo(posA.x + ux * segEnd, posA.y + uy * segEnd);
      }
      this.gfx.stroke({ color, width: 2.5, alpha: 0.95 * alphaScale, cap: "round" });

      // Origin dot at A and directional arrowhead at B
      this.gfx
        .circle(posA.x, posA.y, 3.5)
        .fill({ color, alpha: 0.9 * alphaScale });

      const headLen = Math.min(10, dist * 0.35);
      const headHalfW = headLen * 0.55;
      const baseX = posB.x - ux * headLen;
      const baseY = posB.y - uy * headLen;
      this.gfx
        .moveTo(baseX + px * headHalfW, baseY + py * headHalfW)
        .lineTo(posB.x, posB.y)
        .lineTo(baseX - px * headHalfW, baseY - py * headHalfW)
        .stroke({ color, width: 2.5, alpha: 0.95 * alphaScale, cap: "round", join: "round" });
    };

    for (const sourceId of selected) {
      for (const targetId of targeted) {
        drawPair(sourceId, targetId, TARGET_LINE_COLOR, 1);
      }
      if (hovered && !targeted.has(hovered)) {
        drawPair(sourceId, hovered, HOVER_LINE_COLOR, 0.85);
      }
    }
  }

  destroy(): void {
    if (this.destroyed) return;
    this.destroyed = true;
    this.disposeEffect();
    this.stopLoop();
    this.gfx.parent?.removeChild(this.gfx);
    this.gfx.destroy();
  }
}
