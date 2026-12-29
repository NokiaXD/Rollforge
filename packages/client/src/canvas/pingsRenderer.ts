import { Container, Graphics } from "pixi.js";
import type { Viewport } from "pixi-viewport";
import { effect } from "@preact/signals";
import { currentSceneId, lastCanvasLaser, lastCanvasPing } from "../state/scene";
import { syncViewportZoomSignal } from "../state/canvasToolbar";

interface ActivePing {
  x: number;
  y: number;
  color: number;
  start: number;
  gfx: Graphics;
}

interface ActiveLaserStroke {
  key: string;
  color: number;
  points: Array<{ x: number; y: number }>;
  updatedAt: number;
  doneAt: number | null;
  gfx: Graphics;
}

const PING_DURATION_MS = 2000;
const LASER_IDLE_EXPIRE_MS = 1200;
const LASER_FADE_MS = 950;

export class PingsRenderer {
  private layer: Container;
  private viewport: Viewport;
  private active: ActivePing[] = [];
  private lasers = new Map<string, ActiveLaserStroke>();
  private rafId: number | null = null;
  private disposePing: () => void;
  private disposeLaser: () => void;

  constructor(viewport: Viewport, layer: Container) {
    this.viewport = viewport;
    this.layer = layer;

    this.disposePing = effect(() => {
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
        syncViewportZoomSignal();
      }
      this.startLoop();
    });

    this.disposeLaser = effect(() => {
      const laser = lastCanvasLaser.value;
      if (!laser || laser.sceneId !== currentSceneId.value) return;
      const key = `${laser.userId}:${laser.strokeId}`;
      const now = performance.now();
      let entry = this.lasers.get(key);
      if (!entry) {
        const gfx = new Graphics();
        this.layer.addChild(gfx);
        entry = {
          key,
          color: laser.color,
          points: [],
          updatedAt: now,
          doneAt: null,
          gfx,
        };
        this.lasers.set(key, entry);
      }
      entry.color = laser.color;
      entry.points.push(...laser.points);
      if (entry.points.length > 600) {
        entry.points.splice(0, entry.points.length - 600);
      }
      entry.updatedAt = now;
      if (laser.done) {
        entry.doneAt = now;
      }
      this.startLoop();
    });
  }

  destroy(): void {
    this.disposePing();
    this.disposeLaser();
    if (this.rafId !== null) cancelAnimationFrame(this.rafId);
    for (const p of this.active) {
      this.layer.removeChild(p.gfx);
      p.gfx.destroy();
    }
    this.active = [];
    for (const l of this.lasers.values()) {
      this.layer.removeChild(l.gfx);
      l.gfx.destroy();
    }
    this.lasers.clear();
  }

  private startLoop(): void {
    if (this.rafId !== null) return;
    const tick = (now: number) => {
      this.rafId = null;

      // 1. Pings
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

      // 2. Ephemeral Laser Pointer strokes
      for (const [key, stroke] of this.lasers) {
        const fadeAnchor =
          stroke.doneAt ??
          (now - stroke.updatedAt >= LASER_IDLE_EXPIRE_MS
            ? stroke.updatedAt + LASER_IDLE_EXPIRE_MS
            : null);
        const fadeT = fadeAnchor !== null ? (now - fadeAnchor) / LASER_FADE_MS : 0;
        if (fadeT >= 1) {
          this.layer.removeChild(stroke.gfx);
          stroke.gfx.destroy();
          this.lasers.delete(key);
          continue;
        }
        const alpha = Math.max(0, 1 - Math.max(0, fadeT));
        const g = stroke.gfx;
        g.clear();
        const pts = stroke.points;
        if (pts.length >= 2) {
          g.moveTo(pts[0]!.x, pts[0]!.y);
          for (let i = 1; i < pts.length; i++) {
            g.lineTo(pts[i]!.x, pts[i]!.y);
          }
          g.stroke({
            color: stroke.color,
            width: 9,
            alpha: alpha * 0.25,
            cap: "round",
            join: "round",
          });

          g.moveTo(pts[0]!.x, pts[0]!.y);
          for (let i = 1; i < pts.length; i++) {
            g.lineTo(pts[i]!.x, pts[i]!.y);
          }
          g.stroke({
            color: stroke.color,
            width: 3.5,
            alpha: alpha * 0.95,
            cap: "round",
            join: "round",
          });
        }
        const tip = pts[pts.length - 1];
        if (tip && fadeAnchor === null) {
          g.circle(tip.x, tip.y, 6)
            .fill({ color: 0xffffff, alpha: 0.95 })
            .stroke({ color: stroke.color, width: 3, alpha: 0.9 });
        }
      }

      if (this.active.length > 0 || this.lasers.size > 0) {
        this.rafId = requestAnimationFrame(tick);
      }
    };
    this.rafId = requestAnimationFrame(tick);
  }
}
