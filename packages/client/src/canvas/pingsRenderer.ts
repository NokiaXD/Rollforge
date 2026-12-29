import { Container, Graphics } from "pixi.js";
import type { Viewport } from "pixi-viewport";
import { effect } from "@preact/signals";
import { currentSceneId, lastCanvasPing } from "../state/scene";

interface ActivePing {
  x: number;
  y: number;
  color: number;
  start: number;
  gfx: Graphics;
}

const PING_DURATION_MS = 2000;

export class PingsRenderer {
  private layer: Container;
  private viewport: Viewport;
  private active: ActivePing[] = [];
  private rafId: number | null = null;
  private dispose: () => void;

  constructor(viewport: Viewport, layer: Container) {
    this.viewport = viewport;
    this.layer = layer;

    this.dispose = effect(() => {
      const ping = lastCanvasPing.value;
      if (!ping || ping.sceneId !== currentSceneId.value) return;
      const color = ping.role === "GM" ? 0xf59e0b : 0x38bdf8;
      const gfx = new Graphics();
      this.layer.addChild(gfx);
      this.active.push({ x: ping.x, y: ping.y, color, start: performance.now(), gfx });
      if (ping.pull) {
        if (typeof ping.zoom === "number" && Number.isFinite(ping.zoom)) {
          this.viewport.setZoom(Math.max(0.1, Math.min(4, ping.zoom)), true);
        }
        this.viewport.moveCenter(ping.x, ping.y);
      }
      this.startLoop();
    });
  }

  destroy(): void {
    this.dispose();
    if (this.rafId !== null) cancelAnimationFrame(this.rafId);
    for (const p of this.active) {
      this.layer.removeChild(p.gfx);
      p.gfx.destroy();
    }
    this.active = [];
  }

  private startLoop(): void {
    if (this.rafId !== null) return;
    const tick = (now: number) => {
      this.rafId = null;
      const remaining: ActivePing[] = [];
      for (const p of this.active) {
        const t = (now - p.start) / PING_DURATION_MS;
        if (t >= 1) {
          this.layer.removeChild(p.gfx);
          p.gfx.destroy();
          continue;
        }
        const radius = 12 + t * 56;
        const alpha = 1 - t;
        p.gfx.clear();
        p.gfx
          .circle(p.x, p.y, radius)
          .stroke({ color: p.color, width: 3, alpha })
          .circle(p.x, p.y, radius * 0.45)
          .stroke({ color: p.color, width: 2, alpha: alpha * 0.7 });
        remaining.push(p);
      }
      this.active = remaining;
      if (this.active.length > 0) {
        this.rafId = requestAnimationFrame(tick);
      }
    };
    this.rafId = requestAnimationFrame(tick);
  }
}
