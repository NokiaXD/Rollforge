import type { Container } from "pixi.js";
import type { Viewport } from "pixi-viewport";
import { effect } from "@preact/signals";
import type { Intent } from "@rollforge/protocol";
import {
  cellSize,
  currentSceneId,
  focusedTokenId,
  hoveredTokenId,
  onTokenResync,
  selectedTokenIds,
  targetedTokenIds,
  tokens,
  type Token,
} from "../state/scene";
import { clearTargetsRequest, setTargetsRequest, toggleTargetRequest } from "../net/socket";
import { TokenSprite, snapToGrid } from "./tokens";
import { TargetLinesOverlay } from "./targetLines";

export class SceneRenderer {
  private sprites = new Map<string, TokenSprite>();
  private disposers: Array<() => void> = [];
  private viewport: Viewport;
  private tokensLayer: Container;

  constructor(
    viewport: Viewport,
    tokensLayer: Container,
    sendIntent: (i: Intent) => void,
    targetLinesLayer: Container = tokensLayer,
  ) {
    this.viewport = viewport;
    this.tokensLayer = tokensLayer;
    this.tokensLayer.sortableChildren = true;

    const targetLines = new TargetLinesOverlay(targetLinesLayer, (tokenId) => {
      const sprite = this.sprites.get(tokenId);
      if (!sprite) return null;
      return { x: sprite.container.position.x, y: sprite.container.position.y };
    });
    this.disposers.push(() => targetLines.destroy());
    const off = effect(() => {
      this.reconcile(tokens.value, sendIntent);
    });
    this.disposers.push(off);

    const offResync = onTokenResync((tokenId) => {
      const authoritative = tokens.value.get(tokenId);
      if (!authoritative) return;
      this.sprites.get(tokenId)?.resyncFromServer(authoritative);
    });
    this.disposers.push(offResync);

    // Escape clears selection; arrow keys nudge selected tokens on the grid.
    const onKey = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      const tag = target?.tagName;
      if (tag === "INPUT" || tag === "TEXTAREA" || tag === "SELECT" || target?.isContentEditable) {
        return;
      }
      if (e.key === "Escape") {
        focusedTokenId.value = null;
        selectedTokenIds.value = new Set();
        return;
      }
      if (e.key.toLowerCase() === "t" && !e.ctrlKey && !e.metaKey) {
        if (e.altKey) {
          e.preventDefault();
          clearTargetsRequest(currentSceneId.value);
          return;
        }
        const hoveredId = hoveredTokenId.value;
        if (hoveredId) {
          const tok = tokens.value.get(hoveredId);
          if (tok) {
            e.preventDefault();
            toggleTargetRequest(tok.sceneId, tok.id, e.shiftKey);
            return;
          }
        }
        const selected = selectedTokenIds.value;
        if (selected.size === 1) {
          const onlyId = selected.values().next().value;
          const tok = onlyId ? tokens.value.get(onlyId) : undefined;
          if (tok) {
            e.preventDefault();
            toggleTargetRequest(tok.sceneId, tok.id, e.shiftKey);
          }
          return;
        }
        if (selected.size > 1) {
          e.preventDefault();
          if (e.shiftKey) {
            const next = new Set(targetedTokenIds.value);
            for (const id of selected) {
              if (next.has(id)) next.delete(id);
              else next.add(id);
            }
            setTargetsRequest(currentSceneId.value, [...next]);
          } else {
            setTargetsRequest(currentSceneId.value, [...selected]);
          }
          return;
        }
        return;
      }
      let dxCells = 0;
      let dyCells = 0;
      if (e.key === "ArrowLeft") dxCells = -1;
      else if (e.key === "ArrowRight") dxCells = 1;
      else if (e.key === "ArrowUp") dyCells = -1;
      else if (e.key === "ArrowDown") dyCells = 1;
      if (dxCells === 0 && dyCells === 0) return;

      const selected = selectedTokenIds.value;
      if (selected.size === 0) return;
      e.preventDefault();
      const mult = e.shiftKey ? 5 : 1;
      const cell = cellSize.value;
      for (const tokenId of selected) {
        const sprite = this.sprites.get(tokenId);
        const tok = sprite ? sprite.getExpectedToken() : tokens.value.get(tokenId);
        if (!tok) continue;
        const next = snapToGrid(
          tok.x + dxCells * cell * mult,
          tok.y + dyCells * cell * mult,
          cell,
          tok.w,
          tok.h,
        );
        if (sprite) {
          sprite.nudgeTo(next.x, next.y);
        } else {
          sendIntent({
            type: "MoveToken",
            sceneId: tok.sceneId,
            tokenId: tok.id,
            x: next.x,
            y: next.y,
            _rev: tok._rev,
          });
        }
      }
    };
    window.addEventListener("keydown", onKey);
    this.disposers.push(() => window.removeEventListener("keydown", onKey));
  }

  private previewGroupDrag = (leaderId: string, dx: number | null, dy: number | null): void => {
    const selected = selectedTokenIds.value;
    for (const id of selected) {
      if (id === leaderId) continue;
      this.sprites.get(id)?.setPreviewOffset(dx, dy);
    }
  };

  destroy(): void {
    for (const d of this.disposers) d();
    for (const s of this.sprites.values()) s.destroy();
    this.sprites.clear();
  }

  private reconcile(snapshot: Map<string, Token>, sendIntent: (i: Intent) => void): void {
    // Remove sprites whose tokens vanished
    for (const [id, sprite] of this.sprites) {
      if (!snapshot.has(id)) {
        sprite.destroy();
        this.sprites.delete(id);
      }
    }
    // Add or update
    for (const [id, token] of snapshot) {
      let sprite = this.sprites.get(id);
      if (!sprite) {
        sprite = new TokenSprite({
          viewport: this.viewport,
          token,
          sendIntent,
          onGroupDragPreview: this.previewGroupDrag,
        });
        sprite.container.position.set(token.x, token.y);
        this.tokensLayer.addChild(sprite.container);
        this.sprites.set(id, sprite);
      } else {
        sprite.applyRemote(token);
      }
    }
  }
}
