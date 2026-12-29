import { Container, FederatedPointerEvent, Graphics, Text } from "pixi.js";
import type { Viewport } from "pixi-viewport";
import { effect } from "@preact/signals";
import {
  isGmRole,
  measureGridDistance,
  roleHasPermission,
  type SceneDrawing,
  type SceneTemplate,
} from "@rollforge/protocol";
import {
  activeCanvasTool,
  currentSceneId,
  isTokenPointerDown,
  lastCanvasLaser,
  myUserId,
  selectedTokenIds,
  tokens,
  viewedScene,
} from "../state/scene";
import {
  activeCanvasTextDraft,
  activeNotePopover,
  drawColor,
  drawFill,
  drawGmOnly,
  drawSnap,
  drawStrokeWidth,
  drawSubTool,
  effectiveIsGM,
  fogMode,
  fogPolygonPoints,
  fogShape,
  fogSnap,
  gmPlayerPreview,
  lightAction,
  lightBrightCells,
  lightColor,
  lightDimCells,
  selectedLightId,
  spacePanHeld,
  syncViewportZoomSignal,
  templateColor,
  templateConeAngleDeg,
  templateGmOnly,
  templateKind,
  templateLineWidthUnits,
  templateShowCells,
  templateSnap,
  wallAction,
  wallChain,
  wallChainAnchor,
  wallKind,
  wallSnapGrid,
  wallSnapVertices,
} from "../state/canvasToolbar";
import { currentUser } from "../state/auth";
import { worldPermissions } from "../state/permissions";
import { addToast } from "../state/toasts";
import { sendIntent } from "../net/socket";
import { isEditableTarget, registerKeybinding } from "../extensions/clientKeybindings";
import {
  computeAffectedTemplateCells,
  hexToColorNum,
  hitTestDrawing,
  hitTestLight,
  hitTestNote,
  hitTestTemplate,
  hitTestWall,
  snapBoxToGrid,
  snapWallEndpoint,
  snapWorldPoint,
  wallPresetProps,
  type Point2D,
} from "./canvasToolMath";

function uid(prefix: string): string {
  return `${prefix}-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 7)}`;
}

const LASER_FLUSH_MS = 45;

export class CanvasToolsController {
  private viewport: Viewport;
  private previewLayer: Container;
  private previewGfx: Graphics;
  private previewText: Text;
  private startPt: Point2D | null = null;
  private freehandPts: Point2D[] = [];
  private activeMode: string | null = null;

  // Panning state (Hand tool or Spacebar hold)
  private panning = false;
  private panLastGlobal: Point2D | null = null;

  // Laser streaming state
  private laserStrokeId: string | null = null;
  private laserBuffer: Point2D[] = [];
  private laserFlushTimer: number | null = null;

  // Hover world position for live previews (chained walls, polygon fog, vertex snap)
  private hoverWorld: Point2D | null = null;

  // Eraser drag state
  private erasing = false;
  private erasedIdsInStroke = new Set<string>();

  private offDeleteKey: () => void;
  private offBackspaceKey: () => void;
  private disposeEffect: () => void;

  constructor(viewport: Viewport, previewLayer: Container) {
    this.viewport = viewport;
    this.previewLayer = previewLayer;
    this.previewGfx = new Graphics();
    this.previewText = new Text({
      text: "",
      style: {
        fontFamily: "JetBrains Mono, monospace",
        fontSize: 12,
        fontWeight: "700",
        fill: 0xf8fafc,
        stroke: { color: 0x0f172a, width: 3.5 },
      },
      resolution: 2,
    });
    this.previewText.anchor.set(0.5, 1);
    this.previewText.visible = false;
    this.previewLayer.addChild(this.previewGfx, this.previewText);

    this.viewport.on("pointerdown", this.onPointerDown);
    this.viewport.on("pointermove", this.onHoverMove);
    this.viewport.on("zoomed", this.onViewportZoomed);
    syncViewportZoomSignal();

    window.addEventListener("keydown", this.onWindowKeyDown);
    window.addEventListener("keyup", this.onWindowKeyUp);
    window.addEventListener("blur", this.onWindowBlur);

    const handleDelete = () => {
      const isGM = effectiveIsGM.value;
      const tool = activeCanvasTool.value;
      if (tool === "tiles") return;
      if (isGM && tool === "light" && selectedLightId.value) {
        sendIntent({
          type: "RemoveSceneAnnotation",
          sceneId: currentSceneId.value,
          target: "lights",
          itemId: selectedLightId.value,
        });
        selectedLightId.value = null;
        return;
      }
      if (!isGM) return;
      const sel = selectedTokenIds.value;
      if (sel.size === 0) return;
      for (const tokenId of sel) {
        sendIntent({ type: "DeleteToken", sceneId: currentSceneId.value, tokenId });
      }
      selectedTokenIds.value = new Set();
    };

    this.offDeleteKey = registerKeybinding({
      id: "canvas.deleteSelectedTokens",
      label: "Eliminar selección",
      category: "canvas",
      key: "Delete",
      handler: handleDelete,
    });
    this.offBackspaceKey = registerKeybinding({
      id: "canvas.deleteSelectedTokens.backspace",
      label: "Eliminar selección",
      category: "canvas",
      key: "Backspace",
      handler: handleDelete,
    });

    this.disposeEffect = effect(() => {
      const tool = activeCanvasTool.value;
      const space = spacePanHeld.value;
      if (space || tool === "pan") {
        this.viewport.cursor = this.panning ? "grabbing" : "grab";
      } else if (tool === "eraser") {
        this.viewport.cursor = "cell";
      } else if (
        tool === "draw" ||
        tool === "template" ||
        tool === "wall" ||
        tool === "fog" ||
        tool === "light" ||
        tool === "ping" ||
        tool === "note"
      ) {
        this.viewport.cursor = "crosshair";
      } else {
        this.viewport.cursor = "default";
      }
      // Redraw chained wall / fog polygon preview when options change
      void wallChainAnchor.value;
      void fogPolygonPoints.value;
      this.redrawIdlePreview();
    });
  }

  destroy(): void {
    this.disposeEffect();
    this.clearLaserTimer();
    this.viewport.off("pointerdown", this.onPointerDown);
    this.viewport.off("pointermove", this.onHoverMove);
    this.viewport.off("pointermove", this.onPointerMove);
    this.viewport.off("pointerup", this.onPointerUp);
    this.viewport.off("pointerupoutside", this.onPointerUp);
    this.viewport.off("zoomed", this.onViewportZoomed);
    window.removeEventListener("keydown", this.onWindowKeyDown);
    window.removeEventListener("keyup", this.onWindowKeyUp);
    window.removeEventListener("blur", this.onWindowBlur);
    this.offDeleteKey();
    this.offBackspaceKey();
    this.previewLayer.removeChild(this.previewGfx, this.previewText);
    this.previewGfx.destroy();
    this.previewText.destroy();
  }

  private onViewportZoomed = () => {
    syncViewportZoomSignal();
  };

  private onWindowKeyDown = (e: KeyboardEvent) => {
    if (e.code === "Space" && !e.ctrlKey && !e.metaKey && !e.altKey && !isEditableTarget(e.target)) {
      e.preventDefault();
      if (!spacePanHeld.value) {
        spacePanHeld.value = true;
      }
      return;
    }

    if (e.key === "Escape" && !isEditableTarget(e.target)) {
      if (wallChainAnchor.value) {
        wallChainAnchor.value = null;
        this.clearPreview();
        return;
      }
      if (fogPolygonPoints.value.length > 0) {
        fogPolygonPoints.value = [];
        this.clearPreview();
        return;
      }
      if (activeNotePopover.value) {
        activeNotePopover.value = null;
        return;
      }
      if (activeCanvasTextDraft.value) {
        activeCanvasTextDraft.value = null;
        return;
      }
      if (gmPlayerPreview.value) {
        gmPlayerPreview.value = false;
        return;
      }
    }

    if (e.key === "Enter" && !isEditableTarget(e.target)) {
      if (activeCanvasTool.value === "fog" && fogPolygonPoints.value.length >= 3) {
        e.preventDefault();
        this.commitFogPolygon();
      }
    }
  };

  private onWindowKeyUp = (e: KeyboardEvent) => {
    if (e.code === "Space" && spacePanHeld.value) {
      spacePanHeld.value = false;
      this.stopPan();
    }
  };

  private onWindowBlur = () => {
    if (spacePanHeld.value) {
      spacePanHeld.value = false;
    }
    this.stopPan();
  };

  private stopPan(): void {
    if (!this.panning) return;
    this.panning = false;
    this.panLastGlobal = null;
    this.viewport.cursor = spacePanHeld.value || activeCanvasTool.value === "pan" ? "grab" : "default";
  }

  private clearPreview(): void {
    this.previewGfx.clear();
    this.previewText.text = "";
    this.previewText.visible = false;
  }

  private clearLaserTimer(): void {
    if (this.laserFlushTimer !== null) {
      window.clearInterval(this.laserFlushTimer);
      this.laserFlushTimer = null;
    }
  }

  private flushLaser(done = false): void {
    if (!this.laserStrokeId) return;
    if (this.laserBuffer.length === 0 && !done) return;
    const pts =
      this.laserBuffer.length > 0
        ? this.laserBuffer.splice(0, this.laserBuffer.length)
        : this.freehandPts.slice(-1);
    if (pts.length === 0) return;

    const sceneId = currentSceneId.value;
    const color = hexToColorNum(drawColor.value, 0xef4444);

    // Local optimistic echo so the pointer has zero latency
    lastCanvasLaser.value = {
      type: "CanvasLaser",
      sceneId,
      strokeId: this.laserStrokeId,
      userId: myUserId.value || "local",
      points: pts,
      color,
      ...(done ? { done: true } : {}),
    };

    sendIntent({
      type: "LaserCanvas",
      sceneId,
      strokeId: this.laserStrokeId,
      points: pts,
      color,
      ...(done ? { done: true } : {}),
    });
  }

  private redrawIdlePreview(): void {
    if (this.activeMode || this.panning) return;
    const tool = activeCanvasTool.value;
    const cur = this.hoverWorld;
    const scene = viewedScene.value;
    const cell = scene?.system.grid.size ?? 50;

    if (tool === "wall" && wallAction.value === "draw" && effectiveIsGM.value && cur) {
      const walls = scene?.system.walls ?? [];
      const snapped = snapWallEndpoint(cur, walls, cell, {
        snapGrid: wallSnapGrid.value,
        snapVertices: wallSnapVertices.value,
      });
      this.previewGfx.clear();
      this.previewText.visible = false;
      const anchor = wallChainAnchor.value;
      const color =
        wallKind.value === "window"
          ? 0x67e8f9
          : wallKind.value === "door-locked"
            ? 0xef4444
            : wallKind.value === "door-closed"
              ? 0xf59e0b
              : 0x38bdf8;
      if (anchor) {
        this.previewGfx
          .moveTo(anchor.x, anchor.y)
          .lineTo(snapped.x, snapped.y)
          .stroke({ color, width: 3.5, alpha: 0.85 });
        this.previewGfx.circle(anchor.x, anchor.y, 5).fill({ color: 0xffffff });
      }
      this.previewGfx
        .circle(snapped.x, snapped.y, 5)
        .fill({ color, alpha: 0.9 })
        .stroke({ color: 0x0f172a, width: 1.5 });
      return;
    }

    if (tool === "fog" && fogShape.value === "polygon" && fogPolygonPoints.value.length > 0 && cur) {
      const pts = fogPolygonPoints.value;
      const target = fogSnap.value ? snapWorldPoint(cur, cell, "corner") : cur;
      const color = fogMode.value === "reveal" ? 0x22c55e : 0xef4444;
      this.previewGfx.clear();
      this.previewText.visible = false;
      const all = [...pts, target];
      if (all.length >= 3) {
        this.previewGfx
          .poly(all.flatMap((p) => [p.x, p.y]))
          .fill({ color, alpha: 0.16 });
      }
      this.previewGfx.moveTo(pts[0]!.x, pts[0]!.y);
      for (let i = 1; i < pts.length; i++) {
        this.previewGfx.lineTo(pts[i]!.x, pts[i]!.y);
      }
      this.previewGfx.lineTo(target.x, target.y).stroke({ color, width: 2.2 });
      for (let i = 0; i < pts.length; i++) {
        this.previewGfx
          .circle(pts[i]!.x, pts[i]!.y, i === 0 ? 6 : 4)
          .fill({ color: i === 0 ? 0xffffff : color })
          .stroke({ color: 0x0f172a, width: 1.5 });
      }
      return;
    }

    this.clearPreview();
  }

  private onHoverMove = (e: FederatedPointerEvent) => {
    if (this.panning && this.panLastGlobal) {
      const dx = e.global.x - this.panLastGlobal.x;
      const dy = e.global.y - this.panLastGlobal.y;
      this.panLastGlobal = { x: e.global.x, y: e.global.y };
      this.viewport.x += dx;
      this.viewport.y += dy;
      return;
    }
    this.hoverWorld = this.viewport.toWorld(e.global);
    if (this.erasing) {
      this.eraseAtWorld(this.hoverWorld);
      return;
    }
    if (!this.activeMode) {
      this.redrawIdlePreview();
    }
  };

  private commitFogPolygon(): void {
    const pts = fogPolygonPoints.value;
    fogPolygonPoints.value = [];
    this.clearPreview();
    if (pts.length < 3) return;
    const scene = viewedScene.value;
    const sceneId = currentSceneId.value;
    // Ensure fog is enabled when revealing/hiding if it hasn't been turned on yet
    if (!scene?.system.fog?.enabled) {
      const existingRevealed = scene?.system.fog?.revealed ?? [];
      sendIntent({
        type: "UpdateSceneLayer",
        sceneId,
        patch: {
          fog: {
            enabled: true,
            revealed: [
              ...existingRevealed,
              {
                id: uid("fog"),
                kind: "polygon",
                mode: fogMode.value,
                points: pts,
              },
            ],
          },
        },
      });
      return;
    }
    sendIntent({
      type: "AddSceneAnnotation",
      sceneId,
      target: "fog",
      item: {
        id: uid("fog"),
        kind: "polygon",
        mode: fogMode.value,
        points: pts,
      },
    });
  }

  private eraseAtWorld(world: Point2D): boolean {
    const scene = viewedScene.value;
    if (!scene) return false;
    const sceneId = scene.id;
    const isGM = effectiveIsGM.value;
    const rawIsGM = isGmRole(currentUser.value?.role);
    const me = myUserId.value;

    // 1. Drawings (topmost first)
    const drawings = scene.system.drawings ?? [];
    for (let i = drawings.length - 1; i >= 0; i--) {
      const d = drawings[i]!;
      if (d.hidden && !isGM) continue;
      if (this.erasedIdsInStroke.has(d.id)) continue;
      if (!rawIsGM && d.authorId !== me) continue;
      if (hitTestDrawing(d, world, 10)) {
        this.erasedIdsInStroke.add(d.id);
        sendIntent({ type: "RemoveSceneAnnotation", sceneId, target: "drawings", itemId: d.id });
        return true;
      }
    }

    // 2. Templates
    const templates = scene.system.templates ?? [];
    for (let i = templates.length - 1; i >= 0; i--) {
      const t = templates[i]!;
      if (t.hidden && !isGM) continue;
      if (this.erasedIdsInStroke.has(t.id)) continue;
      if (!rawIsGM && t.authorId !== me) continue;
      if (hitTestTemplate(t, world, 10)) {
        this.erasedIdsInStroke.add(t.id);
        sendIntent({ type: "RemoveSceneAnnotation", sceneId, target: "templates", itemId: t.id });
        return true;
      }
    }

    // 3. Notes
    const notes = scene.system.notes ?? [];
    for (let i = notes.length - 1; i >= 0; i--) {
      const n = notes[i]! as (typeof notes)[number] & { authorId?: string };
      if (n.hidden && !isGM) continue;
      if (this.erasedIdsInStroke.has(n.id)) continue;
      if (!rawIsGM && n.authorId !== me) continue;
      if (hitTestNote(n, world, 16)) {
        this.erasedIdsInStroke.add(n.id);
        sendIntent({ type: "RemoveSceneAnnotation", sceneId, target: "notes", itemId: n.id });
        return true;
      }
    }

    // 4. GM Walls & Lights
    if (isGM) {
      const lights = scene.system.lights ?? [];
      for (let i = lights.length - 1; i >= 0; i--) {
        const l = lights[i]!;
        if (this.erasedIdsInStroke.has(l.id)) continue;
        if (hitTestLight(l, world, 15)) {
          this.erasedIdsInStroke.add(l.id);
          if (selectedLightId.value === l.id) selectedLightId.value = null;
          sendIntent({ type: "RemoveSceneAnnotation", sceneId, target: "lights", itemId: l.id });
          return true;
        }
      }
      const walls = scene.system.walls ?? [];
      for (let i = walls.length - 1; i >= 0; i--) {
        const w = walls[i]!;
        if (this.erasedIdsInStroke.has(w.id)) continue;
        if (hitTestWall(w, world, 10)) {
          this.erasedIdsInStroke.add(w.id);
          sendIntent({ type: "RemoveSceneAnnotation", sceneId, target: "walls", itemId: w.id });
          return true;
        }
      }
    }
    return false;
  }

  private canUserDraw(): boolean {
    const role = currentUser.value?.role;
    if (isGmRole(role)) return true;
    if (!roleHasPermission(role, "drawAnnotations", worldPermissions.value)) {
      addToast({ text: "El GM ha desactivado el dibujo para jugadores.", kind: "error" });
      return false;
    }
    return true;
  }

  private canUserPlaceNotes(): boolean {
    const role = currentUser.value?.role;
    if (isGmRole(role)) return true;
    if (!roleHasPermission(role, "placeNotes", worldPermissions.value)) {
      addToast({ text: "Tu rol no tiene permiso para colocar notas en el mapa.", kind: "error" });
      return false;
    }
    return true;
  }

  private onPointerDown = (e: FederatedPointerEvent) => {
    const tool = activeCanvasTool.value;
    const isGM = effectiveIsGM.value;
    const rawIsGM = isGmRole(currentUser.value?.role);
    const scene = viewedScene.value;
    const sceneId = currentSceneId.value;
    const cell = scene?.system.grid.size ?? 50;
    const world = this.viewport.toWorld(e.global);

    // Right-click shortcuts for in-progress chains/polygons or quick delete
    if (e.button === 2) {
      if (tool === "wall" && wallChainAnchor.value) {
        wallChainAnchor.value = null;
        this.clearPreview();
        return;
      }
      if (tool === "fog" && fogPolygonPoints.value.length > 0) {
        fogPolygonPoints.value = [];
        this.clearPreview();
        return;
      }
      if (tool === "wall" && isGM) {
        const walls = scene?.system.walls ?? [];
        for (let i = walls.length - 1; i >= 0; i--) {
          if (hitTestWall(walls[i]!, world, 10)) {
            sendIntent({
              type: "RemoveSceneAnnotation",
              sceneId,
              target: "walls",
              itemId: walls[i]!.id,
            });
            return;
          }
        }
      }
      if (tool === "template") {
        const templates = scene?.system.templates ?? [];
        for (let i = templates.length - 1; i >= 0; i--) {
          const tpl = templates[i]!;
          if ((rawIsGM || tpl.authorId === myUserId.value) && hitTestTemplate(tpl, world, 10)) {
            sendIntent({
              type: "RemoveSceneAnnotation",
              sceneId,
              target: "templates",
              itemId: tpl.id,
            });
            return;
          }
        }
      }
      return;
    }

    if (e.button !== 0) return;

    // 0. Hand Pan tool or Spacebar temporary pan
    if (spacePanHeld.value || tool === "pan") {
      this.panning = true;
      this.panLastGlobal = { x: e.global.x, y: e.global.y };
      this.viewport.cursor = "grabbing";
      const endPan = () => {
        this.viewport.off("pointerup", endPan);
        this.viewport.off("pointerupoutside", endPan);
        this.stopPan();
      };
      this.viewport.once("pointerup", endPan);
      this.viewport.once("pointerupoutside", endPan);
      return;
    }

    // Extension-owned tools handle the viewport themselves
    if (tool.startsWith("ext:") || tool === "tiles") return;

    // 1. Ping
    if (tool === "ping") {
      sendIntent({
        type: "PingCanvas",
        sceneId,
        x: world.x,
        y: world.y,
        ...(rawIsGM && e.shiftKey ? { pull: true, zoom: this.viewport.scale.x } : {}),
      });
      return;
    }

    // 2. Map Note
    if (tool === "note") {
      if (!this.canUserPlaceNotes()) return;
      activeNotePopover.value = {
        mode: "create",
        worldX: Math.round(world.x),
        worldY: Math.round(world.y),
        screenX: e.global.x,
        screenY: e.global.y,
      };
      return;
    }

    // 3. Eraser (supports single click + drag sweep)
    if (tool === "eraser") {
      this.erasing = true;
      this.erasedIdsInStroke.clear();
      this.eraseAtWorld(world);
      const stopErase = () => {
        this.erasing = false;
        this.erasedIdsInStroke.clear();
        this.viewport.off("pointerup", stopErase);
        this.viewport.off("pointerupoutside", stopErase);
      };
      this.viewport.once("pointerup", stopErase);
      this.viewport.once("pointerupoutside", stopErase);
      return;
    }

    // 4. Select / Marquee
    if (tool === "select") {
      if (isTokenPointerDown(e)) return;
      if (!e.shiftKey) {
        selectedTokenIds.value = new Set();
        return;
      }
      this.activeMode = "marquee";
      this.startPt = { x: world.x, y: world.y };
      this.attachDragListeners();
      return;
    }

    // 5. Drawing tools
    if (tool === "draw") {
      if (!this.canUserDraw()) return;
      const sub = drawSubTool.value;

      if (sub === "text") {
        const pt = drawSnap.value ? snapWorldPoint(world, cell, "half") : world;
        activeCanvasTextDraft.value = {
          worldX: Math.round(pt.x),
          worldY: Math.round(pt.y),
          screenX: e.global.x,
          screenY: e.global.y,
        };
        return;
      }

      if (sub === "laser") {
        this.activeMode = "draw:laser";
        this.laserStrokeId = uid("laser");
        const p = { x: Math.round(world.x), y: Math.round(world.y) };
        this.freehandPts = [p];
        this.laserBuffer = [p];
        this.flushLaser(false);
        this.clearLaserTimer();
        this.laserFlushTimer = window.setInterval(() => this.flushLaser(false), LASER_FLUSH_MS);
        this.startPt = p;
        this.attachDragListeners();
        return;
      }

      const start =
        sub !== "freehand" && drawSnap.value ? snapWorldPoint(world, cell, "corner") : world;
      this.activeMode = `draw:${sub}`;
      this.startPt = { x: start.x, y: start.y };
      this.freehandPts = [{ x: start.x, y: start.y }];
      this.attachDragListeners();
      return;
    }

    // 6. Tactical Templates (AoE)
    if (tool === "template") {
      if (!this.canUserDraw()) return;
      const start = templateSnap.value ? snapWorldPoint(world, cell, "half") : world;
      this.activeMode = `template:${templateKind.value}`;
      this.startPt = { x: start.x, y: start.y };
      this.attachDragListeners();
      return;
    }

    // 7. GM-only tools below
    if (!isGM) return;

    // 7a. GM Lights
    if (tool === "light") {
      if (lightAction.value === "erase") {
        const lights = scene?.system.lights ?? [];
        for (let i = lights.length - 1; i >= 0; i--) {
          if (hitTestLight(lights[i]!, world, 16)) {
            if (selectedLightId.value === lights[i]!.id) selectedLightId.value = null;
            sendIntent({
              type: "RemoveSceneAnnotation",
              sceneId,
              target: "lights",
              itemId: lights[i]!.id,
            });
            return;
          }
        }
        return;
      }
      if (lightAction.value === "select") {
        selectedLightId.value = null;
        return;
      }
      const pt = snapWorldPoint(world, cell, "half");
      const id = uid("light");
      sendIntent({
        type: "AddSceneAnnotation",
        sceneId,
        target: "lights",
        item: {
          id,
          x: Math.round(pt.x),
          y: Math.round(pt.y),
          brightRange: Math.max(0, Math.round(lightBrightCells.value * cell)),
          dimRange: Math.max(0, Math.round(lightDimCells.value * cell)),
          color: lightColor.value,
        },
      });
      selectedLightId.value = id;
      return;
    }

    // 7b. GM Walls
    if (tool === "wall") {
      const walls = scene?.system.walls ?? [];
      if (wallAction.value === "erase") {
        for (let i = walls.length - 1; i >= 0; i--) {
          if (hitTestWall(walls[i]!, world, 10)) {
            sendIntent({
              type: "RemoveSceneAnnotation",
              sceneId,
              target: "walls",
              itemId: walls[i]!.id,
            });
            return;
          }
        }
        return;
      }

      const snapped = snapWallEndpoint(world, walls, cell, {
        snapGrid: wallSnapGrid.value,
        snapVertices: wallSnapVertices.value,
      });

      if (wallChain.value) {
        const anchor = wallChainAnchor.value;
        if (!anchor) {
          wallChainAnchor.value = snapped;
          this.hoverWorld = world;
          this.redrawIdlePreview();
          return;
        }
        if (Math.hypot(snapped.x - anchor.x, snapped.y - anchor.y) > 4) {
          const props = wallPresetProps(wallKind.value);
          sendIntent({
            type: "AddSceneAnnotation",
            sceneId,
            target: "walls",
            item: {
              id: uid("wall"),
              x1: anchor.x,
              y1: anchor.y,
              x2: snapped.x,
              y2: snapped.y,
              ...props,
            },
          });
          wallChainAnchor.value = snapped;
          this.redrawIdlePreview();
        }
        return;
      }

      this.activeMode = "wall";
      this.startPt = snapped;
      this.attachDragListeners();
      return;
    }

    // 7c. GM Fog
    if (tool === "fog") {
      if (fogShape.value === "polygon") {
        const pt = fogSnap.value ? snapWorldPoint(world, cell, "corner") : world;
        const pts = fogPolygonPoints.value;
        if (pts.length >= 3 && Math.hypot(pt.x - pts[0]!.x, pt.y - pts[0]!.y) <= Math.max(12, cell * 0.28)) {
          this.commitFogPolygon();
          return;
        }
        fogPolygonPoints.value = [...pts, { x: Math.round(pt.x), y: Math.round(pt.y) }];
        this.hoverWorld = world;
        this.redrawIdlePreview();
        return;
      }

      this.activeMode = `fog:${fogShape.value}`;
      this.startPt =
        fogShape.value === "circle" && fogSnap.value
          ? snapWorldPoint(world, cell, "half")
          : { x: world.x, y: world.y };
      this.attachDragListeners();
    }
  };

  private attachDragListeners(): void {
    this.viewport.on("pointermove", this.onPointerMove);
    this.viewport.once("pointerup", this.onPointerUp);
    this.viewport.once("pointerupoutside", this.onPointerUp);
  }

  private onPointerMove = (e: FederatedPointerEvent) => {
    if (!this.startPt || !this.activeMode) return;
    const rawCur = this.viewport.toWorld(e.global);
    this.hoverWorld = rawCur;
    const scene = viewedScene.value;
    const cell = scene?.system.grid.size ?? 50;
    const cellLen = scene?.system.cellLength ?? 5;
    const units = scene?.system.units ?? "ft";
    const gridType = scene?.system.grid.type ?? "square";
    const diagonalRule = scene?.system.diagonalRule ?? "5-5-5";
    const s = this.startPt;
    const g = this.previewGfx;
    g.clear();
    this.previewText.visible = false;

    if (this.activeMode === "draw:laser") {
      const p = { x: Math.round(rawCur.x), y: Math.round(rawCur.y) };
      const last = this.freehandPts[this.freehandPts.length - 1];
      if (!last || Math.hypot(p.x - last.x, p.y - last.y) >= 3) {
        this.freehandPts.push(p);
        this.laserBuffer.push(p);
      }
      return;
    }

    if (this.activeMode === "marquee") {
      const x = Math.min(s.x, rawCur.x);
      const y = Math.min(s.y, rawCur.y);
      const w = Math.abs(rawCur.x - s.x);
      const h = Math.abs(rawCur.y - s.y);
      g.rect(x, y, w, h)
        .fill({ color: 0x38bdf8, alpha: 0.14 })
        .stroke({ color: 0x38bdf8, width: 2 });
      return;
    }

    if (this.activeMode.startsWith("draw:")) {
      const kind = this.activeMode.slice(5);
      const color = hexToColorNum(drawColor.value, 0xf59e0b);
      const width = drawStrokeWidth.value;
      const cur =
        kind !== "freehand" && drawSnap.value ? snapWorldPoint(rawCur, cell, "corner") : rawCur;

      if (kind === "freehand") {
        this.freehandPts.push({ x: cur.x, y: cur.y });
        if (this.freehandPts.length >= 2) {
          g.moveTo(this.freehandPts[0]!.x, this.freehandPts[0]!.y);
          for (let i = 1; i < this.freehandPts.length; i++) {
            g.lineTo(this.freehandPts[i]!.x, this.freehandPts[i]!.y);
          }
          g.stroke({ color, width, cap: "round", join: "round" });
        }
      } else if (kind === "line" || kind === "arrow") {
        g.moveTo(s.x, s.y).lineTo(cur.x, cur.y).stroke({ color, width, cap: "round" });
        if (kind === "arrow" && Math.hypot(cur.x - s.x, cur.y - s.y) > 4) {
          const ang = Math.atan2(cur.y - s.y, cur.x - s.x);
          const head = Math.max(12, width * 3.5);
          g.poly([
            cur.x,
            cur.y,
            cur.x - Math.cos(ang - 0.52) * head,
            cur.y - Math.sin(ang - 0.52) * head,
            cur.x - Math.cos(ang + 0.52) * head,
            cur.y - Math.sin(ang + 0.52) * head,
          ]).fill({ color });
        }
      } else if (kind === "rect") {
        const x = Math.min(s.x, cur.x);
        const y = Math.min(s.y, cur.y);
        const w = Math.abs(cur.x - s.x);
        const h = Math.abs(cur.y - s.y);
        g.rect(x, y, w, h);
        if (drawFill.value) {
          g.fill({ color, alpha: 0.22 });
          g.rect(x, y, w, h);
        }
        g.stroke({ color, width });
      } else if (kind === "circle") {
        const r = Math.hypot(cur.x - s.x, cur.y - s.y);
        g.circle(s.x, s.y, r);
        if (drawFill.value) {
          g.fill({ color, alpha: 0.22 });
          g.circle(s.x, s.y, r);
        }
        g.stroke({ color, width });
      }
      return;
    }

    if (this.activeMode.startsWith("template:")) {
      const kind = this.activeMode.slice(9) as SceneTemplate["kind"];
      const color = hexToColorNum(templateColor.value, 0xf97316);
      const cur = templateSnap.value ? snapWorldPoint(rawCur, cell, "half") : rawCur;
      const dist = Math.hypot(cur.x - s.x, cur.y - s.y);
      const angle = Math.atan2(cur.y - s.y, cur.x - s.x);
      const coneRad = (templateConeAngleDeg.value * Math.PI) / 180;
      const lineWidthPx = Math.max(8, (templateLineWidthUnits.value / Math.max(0.1, cellLen)) * cell);
      const rectW = Math.abs(cur.x - s.x);
      const rectH = Math.abs(cur.y - s.y);

      const previewTpl: Pick<
        SceneTemplate,
        "kind" | "x" | "y" | "angle" | "distance" | "width" | "coneAngle"
      > =
        kind === "rect"
          ? {
              kind: "rect",
              x: (s.x + cur.x) / 2,
              y: (s.y + cur.y) / 2,
              angle: 0,
              distance: rectW,
              width: rectH,
            }
          : {
              kind,
              x: s.x,
              y: s.y,
              angle,
              distance: dist,
              ...(kind === "cone" ? { coneAngle: coneRad } : {}),
              ...(kind === "line" ? { width: lineWidthPx } : {}),
            };

      if (templateShowCells.value && gridType === "square" && dist > 4) {
        const affected = computeAffectedTemplateCells(
          previewTpl,
          cell,
          scene?.system.width ?? 4000,
          scene?.system.height ?? 4000,
          scene?.system.grid.offsetX ?? 0,
          scene?.system.grid.offsetY ?? 0,
        );
        for (const c of affected) {
          g.rect(c.x + 1, c.y + 1, Math.max(2, c.w - 2), Math.max(2, c.h - 2))
            .fill({ color, alpha: 0.14 })
            .stroke({ color, width: 1, alpha: 0.38 });
        }
      }

      if (kind === "circle") {
        g.circle(s.x, s.y, dist)
          .fill({ color, alpha: 0.2 })
          .stroke({ color, width: 2.2 });
      } else if (kind === "cone") {
        g.moveTo(s.x, s.y)
          .arc(s.x, s.y, dist, angle - coneRad / 2, angle + coneRad / 2)
          .lineTo(s.x, s.y)
          .fill({ color, alpha: 0.2 })
          .stroke({ color, width: 2.2 });
      } else if (kind === "line") {
        const halfW = lineWidthPx / 2;
        const perpX = -Math.sin(angle) * halfW;
        const perpY = Math.cos(angle) * halfW;
        g.poly([
          s.x + perpX,
          s.y + perpY,
          cur.x + perpX,
          cur.y + perpY,
          cur.x - perpX,
          cur.y - perpY,
          s.x - perpX,
          s.y - perpY,
        ])
          .fill({ color, alpha: 0.2 })
          .stroke({ color, width: 2.2 });
      } else if (kind === "rect") {
        g.rect(Math.min(s.x, cur.x), Math.min(s.y, cur.y), rectW, rectH)
          .fill({ color, alpha: 0.2 })
          .stroke({ color, width: 2.2 });
      }

      // Live measurement readout
      if (kind === "rect") {
        const wMeasure = measureGridDistance({
          x1: 0,
          y1: 0,
          x2: rectW,
          y2: 0,
          cellSize: cell,
          cellLength: cellLen,
          gridType,
          diagonalRule,
        });
        const hMeasure = measureGridDistance({
          x1: 0,
          y1: 0,
          x2: 0,
          y2: rectH,
          cellSize: cell,
          cellLength: cellLen,
          gridType,
          diagonalRule,
        });
        const fmt = (n: number) => (units === "m" ? n.toFixed(1) : String(Math.round(n)));
        this.previewText.text = `${fmt(wMeasure.distance)}×${fmt(hMeasure.distance)} ${units}`;
        this.previewText.position.set((s.x + cur.x) / 2, Math.min(s.y, cur.y) - 6);
        this.previewText.visible = rectW > 4 && rectH > 4;
      } else {
        const m = measureGridDistance({
          x1: s.x,
          y1: s.y,
          x2: cur.x,
          y2: cur.y,
          cellSize: cell,
          cellLength: cellLen,
          gridType,
          diagonalRule,
        });
        const val = units === "m" ? `${m.distance.toFixed(1)} m` : `${Math.round(m.distance)} ft`;
        this.previewText.text = `${val} (${m.cells} cas.)`;
        this.previewText.position.set(cur.x, cur.y - 10);
        this.previewText.visible = dist > 4;
      }
      return;
    }

    if (this.activeMode === "wall") {
      const walls = scene?.system.walls ?? [];
      const cur = snapWallEndpoint(rawCur, walls, cell, {
        snapGrid: wallSnapGrid.value,
        snapVertices: wallSnapVertices.value,
      });
      const color =
        wallKind.value === "window"
          ? 0x67e8f9
          : wallKind.value === "door-locked"
            ? 0xef4444
            : wallKind.value === "door-closed"
              ? 0xf59e0b
              : 0x38bdf8;
      g.moveTo(s.x, s.y).lineTo(cur.x, cur.y).stroke({ color, width: 3.5 });
      g.circle(cur.x, cur.y, 5).fill({ color });
      return;
    }

    if (this.activeMode.startsWith("fog:")) {
      const shape = this.activeMode.slice(4);
      const color = fogMode.value === "reveal" ? 0x22c55e : 0xef4444;
      if (shape === "rect") {
        const box = snapBoxToGrid(s, rawCur, cell, fogSnap.value);
        g.rect(box.x, box.y, box.w, box.h)
          .fill({ color, alpha: 0.16 })
          .stroke({ color, width: 2 });
      } else if (shape === "circle") {
        const end = fogSnap.value ? snapWorldPoint(rawCur, cell, "half") : rawCur;
        const r = Math.hypot(end.x - s.x, end.y - s.y);
        g.circle(s.x, s.y, r)
          .fill({ color, alpha: 0.16 })
          .stroke({ color, width: 2 });
      }
    }
  };

  private onPointerUp = (e: FederatedPointerEvent) => {
    this.viewport.off("pointermove", this.onPointerMove);
    this.viewport.off("pointerup", this.onPointerUp);
    this.viewport.off("pointerupoutside", this.onPointerUp);

    const mode = this.activeMode;
    const s = this.startPt;
    this.startPt = null;
    this.activeMode = null;

    if (mode === "draw:laser") {
      this.clearLaserTimer();
      this.flushLaser(true);
      this.laserStrokeId = null;
      this.laserBuffer = [];
      this.freehandPts = [];
      this.clearPreview();
      return;
    }

    this.clearPreview();
    if (!s || !mode) return;

    const rawEnd = this.viewport.toWorld(e.global);
    const scene = viewedScene.value;
    const sceneId = currentSceneId.value;
    const cell = scene?.system.grid.size ?? 50;
    const cellLen = scene?.system.cellLength ?? 5;
    const isGM = effectiveIsGM.value;

    if (mode === "marquee") {
      const minX = Math.min(s.x, rawEnd.x);
      const minY = Math.min(s.y, rawEnd.y);
      const w = Math.abs(rawEnd.x - s.x);
      const h = Math.abs(rawEnd.y - s.y);
      const next = new Set<string>();
      for (const tok of tokens.value.values()) {
        if (tok.hidden && !isGM) continue;
        if (tok.x >= minX && tok.x <= minX + w && tok.y >= minY && tok.y <= minY + h) {
          next.add(tok.id);
        }
      }
      selectedTokenIds.value = next;
      return;
    }

    if (mode.startsWith("draw:")) {
      const kind = mode.slice(5);
      const color = hexToColorNum(drawColor.value, 0xf59e0b);
      const strokeWidth = drawStrokeWidth.value;
      const hidden = isGM && drawGmOnly.value ? true : undefined;
      const end =
        kind !== "freehand" && drawSnap.value ? snapWorldPoint(rawEnd, cell, "corner") : rawEnd;
      const minX = Math.min(s.x, end.x);
      const minY = Math.min(s.y, end.y);
      const w = Math.abs(end.x - s.x);
      const h = Math.abs(end.y - s.y);
      const dist = Math.hypot(end.x - s.x, end.y - s.y);

      let item: SceneDrawing | null = null;
      if (kind === "freehand" && this.freehandPts.length >= 2) {
        item = {
          id: uid("draw"),
          kind: "freehand",
          points: this.freehandPts.map((p) => ({ x: Math.round(p.x), y: Math.round(p.y) })),
          color,
          strokeWidth,
          ...(hidden ? { hidden: true } : {}),
        };
      } else if ((kind === "line" || kind === "arrow") && dist > 4) {
        item = {
          id: uid("draw"),
          kind: "line",
          x1: Math.round(s.x),
          y1: Math.round(s.y),
          x2: Math.round(end.x),
          y2: Math.round(end.y),
          color,
          strokeWidth,
          ...(kind === "arrow" ? { arrow: true } : {}),
          ...(hidden ? { hidden: true } : {}),
        };
      } else if (kind === "rect" && w > 4 && h > 4) {
        item = {
          id: uid("draw"),
          kind: "rect",
          x: Math.round(minX),
          y: Math.round(minY),
          w: Math.round(w),
          h: Math.round(h),
          color,
          strokeWidth,
          ...(drawFill.value ? { fill: true, fillAlpha: 0.22 } : {}),
          ...(hidden ? { hidden: true } : {}),
        };
      } else if (kind === "circle" && dist > 4) {
        item = {
          id: uid("draw"),
          kind: "circle",
          x: Math.round(s.x),
          y: Math.round(s.y),
          radius: Math.round(dist),
          color,
          strokeWidth,
          ...(drawFill.value ? { fill: true, fillAlpha: 0.22 } : {}),
          ...(hidden ? { hidden: true } : {}),
        };
      }

      this.freehandPts = [];
      if (item) {
        sendIntent({ type: "AddSceneAnnotation", sceneId, target: "drawings", item });
      }
      return;
    }

    if (mode.startsWith("template:")) {
      const kind = mode.slice(9) as SceneTemplate["kind"];
      const end = templateSnap.value ? snapWorldPoint(rawEnd, cell, "half") : rawEnd;
      const dist = Math.hypot(end.x - s.x, end.y - s.y);
      const color = hexToColorNum(templateColor.value, 0xf97316);
      const hidden = isGM && templateGmOnly.value ? true : undefined;

      if (kind === "rect") {
        const w = Math.abs(end.x - s.x);
        const h = Math.abs(end.y - s.y);
        if (w > 4 && h > 4) {
          sendIntent({
            type: "AddSceneAnnotation",
            sceneId,
            target: "templates",
            item: {
              id: uid("tpl"),
              kind: "rect",
              x: Math.round((s.x + end.x) / 2),
              y: Math.round((s.y + end.y) / 2),
              angle: 0,
              distance: Math.round(w),
              width: Math.round(h),
              color,
              ...(hidden ? { hidden: true } : {}),
            },
          });
        }
        return;
      }

      if (dist > 4) {
        const coneRad = (templateConeAngleDeg.value * Math.PI) / 180;
        const lineWidthPx = Math.round(
          Math.max(8, (templateLineWidthUnits.value / Math.max(0.1, cellLen)) * cell),
        );
        sendIntent({
          type: "AddSceneAnnotation",
          sceneId,
          target: "templates",
          item: {
            id: uid("tpl"),
            kind,
            x: Math.round(s.x),
            y: Math.round(s.y),
            angle: Math.atan2(end.y - s.y, end.x - s.x),
            distance: Math.round(dist),
            color,
            ...(kind === "cone" ? { coneAngle: coneRad } : {}),
            ...(kind === "line" ? { width: lineWidthPx } : {}),
            ...(hidden ? { hidden: true } : {}),
          },
        });
      }
      return;
    }

    if (mode === "wall" && isGM) {
      const walls = scene?.system.walls ?? [];
      const end = snapWallEndpoint(rawEnd, walls, cell, {
        snapGrid: wallSnapGrid.value,
        snapVertices: wallSnapVertices.value,
      });
      if (Math.hypot(end.x - s.x, end.y - s.y) > 4) {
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
            ...wallPresetProps(wallKind.value),
          },
        });
      }
      return;
    }

    if (mode.startsWith("fog:") && isGM) {
      const shape = mode.slice(4);
      const fogWasEnabled = Boolean(scene?.system.fog?.enabled);
      const existingRevealed = scene?.system.fog?.revealed ?? [];
      let newShape:
        | { id: string; kind: "rect"; mode: "reveal" | "hide"; x: number; y: number; w: number; h: number }
        | { id: string; kind: "circle"; mode: "reveal" | "hide"; x: number; y: number; radius: number }
        | null = null;

      if (shape === "rect") {
        const rawW = Math.abs(rawEnd.x - s.x);
        const rawH = Math.abs(rawEnd.y - s.y);
        if (rawW > 4 && rawH > 4) {
          const box = snapBoxToGrid(s, rawEnd, cell, fogSnap.value);
          newShape = {
            id: uid("fog"),
            kind: "rect",
            mode: fogMode.value,
            x: Math.round(box.x),
            y: Math.round(box.y),
            w: Math.round(box.w),
            h: Math.round(box.h),
          };
        }
      } else if (shape === "circle") {
        const end = fogSnap.value ? snapWorldPoint(rawEnd, cell, "half") : rawEnd;
        const r = Math.hypot(end.x - s.x, end.y - s.y);
        if (r > 4) {
          newShape = {
            id: uid("fog"),
            kind: "circle",
            mode: fogMode.value,
            x: Math.round(s.x),
            y: Math.round(s.y),
            radius: Math.round(r),
          };
        }
      }

      if (newShape) {
        if (!fogWasEnabled) {
          sendIntent({
            type: "UpdateSceneLayer",
            sceneId,
            patch: {
              fog: {
                enabled: true,
                revealed: [...existingRevealed, newShape],
              },
            },
          });
        } else {
          sendIntent({
            type: "AddSceneAnnotation",
            sceneId,
            target: "fog",
            item: newShape,
          });
        }
      }
    }
  };
}
