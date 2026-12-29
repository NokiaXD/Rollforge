import { Assets, Container, FederatedPointerEvent, Graphics, Sprite, type Texture } from "pixi.js";
import type { Viewport } from "pixi-viewport";
import { effect } from "@preact/signals";
import type { TileRecord } from "@rollforge/protocol";
import {
  activeCanvasTool,
  currentSceneId,
  selectedTileId,
  viewedScene,
} from "../state/scene";
import { currentUser } from "../state/auth";
import { effectiveIsGM } from "../state/canvasToolbar";
import { sendIntent } from "../net/socket";
import { replaceTile, resizeTileRect, type TileHandle } from "./tileMath";

type DragState =
  | {
      kind: "move";
      tileId: string;
      startWorld: { x: number; y: number };
      origin: { x: number; y: number; w: number; h: number };
      current: { x: number; y: number; w: number; h: number };
    }
  | {
      kind: "resize";
      tileId: string;
      handle: TileHandle;
      startWorld: { x: number; y: number };
      origin: { x: number; y: number; w: number; h: number };
      current: { x: number; y: number; w: number; h: number };
    };

const HANDLE_SIZE = 10;
const HANDLES: TileHandle[] = ["nw", "ne", "sw", "se"];

export class TilesRenderer {
  private sprites = new Map<string, { sprite: Sprite; img: string }>();
  private spriteContainer = new Container();
  private overlay = new Container();
  private selectionFrame = new Graphics();
  private handleGraphics = new Map<TileHandle, Graphics>();
  private layer: Container;
  private viewport: Viewport;
  private dispose: () => void;
  private drag: DragState | null = null;

  constructor(viewport: Viewport, layer: Container) {
    this.viewport = viewport;
    this.layer = layer;
    this.layer.addChild(this.spriteContainer);
    this.layer.addChild(this.overlay);
    this.overlay.addChild(this.selectionFrame);

    for (const h of HANDLES) {
      const g = new Graphics();
      g.eventMode = "static";
      g.cursor = h === "nw" || h === "se" ? "nwse-resize" : "nesw-resize";
      g.on("pointerdown", (e: FederatedPointerEvent) => this.onHandlePointerDown(e, h));
      this.overlay.addChild(g);
      this.handleGraphics.set(h, g);
    }

    this.viewport.on("pointerdown", this.onViewportPointerDown);
    window.addEventListener("keydown", this.onKeyDown);

    this.dispose = effect(() => {
      const scene = viewedScene.value;
      const showGm = effectiveIsGM.value;
      const tilesToolActive = showGm && activeCanvasTool.value === "tiles";
      const selectedId = selectedTileId.value;
      const tiles = scene?.system.tiles ?? [];
      this.reconcile(tiles, showGm, tilesToolActive);
      this.renderSelection(tiles, tilesToolActive ? selectedId : null);
    });
  }

  destroy(): void {
    this.endDrag();
    this.dispose();
    this.viewport.off("pointerdown", this.onViewportPointerDown);
    window.removeEventListener("keydown", this.onKeyDown);
    for (const entry of this.sprites.values()) {
      this.spriteContainer.removeChild(entry.sprite);
      entry.sprite.destroy();
    }
    this.sprites.clear();
    this.layer.removeChild(this.spriteContainer);
    this.layer.removeChild(this.overlay);
    this.spriteContainer.destroy({ children: true });
    this.overlay.destroy({ children: true });
  }

  private onKeyDown = (e: KeyboardEvent) => {
    const tag = (e.target as HTMLElement | null)?.tagName;
    if (
      tag === "INPUT" ||
      tag === "TEXTAREA" ||
      tag === "SELECT" ||
      (e.target as HTMLElement | null)?.isContentEditable
    ) {
      return;
    }
    if (
      (e.key === "Delete" || e.key === "Backspace") &&
      currentUser.value?.role === "GM" &&
      activeCanvasTool.value === "tiles"
    ) {
      const id = selectedTileId.value;
      if (!id) return;
      e.preventDefault();
      sendIntent({
        type: "RemoveSceneAnnotation",
        sceneId: currentSceneId.value,
        target: "tiles",
        itemId: id,
      });
      selectedTileId.value = null;
    }
  };

  private onViewportPointerDown = (e: FederatedPointerEvent) => {
    if (e.button !== 0) return;
    if (currentUser.value?.role !== "GM" || activeCanvasTool.value !== "tiles") return;
    // Sprite & handle listeners stopPropagation(); reaching viewport means empty space.
    selectedTileId.value = null;
  };

  private onTilePointerDown = (e: FederatedPointerEvent, tileId: string) => {
    if (e.button !== 0) return;
    if (currentUser.value?.role !== "GM" || activeCanvasTool.value !== "tiles") return;
    e.stopPropagation();

    const tile = viewedScene.value?.system.tiles?.find((t) => t.id === tileId);
    if (!tile) return;

    selectedTileId.value = tile.id;
    const startWorld = this.viewport.toWorld(e.global);
    this.drag = {
      kind: "move",
      tileId: tile.id,
      startWorld: { x: startWorld.x, y: startWorld.y },
      origin: { x: tile.x, y: tile.y, w: tile.w, h: tile.h },
      current: { x: tile.x, y: tile.y, w: tile.w, h: tile.h },
    };
    this.viewport.plugins.pause("drag");
    this.viewport.on("pointermove", this.onPointerMove);
    this.viewport.once("pointerup", this.onPointerUp);
    this.viewport.once("pointerupoutside", this.onPointerUp);
  };

  private onHandlePointerDown = (e: FederatedPointerEvent, handle: TileHandle) => {
    if (e.button !== 0) return;
    if (currentUser.value?.role !== "GM" || activeCanvasTool.value !== "tiles") return;
    const tileId = selectedTileId.value;
    if (!tileId) return;
    const tile = viewedScene.value?.system.tiles?.find((t) => t.id === tileId);
    if (!tile) return;

    e.stopPropagation();
    const startWorld = this.viewport.toWorld(e.global);
    this.drag = {
      kind: "resize",
      tileId: tile.id,
      handle,
      startWorld: { x: startWorld.x, y: startWorld.y },
      origin: { x: tile.x, y: tile.y, w: tile.w, h: tile.h },
      current: { x: tile.x, y: tile.y, w: tile.w, h: tile.h },
    };
    this.viewport.plugins.pause("drag");
    this.viewport.on("pointermove", this.onPointerMove);
    this.viewport.once("pointerup", this.onPointerUp);
    this.viewport.once("pointerupoutside", this.onPointerUp);
  };

  private onPointerMove = (e: FederatedPointerEvent) => {
    if (!this.drag) return;
    const cur = this.viewport.toWorld(e.global);
    const dx = cur.x - this.drag.startWorld.x;
    const dy = cur.y - this.drag.startWorld.y;

    if (this.drag.kind === "move") {
      this.drag.current = {
        x: Math.round(this.drag.origin.x + dx),
        y: Math.round(this.drag.origin.y + dy),
        w: this.drag.origin.w,
        h: this.drag.origin.h,
      };
    } else {
      this.drag.current = resizeTileRect(
        this.drag.origin,
        this.drag.handle,
        dx,
        dy,
        24,
        e.shiftKey,
      );
    }

    const entry = this.sprites.get(this.drag.tileId);
    if (entry) {
      entry.sprite.x = this.drag.current.x;
      entry.sprite.y = this.drag.current.y;
      entry.sprite.width = this.drag.current.w;
      entry.sprite.height = this.drag.current.h;
    }
    this.drawSelectionRect(this.drag.current);
  };

  private onPointerUp = () => {
    const drag = this.drag;
    this.endDrag();
    if (!drag) return;

    const changed =
      drag.current.x !== drag.origin.x ||
      drag.current.y !== drag.origin.y ||
      drag.current.w !== drag.origin.w ||
      drag.current.h !== drag.origin.h;
    if (!changed) return;

    const scene = viewedScene.value;
    if (!scene) return;
    const tiles = scene.system.tiles ?? [];
    const target = tiles.find((t) => t.id === drag.tileId);
    if (!target) return;

    const updated: TileRecord = {
      ...target,
      x: drag.current.x,
      y: drag.current.y,
      w: drag.current.w,
      h: drag.current.h,
    };
    sendIntent({
      type: "UpdateSceneLayer",
      sceneId: scene.id,
      patch: { tiles: replaceTile(tiles, updated) },
    });
  };

  private endDrag(): void {
    if (!this.drag) return;
    this.drag = null;
    this.viewport.off("pointermove", this.onPointerMove);
    this.viewport.off("pointerup", this.onPointerUp);
    this.viewport.off("pointerupoutside", this.onPointerUp);
    this.viewport.plugins.resume("drag");
  }

  private renderSelection(tiles: TileRecord[], selectedId: string | null): void {
    if (!selectedId) {
      this.selectionFrame.clear();
      for (const g of this.handleGraphics.values()) {
        g.clear();
        g.visible = false;
      }
      return;
    }
    const tile = tiles.find((t) => t.id === selectedId);
    if (!tile) {
      this.selectionFrame.clear();
      for (const g of this.handleGraphics.values()) {
        g.clear();
        g.visible = false;
      }
      return;
    }
    this.drawSelectionRect(tile);
  }

  private drawSelectionRect(rect: { x: number; y: number; w: number; h: number }): void {
    this.selectionFrame.clear();
    this.selectionFrame
      .rect(rect.x, rect.y, rect.w, rect.h)
      .stroke({ color: 0x38bdf8, width: 2, alpha: 0.95 });

    const half = HANDLE_SIZE / 2;
    const positions: Record<TileHandle, { x: number; y: number }> = {
      nw: { x: rect.x, y: rect.y },
      ne: { x: rect.x + rect.w, y: rect.y },
      sw: { x: rect.x, y: rect.y + rect.h },
      se: { x: rect.x + rect.w, y: rect.y + rect.h },
    };

    for (const h of HANDLES) {
      const g = this.handleGraphics.get(h);
      if (!g) continue;
      const p = positions[h];
      g.clear();
      g.rect(p.x - half, p.y - half, HANDLE_SIZE, HANDLE_SIZE)
        .fill({ color: 0xffffff })
        .stroke({ color: 0x0ea5e9, width: 2 });
      g.visible = true;
    }
  }

  private applySpriteInteractivity(sprite: Sprite, tileId: string, interactive: boolean): void {
    sprite.eventMode = interactive ? "static" : "none";
    sprite.cursor = interactive ? "move" : "default";
    sprite.removeAllListeners("pointerdown");
    if (interactive) {
      sprite.on("pointerdown", (e: FederatedPointerEvent) => this.onTilePointerDown(e, tileId));
    }
  }

  private reconcile(tiles: TileRecord[], isGM: boolean, interactive: boolean): void {
    const visible = tiles
      .filter((t) => isGM || !t.hidden)
      .slice()
      .sort((a, b) => (a.zIndex ?? 0) - (b.zIndex ?? 0));

    const keep = new Set(visible.map((t) => t.id));
    for (const [id, entry] of this.sprites) {
      if (!keep.has(id)) {
        this.spriteContainer.removeChild(entry.sprite);
        entry.sprite.destroy();
        this.sprites.delete(id);
      }
    }

    for (let i = 0; i < visible.length; i++) {
      const tile = visible[i]!;
      const existing = this.sprites.get(tile.id);
      if (existing && existing.img === tile.img) {
        if (!this.drag || this.drag.tileId !== tile.id) {
          existing.sprite.x = tile.x;
          existing.sprite.y = tile.y;
          existing.sprite.width = tile.w;
          existing.sprite.height = tile.h;
        }
        existing.sprite.alpha = tile.hidden ? 0.45 : 1;
        this.applySpriteInteractivity(existing.sprite, tile.id, interactive);
        this.spriteContainer.setChildIndex(
          existing.sprite,
          Math.min(i, this.spriteContainer.children.length - 1),
        );
        continue;
      }
      if (existing) {
        this.spriteContainer.removeChild(existing.sprite);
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
          const stillInteractive =
            effectiveIsGM.value && activeCanvasTool.value === "tiles";
          this.applySpriteInteractivity(sprite, tile.id, stillInteractive);
          this.spriteContainer.addChild(sprite);
          this.sprites.set(tile.id, { sprite, img: tile.img });
        })
        .catch(() => {});
    }
  }
}
