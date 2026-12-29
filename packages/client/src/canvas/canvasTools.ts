import { Container, Graphics, FederatedPointerEvent } from "pixi.js";
import type { Viewport } from "pixi-viewport";
import {
  activeCanvasTool,
  currentSceneId,
  isTokenPointerDown,
  selectedTokenIds,
  tokens,
} from "../state/scene";
import { currentUser } from "../state/auth";
import { documents } from "../state/documents";
import { sendIntent } from "../net/socket";
import { registerKeybinding } from "../extensions/clientKeybindings";

function uid(prefix: string): string {
  return `${prefix}-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 7)}`;
}

export class CanvasToolsController {
  private viewport: Viewport;
  private previewLayer: Container;
  private previewGfx: Graphics;
  private startPt: { x: number; y: number } | null = null;
  private freehandPts: Array<{ x: number; y: number }> = [];
  private activeMode: string | null = null;
  private offDeleteKey: () => void;
  private offBackspaceKey: () => void;

  constructor(viewport: Viewport, previewLayer: Container) {
    this.viewport = viewport;
    this.previewLayer = previewLayer;
    this.previewGfx = new Graphics();
    this.previewLayer.addChild(this.previewGfx);

    this.viewport.on("pointerdown", this.onPointerDown);
    const deleteSelectedTokens = () => {
      if (currentUser.value?.role !== "GM") return;
      if (activeCanvasTool.value === "tiles") return;
      const sel = selectedTokenIds.value;
      if (sel.size === 0) return;
      for (const tokenId of sel) {
        sendIntent({ type: "DeleteToken", sceneId: currentSceneId.value, tokenId });
      }
      selectedTokenIds.value = new Set();
    };
    this.offDeleteKey = registerKeybinding({
      id: "canvas.deleteSelectedTokens",
      label: "Eliminar tokens seleccionados",
      category: "canvas",
      key: "Delete",
      handler: deleteSelectedTokens,
    });
    this.offBackspaceKey = registerKeybinding({
      id: "canvas.deleteSelectedTokens.backspace",
      label: "Eliminar tokens seleccionados",
      category: "canvas",
      key: "Backspace",
      handler: deleteSelectedTokens,
    });
  }

  destroy(): void {
    this.viewport.off("pointerdown", this.onPointerDown);
    this.viewport.off("pointermove", this.onPointerMove);
    this.viewport.off("pointerup", this.onPointerUp);
    this.viewport.off("pointerupoutside", this.onPointerUp);
    this.offDeleteKey();
    this.offBackspaceKey();
    this.previewLayer.removeChild(this.previewGfx);
    this.previewGfx.destroy();
  }

  private onPointerDown = (e: FederatedPointerEvent) => {
    if (e.button !== 0) return;
    const tool = activeCanvasTool.value;
    if (tool === "tiles") return;
    const world = this.viewport.toWorld(e.global);
    const sceneId = currentSceneId.value;
    const isGM = currentUser.value?.role === "GM";

    if (tool === "ping") {
      sendIntent({
        type: "PingCanvas",
        sceneId,
        x: world.x,
        y: world.y,
        ...(isGM && e.shiftKey ? { pull: true } : {}),
      });
      return;
    }

    if (tool === "note") {
      const journals = [...documents.value.values()].filter((d) => d.type === "Journal");
      const hint =
        journals.length > 0
          ? `Texto de la nota (o ID de diario: ${journals.slice(0, 3).map((j) => j.id).join(", ")}):`
          : "Texto de la nota / pin en el mapa:";
      const raw = window.prompt(hint);
      if (!raw || !raw.trim()) return;
      const trimmed = raw.trim();
      const matchedJournal = journals.find(
        (j) => j.id === trimmed || j.name.toLowerCase() === trimmed.toLowerCase(),
      );
      sendIntent({
        type: "AddSceneAnnotation",
        sceneId,
        target: "notes",
        item: {
          id: uid("note"),
          x: world.x,
          y: world.y,
          text: matchedJournal ? matchedJournal.name : trimmed,
          ...(matchedJournal ? { journalId: matchedJournal.id } : {}),
          icon: matchedJournal ? "J" : "N",
          color: "#f59e0b",
          hidden: isGM && e.shiftKey,
        },
      });
      return;
    }

    if (tool === "select") {
      if (isTokenPointerDown(e)) return;
      if (!e.shiftKey) {
        selectedTokenIds.value = new Set();
        return;
      }
      this.activeMode = "marquee";
    } else {
      if ((tool === "fog-reveal" || tool === "fog-hide" || tool === "wall") && !isGM) {
        return;
      }
      this.activeMode = tool;
    }

    this.startPt = { x: world.x, y: world.y };
    this.freehandPts = [{ x: world.x, y: world.y }];
    this.viewport.on("pointermove", this.onPointerMove);
    this.viewport.once("pointerup", this.onPointerUp);
    this.viewport.once("pointerupoutside", this.onPointerUp);
  };

  private onPointerMove = (e: FederatedPointerEvent) => {
    if (!this.startPt || !this.activeMode) return;
    const cur = this.viewport.toWorld(e.global);
    const s = this.startPt;
    const g = this.previewGfx;
    g.clear();

    if (this.activeMode === "marquee" || this.activeMode === "draw-rect" || this.activeMode === "fog-reveal" || this.activeMode === "fog-hide") {
      const x = Math.min(s.x, cur.x);
      const y = Math.min(s.y, cur.y);
      const w = Math.abs(cur.x - s.x);
      const h = Math.abs(cur.y - s.y);
      const color = this.activeMode === "fog-reveal" ? 0x22c55e : this.activeMode === "fog-hide" ? 0xef4444 : 0x38bdf8;
      g.rect(x, y, w, h).fill({ color, alpha: 0.15 }).stroke({ color, width: 2 });
    } else if (this.activeMode === "draw-freehand") {
      this.freehandPts.push({ x: cur.x, y: cur.y });
      if (this.freehandPts.length >= 2) {
        g.moveTo(this.freehandPts[0]!.x, this.freehandPts[0]!.y);
        for (let i = 1; i < this.freehandPts.length; i++) {
          g.lineTo(this.freehandPts[i]!.x, this.freehandPts[i]!.y);
        }
        g.stroke({ color: 0xf59e0b, width: 3 });
      }
    } else if (this.activeMode === "draw-circle" || this.activeMode === "template-circle") {
      const r = Math.hypot(cur.x - s.x, cur.y - s.y);
      g.circle(s.x, s.y, r).fill({ color: 0xf97316, alpha: 0.18 }).stroke({ color: 0xf97316, width: 2 });
    } else if (this.activeMode === "template-cone" || this.activeMode === "template-line" || this.activeMode === "wall") {
      g.moveTo(s.x, s.y).lineTo(cur.x, cur.y).stroke({ color: 0x38bdf8, width: 3 });
    }
  };

  private onPointerUp = (e: FederatedPointerEvent) => {
    this.viewport.off("pointermove", this.onPointerMove);
    this.viewport.off("pointerup", this.onPointerUp);
    this.viewport.off("pointerupoutside", this.onPointerUp);
    this.previewGfx.clear();

    if (!this.startPt || !this.activeMode) return;
    const s = this.startPt;
    const end = this.viewport.toWorld(e.global);
    const mode = this.activeMode;
    this.startPt = null;
    this.activeMode = null;

    const sceneId = currentSceneId.value;
    const minX = Math.min(s.x, end.x);
    const minY = Math.min(s.y, end.y);
    const w = Math.abs(end.x - s.x);
    const h = Math.abs(end.y - s.y);
    const dist = Math.hypot(end.x - s.x, end.y - s.y);

    if (mode === "marquee") {
      const next = new Set<string>();
      for (const tok of tokens.value.values()) {
        if (tok.x >= minX && tok.x <= minX + w && tok.y >= minY && tok.y <= minY + h) {
          next.add(tok.id);
        }
      }
      selectedTokenIds.value = next;
      return;
    }

    if (mode === "draw-freehand" && this.freehandPts.length >= 2) {
      sendIntent({
        type: "AddSceneAnnotation",
        sceneId,
        target: "drawings",
        item: {
          id: uid("draw"),
          kind: "freehand",
          points: this.freehandPts,
          color: 0xf59e0b,
          strokeWidth: 3,
        },
      });
    } else if (mode === "draw-rect" && w > 4 && h > 4) {
      sendIntent({
        type: "AddSceneAnnotation",
        sceneId,
        target: "drawings",
        item: { id: uid("draw"), kind: "rect", x: minX, y: minY, w, h, color: 0xf59e0b, strokeWidth: 3 },
      });
    } else if (mode === "draw-circle" && dist > 4) {
      sendIntent({
        type: "AddSceneAnnotation",
        sceneId,
        target: "drawings",
        item: { id: uid("draw"), kind: "circle", x: s.x, y: s.y, radius: dist, color: 0xf59e0b, strokeWidth: 3 },
      });
    } else if (mode === "template-circle" && dist > 4) {
      sendIntent({
        type: "AddSceneAnnotation",
        sceneId,
        target: "templates",
        item: { id: uid("tpl"), kind: "circle", x: s.x, y: s.y, angle: 0, distance: dist, color: 0xf97316 },
      });
    } else if (mode === "template-cone" && dist > 4) {
      sendIntent({
        type: "AddSceneAnnotation",
        sceneId,
        target: "templates",
        item: {
          id: uid("tpl"),
          kind: "cone",
          x: s.x,
          y: s.y,
          angle: Math.atan2(end.y - s.y, end.x - s.x),
          distance: dist,
          color: 0xf97316,
        },
      });
    } else if (mode === "template-line" && dist > 4) {
      sendIntent({
        type: "AddSceneAnnotation",
        sceneId,
        target: "templates",
        item: {
          id: uid("tpl"),
          kind: "line",
          x: s.x,
          y: s.y,
          angle: Math.atan2(end.y - s.y, end.x - s.x),
          distance: dist,
          color: 0xf97316,
        },
      });
    } else if ((mode === "fog-reveal" || mode === "fog-hide") && w > 4 && h > 4) {
      sendIntent({
        type: "AddSceneAnnotation",
        sceneId,
        target: "fog",
        item: {
          id: uid("fog"),
          kind: "rect",
          mode: mode === "fog-reveal" ? "reveal" : "hide",
          x: minX,
          y: minY,
          w,
          h,
        },
      });
    } else if (mode === "wall" && dist > 4) {
      sendIntent({
        type: "AddSceneAnnotation",
        sceneId,
        target: "walls",
        item: {
          id: uid("wall"),
          x1: s.x,
          y1: s.y,
          x2: end.x,
          y2: end.y,
          blocksMovement: true,
          blocksSight: true,
          door: "none",
        },
      });
    }
    this.freehandPts = [];
  };
}
