import { Container, Graphics } from "pixi.js";
import { effect } from "@preact/signals";
import type { SceneDrawing, SceneTemplate } from "@rollforge/protocol";
import { viewedScene } from "../state/scenes";

export class AnnotationsRenderer {
  private drawingsGfx: Graphics;
  private templatesGfx: Graphics;
  private drawingsLayer: Container;
  private templatesLayer: Container;
  private dispose: () => void;

  constructor(drawingsLayer: Container, templatesLayer: Container) {
    this.drawingsLayer = drawingsLayer;
    this.templatesLayer = templatesLayer;
    this.drawingsGfx = new Graphics();
    this.templatesGfx = new Graphics();
    this.drawingsLayer.addChild(this.drawingsGfx);
    this.templatesLayer.addChild(this.templatesGfx);

    this.dispose = effect(() => {
      const scene = viewedScene.value;
      this.drawDrawings(scene?.system.drawings ?? []);
      this.drawTemplates(scene?.system.templates ?? []);
    });
  }

  destroy(): void {
    this.dispose();
    this.drawingsLayer.removeChild(this.drawingsGfx);
    this.templatesLayer.removeChild(this.templatesGfx);
    this.drawingsGfx.destroy();
    this.templatesGfx.destroy();
  }

  private drawDrawings(drawings: SceneDrawing[]): void {
    const g = this.drawingsGfx;
    g.clear();
    for (const d of drawings) {
      if (d.kind === "freehand") {
        if (d.points.length < 2) continue;
        g.moveTo(d.points[0]!.x, d.points[0]!.y);
        for (let i = 1; i < d.points.length; i++) {
          g.lineTo(d.points[i]!.x, d.points[i]!.y);
        }
        g.stroke({ color: d.color, width: d.strokeWidth, cap: "round", join: "round" });
      } else if (d.kind === "rect") {
        g.rect(d.x, d.y, d.w, d.h).stroke({ color: d.color, width: d.strokeWidth });
      } else if (d.kind === "circle") {
        g.circle(d.x, d.y, d.radius).stroke({ color: d.color, width: d.strokeWidth });
      }
    }
  }

  private drawTemplates(templates: SceneTemplate[]): void {
    const g = this.templatesGfx;
    g.clear();
    for (const t of templates) {
      if (t.kind === "circle") {
        g.circle(t.x, t.y, t.distance)
          .fill({ color: t.color, alpha: 0.22 })
          .stroke({ color: t.color, width: 2, alpha: 0.85 });
      } else if (t.kind === "cone") {
        const halfSpread = Math.PI / 6; // 60-degree cone
        const startA = t.angle - halfSpread;
        const endA = t.angle + halfSpread;
        g.moveTo(t.x, t.y)
          .arc(t.x, t.y, t.distance, startA, endA)
          .lineTo(t.x, t.y)
          .fill({ color: t.color, alpha: 0.22 })
          .stroke({ color: t.color, width: 2, alpha: 0.85 });
      } else if (t.kind === "line") {
        const ex = t.x + Math.cos(t.angle) * t.distance;
        const ey = t.y + Math.sin(t.angle) * t.distance;
        const perpX = -Math.sin(t.angle) * 15;
        const perpY = Math.cos(t.angle) * 15;
        g.poly([
          t.x + perpX,
          t.y + perpY,
          ex + perpX,
          ey + perpY,
          ex - perpX,
          ey - perpY,
          t.x - perpX,
          t.y - perpY,
        ])
          .fill({ color: t.color, alpha: 0.22 })
          .stroke({ color: t.color, width: 2, alpha: 0.85 });
      }
    }
  }
}
