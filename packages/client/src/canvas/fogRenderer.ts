import { Container, FederatedPointerEvent, Graphics } from "pixi.js";
import { effect } from "@preact/signals";
import {
  isGmRole,
  type FogShape,
  type SceneLight,
  type WallSegment,
} from "@rollforge/protocol";
import { viewedScene } from "../state/scenes";
import { currentUser } from "../state/auth";
import { activeCanvasTool, selectedTokenIds, tokens, type Token } from "../state/scene";
import {
  gmPlayerPreview,
  lightAction,
  selectedLightId,
} from "../state/canvasToolbar";
import { sendIntent } from "../net/socket";
import { getViewport } from "./currentViewport";
import { hexToColorNum, isWindowWall } from "./canvasToolMath";
import { computeVisibilityPolygon } from "./visionRaycast";

export class FogRenderer {
  private fogGfx: Graphics;
  private wallsGfx: Graphics;
  private lightsGfx: Graphics;
  private doorHandles = new Container();
  private lightHandles = new Container();
  private layer: Container;
  private dispose: () => void;
  private draggingLight: { id: string; sceneId: string; x: number; y: number } | null = null;

  constructor(layer: Container) {
    this.layer = layer;
    this.fogGfx = new Graphics();
    this.wallsGfx = new Graphics();
    this.lightsGfx = new Graphics();
    this.layer.addChild(
      this.fogGfx,
      this.wallsGfx,
      this.lightsGfx,
      this.doorHandles,
      this.lightHandles,
    );

    this.dispose = effect(() => {
      const scene = viewedScene.value;
      const rawIsGM = isGmRole(currentUser.value?.role);
      const previewing = rawIsGM && gmPlayerPreview.value;
      const showGmChrome = rawIsGM && !previewing;
      const tool = activeCanvasTool.value;
      const selLight = selectedLightId.value;
      const selTokens = selectedTokenIds.value;
      const tokenList = [...tokens.value.values()];

      let visionTokens: Token[];
      let activeLights = scene?.system.lights ?? [];

      if (previewing) {
        const selectedWithVision = [...selTokens]
          .map((id) => tokens.value.get(id))
          .filter((t): t is Token => Boolean(t && !t.hidden && t.vision?.enabled));
        if (selectedWithVision.length > 0) {
          // Preview ONLY what the selected vision token(s) personally see
          visionTokens = selectedWithVision;
          activeLights = [];
        } else {
          visionTokens = tokenList.filter((t) => !t.hidden && Boolean(t.vision?.enabled));
        }
      } else {
        visionTokens = tokenList.filter(
          (t) => Boolean(t.vision?.enabled) && (showGmChrome || !t.hidden),
        );
      }

      this.render(
        scene?.id ?? "default",
        scene?.system.width ?? 4000,
        scene?.system.height ?? 4000,
        scene?.system.fog,
        scene?.system.walls ?? [],
        scene?.system.lights ?? [],
        activeLights,
        visionTokens,
        showGmChrome,
        tool,
        selLight,
      );
    });
  }

  destroy(): void {
    this.dispose();
    this.layer.removeChild(
      this.fogGfx,
      this.wallsGfx,
      this.lightsGfx,
      this.doorHandles,
      this.lightHandles,
    );
    this.fogGfx.destroy();
    this.wallsGfx.destroy();
    this.lightsGfx.destroy();
    this.doorHandles.destroy({ children: true });
    this.lightHandles.destroy({ children: true });
  }

  private render(
    sceneId: string,
    worldW: number,
    worldH: number,
    fog: { enabled: boolean; revealed: FogShape[] } | undefined,
    walls: WallSegment[],
    allLights: SceneLight[],
    visionLights: SceneLight[],
    visionTokens: Array<{
      x: number;
      y: number;
      vision?: { enabled: boolean; range: number; dimRange?: number };
    }>,
    showGmChrome: boolean,
    tool: string,
    selLightId: string | null,
  ): void {
    const fg = this.fogGfx;
    fg.clear();

    // Doors that are open should not block sight!
    const sightBlockingWalls = walls.filter((w) => w.blocksSight && w.door !== "open");

    const fogEnabled = Boolean(fog?.enabled);
    if (fogEnabled) {
      const fogAlpha = showGmChrome ? 0.45 : 1.0;
      fg.rect(0, 0, worldW, worldH).fill({ color: 0x000000, alpha: fogAlpha });

      for (const s of fog?.revealed ?? []) {
        if (s.mode === "reveal") {
          this.drawFogShape(fg, s);
          fg.cut();
        } else {
          this.drawFogShape(fg, s);
          fg.fill({ color: 0x000000, alpha: fogAlpha });
        }
      }

      for (const vt of visionTokens) {
        const range = vt.vision?.range ?? 0;
        if (range <= 0) continue;
        const poly = computeVisibilityPolygon({ x: vt.x, y: vt.y }, range, sightBlockingWalls);
        if (poly.length >= 3) {
          fg.poly(poly.flatMap((p) => [p.x, p.y])).cut();
        }
      }
      for (const light of visionLights) {
        const range = Math.max(light.brightRange, light.dimRange ?? 0);
        if (range <= 0) continue;
        const poly = computeVisibilityPolygon({ x: light.x, y: light.y }, range, sightBlockingWalls);
        if (poly.length >= 3) {
          fg.poly(poly.flatMap((p) => [p.x, p.y])).cut();
        }
      }
    }

    // Soft colored light tint on the map for active lights
    const lg = this.lightsGfx;
    lg.clear();
    for (const light of allLights) {
      const dragPos =
        this.draggingLight && this.draggingLight.id === light.id ? this.draggingLight : light;
      const cNum = hexToColorNum(light.color ?? "#ffcc66", 0xffcc66);
      const outerR = Math.max(light.brightRange, light.dimRange ?? 0);
      if (outerR > 0) {
        lg.circle(dragPos.x, dragPos.y, outerR).fill({ color: cNum, alpha: 0.07 });
      }
      if (light.brightRange > 0) {
        lg.circle(dragPos.x, dragPos.y, light.brightRange).fill({ color: cNum, alpha: 0.09 });
      }
      if (showGmChrome && (tool === "light" || selLightId === light.id)) {
        if (outerR > 0) {
          lg.circle(dragPos.x, dragPos.y, outerR).stroke({
            color: cNum,
            width: 1.5,
            alpha: selLightId === light.id ? 0.8 : 0.4,
          });
        }
        if (light.brightRange > 0 && light.brightRange !== outerR) {
          lg.circle(dragPos.x, dragPos.y, light.brightRange).stroke({
            color: cNum,
            width: 1,
            alpha: 0.45,
          });
        }
      }
    }

    // Walls (GM sees all walls unless in Player Preview; players see interactive doors)
    const wg = this.wallsGfx;
    wg.clear();
    for (const child of this.doorHandles.removeChildren()) {
      child.destroy();
    }
    for (const child of this.lightHandles.removeChildren()) {
      child.destroy();
    }

    for (const w of walls) {
      const isDoor = Boolean(w.door && w.door !== "none");
      const isWin = isWindowWall(w);
      if (showGmChrome) {
        const color =
          w.door === "open"
            ? 0x22c55e
            : w.door === "closed"
              ? 0xf59e0b
              : w.door === "locked"
                ? 0xef4444
                : isWin
                  ? 0x67e8f9
                  : 0x38bdf8;
        wg.moveTo(w.x1, w.y1)
          .lineTo(w.x2, w.y2)
          .stroke({ color, width: isWin ? 3 : 4, alpha: isWin ? 0.78 : 0.92 });
        if (isWin) {
          const mx = (w.x1 + w.x2) / 2;
          const my = (w.y1 + w.y2) / 2;
          wg.circle(mx, my, 5)
            .fill({ color: 0x0f172a, alpha: 0.9 })
            .stroke({ color: 0x67e8f9, width: 2 });
        }
      }
      if (isDoor) {
        const mx = (w.x1 + w.x2) / 2;
        const my = (w.y1 + w.y2) / 2;
        const handle = new Graphics();
        const doorColor =
          w.door === "open" ? 0x22c55e : w.door === "locked" ? 0xef4444 : 0xf59e0b;
        handle
          .roundRect(-8, -8, 16, 16, 3)
          .fill({ color: doorColor })
          .stroke({ color: 0x0f172a, width: 2 });
        handle.position.set(mx, my);
        handle.eventMode = "static";
        handle.cursor = "pointer";
        handle.on("pointertap", (e) => {
          if (tool === "wall" || tool === "eraser") return;
          e.stopPropagation();
          sendIntent({ type: "ToggleDoor", sceneId, wallId: w.id });
        });
        this.doorHandles.addChild(handle);
      }
    }

    // GM interactive light handles
    if (showGmChrome) {
      for (const light of allLights) {
        const dragPos =
          this.draggingLight && this.draggingLight.id === light.id ? this.draggingLight : light;
        const cNum = hexToColorNum(light.color ?? "#ffcc66", 0xffcc66);
        const isSelected = selLightId === light.id;
        const handle = new Graphics();
        handle
          .circle(0, 0, isSelected ? 11 : 9)
          .fill({ color: cNum, alpha: 0.95 })
          .stroke({ color: isSelected ? 0xffffff : 0x0f172a, width: isSelected ? 3 : 2 })
          .circle(0, 0, 3.5)
          .fill({ color: 0xffffff });
        handle.position.set(dragPos.x, dragPos.y);
        handle.alpha = tool === "light" || isSelected ? 1 : 0.72;
        handle.eventMode = "static";
        handle.cursor = tool === "eraser" || (tool === "light" && lightAction.value === "erase") ? "not-allowed" : "grab";

        handle.on("pointerdown", (e: FederatedPointerEvent) => {
          if (e.button === 2) {
            e.stopPropagation();
            if (selectedLightId.value === light.id) selectedLightId.value = null;
            sendIntent({
              type: "RemoveSceneAnnotation",
              sceneId,
              target: "lights",
              itemId: light.id,
            });
            return;
          }
          if (e.button !== 0) return;
          if (tool === "eraser" || (tool === "light" && lightAction.value === "erase")) {
            e.stopPropagation();
            if (selectedLightId.value === light.id) selectedLightId.value = null;
            sendIntent({
              type: "RemoveSceneAnnotation",
              sceneId,
              target: "lights",
              itemId: light.id,
            });
            return;
          }
          if (tool !== "light" && tool !== "select") return;
          e.stopPropagation();
          selectedLightId.value = light.id;
          const vp = getViewport();
          if (!vp) return;
          this.draggingLight = { id: light.id, sceneId, x: light.x, y: light.y };
          vp.plugins.pause("drag");

          const onMove = (ev: FederatedPointerEvent) => {
            if (!this.draggingLight) return;
            const wPt = vp.toWorld(ev.global);
            this.draggingLight.x = Math.round(wPt.x);
            this.draggingLight.y = Math.round(wPt.y);
            handle.position.set(this.draggingLight.x, this.draggingLight.y);
          };
          const onUp = () => {
            vp.off("pointermove", onMove);
            vp.off("pointerup", onUp);
            vp.off("pointerupoutside", onUp);
            vp.plugins.resume("drag");
            const fin = this.draggingLight;
            this.draggingLight = null;
            if (!fin) return;
            if (fin.x !== light.x || fin.y !== light.y) {
              sendIntent({
                type: "UpdateSceneAnnotation",
                sceneId,
                target: "lights",
                item: { ...light, x: fin.x, y: fin.y },
              });
            }
          };
          vp.on("pointermove", onMove);
          vp.once("pointerup", onUp);
          vp.once("pointerupoutside", onUp);
        });

        this.lightHandles.addChild(handle);
      }
    }
  }

  private drawFogShape(g: Graphics, s: FogShape): void {
    if (s.kind === "rect") {
      g.rect(s.x, s.y, s.w, s.h);
    } else if (s.kind === "circle") {
      g.circle(s.x, s.y, s.radius);
    } else if (s.kind === "polygon" && s.points.length >= 3) {
      g.poly(s.points.flatMap((p) => [p.x, p.y]));
    }
  }
}
