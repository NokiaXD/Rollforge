import { Container, Graphics } from "pixi.js";
import { effect } from "@preact/signals";
import type { FogShape, SceneLight, WallSegment } from "@rollforge/protocol";
import { viewedScene } from "../state/scenes";
import { currentUser } from "../state/auth";
import { myUserId, tokens } from "../state/scene";
import { sendIntent } from "../net/socket";
import { computeVisibilityPolygon } from "./visionRaycast";

export class FogRenderer {
  private fogGfx: Graphics;
  private wallsGfx: Graphics;
  private doorHandles = new Container();
  private layer: Container;
  private dispose: () => void;

  constructor(layer: Container) {
    this.layer = layer;
    this.fogGfx = new Graphics();
    this.wallsGfx = new Graphics();
    this.layer.addChild(this.fogGfx);
    this.layer.addChild(this.wallsGfx);
    this.layer.addChild(this.doorHandles);

    this.dispose = effect(() => {
      const scene = viewedScene.value;
      const isGM = currentUser.value?.role === "GM";
      const me = myUserId.value;
      const tokenList = [...tokens.value.values()];
      this.render(
        scene?.id ?? "default",
        scene?.system.width ?? 4000,
        scene?.system.height ?? 4000,
        scene?.system.fog,
        scene?.system.walls ?? [],
        scene?.system.lights ?? [],
        tokenList.filter((t) => t.vision?.enabled && (isGM || t.ownerId === me || !t.ownerId)),
        isGM,
      );
    });
  }

  destroy(): void {
    this.dispose();
    this.layer.removeChild(this.fogGfx);
    this.layer.removeChild(this.wallsGfx);
    this.layer.removeChild(this.doorHandles);
    this.fogGfx.destroy();
    this.wallsGfx.destroy();
    this.doorHandles.destroy({ children: true });
  }

  private render(
    sceneId: string,
    worldW: number,
    worldH: number,
    fog: { enabled: boolean; revealed: FogShape[] } | undefined,
    walls: WallSegment[],
    lights: SceneLight[],
    visionTokens: Array<{ x: number; y: number; vision?: { enabled: boolean; range: number; dimRange?: number } }>,
    isGM: boolean,
  ): void {
    const fg = this.fogGfx;
    fg.clear();

    const fogEnabled = Boolean(fog?.enabled);
    if (fogEnabled) {
      const fogAlpha = isGM ? 0.45 : 1.0;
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

      // Dynamic vision polygons from owned tokens & scene lights
      for (const vt of visionTokens) {
        const range = vt.vision?.range ?? 0;
        if (range <= 0) continue;
        const poly = computeVisibilityPolygon({ x: vt.x, y: vt.y }, range, walls);
        if (poly.length >= 3) {
          fg.poly(poly.flatMap((p) => [p.x, p.y])).cut();
        }
      }
      for (const light of lights) {
        const range = Math.max(light.brightRange, light.dimRange ?? 0);
        if (range <= 0) continue;
        const poly = computeVisibilityPolygon({ x: light.x, y: light.y }, range, walls);
        if (poly.length >= 3) {
          fg.poly(poly.flatMap((p) => [p.x, p.y])).cut();
        }
      }
    }

    // Walls (GM sees all walls; players see interactive doors)
    const wg = this.wallsGfx;
    wg.clear();
    for (const child of this.doorHandles.removeChildren()) {
      child.destroy();
    }

    for (const w of walls) {
      const isDoor = w.door && w.door !== "none";
      if (isGM) {
        const color =
          w.door === "open"
            ? 0x22c55e
            : w.door === "closed"
              ? 0xf59e0b
              : w.door === "locked"
                ? 0xef4444
                : 0x38bdf8;
        wg.moveTo(w.x1, w.y1).lineTo(w.x2, w.y2).stroke({ color, width: 4, alpha: 0.9 });
      }
      if (isDoor) {
        const mx = (w.x1 + w.x2) / 2;
        const my = (w.y1 + w.y2) / 2;
        const handle = new Graphics();
        const doorColor =
          w.door === "open" ? 0x22c55e : w.door === "locked" ? 0xef4444 : 0xf59e0b;
        handle.roundRect(-8, -8, 16, 16, 3).fill({ color: doorColor }).stroke({ color: 0x0f172a, width: 2 });
        handle.position.set(mx, my);
        handle.eventMode = "static";
        handle.cursor = "pointer";
        handle.on("pointertap", (e) => {
          e.stopPropagation();
          sendIntent({ type: "ToggleDoor", sceneId, wallId: w.id });
        });
        this.doorHandles.addChild(handle);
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
