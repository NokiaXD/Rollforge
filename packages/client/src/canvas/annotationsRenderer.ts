import { Container, Graphics, Text } from "pixi.js";
import { effect } from "@preact/signals";
import {
  measureGridDistance,
  type Scene,
  type SceneDrawing,
  type SceneTemplate,
} from "@rollforge/protocol";
import { effectiveIsGM, templateShowCells } from "../state/canvasToolbar";
import { viewedScene } from "../state/scenes";
import { computeAffectedTemplateCells } from "./canvasToolMath";

export class AnnotationsRenderer {
  private drawingsGfx: Graphics;
  private drawingsTextLayer: Container;
  private templatesCellsGfx: Graphics;
  private templatesGfx: Graphics;
  private templatesTextLayer: Container;
  private drawingsLayer: Container;
  private templatesLayer: Container;
  private dispose: () => void;

  constructor(drawingsLayer: Container, templatesLayer: Container) {
    this.drawingsLayer = drawingsLayer;
    this.templatesLayer = templatesLayer;
    this.drawingsGfx = new Graphics();
    this.drawingsTextLayer = new Container();
    this.templatesCellsGfx = new Graphics();
    this.templatesGfx = new Graphics();
    this.templatesTextLayer = new Container();

    this.drawingsLayer.addChild(this.drawingsGfx, this.drawingsTextLayer);
    this.templatesLayer.addChild(
      this.templatesCellsGfx,
      this.templatesGfx,
      this.templatesTextLayer,
    );

    this.dispose = effect(() => {
      const scene = viewedScene.value;
      const isGM = effectiveIsGM.value;
      const showCells = templateShowCells.value;
      this.drawDrawings(scene?.system.drawings ?? [], isGM);
      this.drawTemplates(scene?.system.templates ?? [], isGM, showCells, scene);
    });
  }

  destroy(): void {
    this.dispose();
    this.clearContainer(this.drawingsTextLayer);
    this.clearContainer(this.templatesTextLayer);
    this.drawingsLayer.removeChild(this.drawingsGfx, this.drawingsTextLayer);
    this.templatesLayer.removeChild(
      this.templatesCellsGfx,
      this.templatesGfx,
      this.templatesTextLayer,
    );
    this.drawingsGfx.destroy();
    this.drawingsTextLayer.destroy({ children: true });
    this.templatesCellsGfx.destroy();
    this.templatesGfx.destroy();
    this.templatesTextLayer.destroy({ children: true });
  }

  private clearContainer(container: Container): void {
    for (const child of container.removeChildren()) {
      child.destroy();
    }
  }

  private drawDrawings(drawings: SceneDrawing[], isGM: boolean): void {
    const g = this.drawingsGfx;
    g.clear();
    this.clearContainer(this.drawingsTextLayer);

    for (const d of drawings) {
      if (d.hidden && !isGM) continue;
      const strokeAlpha = d.hidden ? 0.55 : 0.95;

      if (d.kind === "freehand") {
        if (d.points.length === 0) continue;
        if (d.points.length === 1) {
          g.circle(d.points[0]!.x, d.points[0]!.y, Math.max(2, d.strokeWidth / 2)).fill({
            color: d.color,
            alpha: strokeAlpha,
          });
          continue;
        }
        g.moveTo(d.points[0]!.x, d.points[0]!.y);
        for (let i = 1; i < d.points.length; i++) {
          g.lineTo(d.points[i]!.x, d.points[i]!.y);
        }
        g.stroke({
          color: d.color,
          width: d.strokeWidth,
          alpha: strokeAlpha,
          cap: "round",
          join: "round",
        });
      } else if (d.kind === "line") {
        g.moveTo(d.x1, d.y1)
          .lineTo(d.x2, d.y2)
          .stroke({
            color: d.color,
            width: d.strokeWidth,
            alpha: strokeAlpha,
            cap: "round",
          });
        if (d.arrow) {
          const ang = Math.atan2(d.y2 - d.y1, d.x2 - d.x1);
          const headLen = Math.max(12, d.strokeWidth * 3.5);
          const nose = d.strokeWidth * 0.6;
          g.poly([
            d.x2 + Math.cos(ang) * nose,
            d.y2 + Math.sin(ang) * nose,
            d.x2 - Math.cos(ang - 0.52) * headLen,
            d.y2 - Math.sin(ang - 0.52) * headLen,
            d.x2 - Math.cos(ang + 0.52) * headLen,
            d.y2 - Math.sin(ang + 0.52) * headLen,
          ]).fill({ color: d.color, alpha: strokeAlpha });
        }
      } else if (d.kind === "rect") {
        g.rect(d.x, d.y, d.w, d.h);
        if (d.fill) {
          g.fill({ color: d.color, alpha: d.hidden ? 0.12 : (d.fillAlpha ?? 0.22) });
          g.rect(d.x, d.y, d.w, d.h);
        }
        g.stroke({ color: d.color, width: d.strokeWidth, alpha: strokeAlpha });
      } else if (d.kind === "circle") {
        g.circle(d.x, d.y, d.radius);
        if (d.fill) {
          g.fill({ color: d.color, alpha: d.hidden ? 0.12 : (d.fillAlpha ?? 0.22) });
          g.circle(d.x, d.y, d.radius);
        }
        g.stroke({ color: d.color, width: d.strokeWidth, alpha: strokeAlpha });
      } else if (d.kind === "text") {
        if (!d.text.trim()) continue;
        const label = new Text({
          text: d.text,
          style: {
            fontFamily: "Inter, system-ui, sans-serif",
            fontSize: Math.max(10, Math.min(96, d.fontSize)),
            fontWeight: "700",
            fill: d.color,
            stroke: { color: 0x0f172a, width: 3.5, join: "round" },
          },
          resolution: 2,
        });
        label.position.set(d.x, d.y);
        label.alpha = strokeAlpha;
        this.drawingsTextLayer.addChild(label);
      }
    }
  }

  private drawTemplates(
    templates: SceneTemplate[],
    isGM: boolean,
    showCells: boolean,
    scene: Scene | null,
  ): void {
    const cg = this.templatesCellsGfx;
    const g = this.templatesGfx;
    cg.clear();
    g.clear();
    this.clearContainer(this.templatesTextLayer);

    const gridSize = scene?.system.grid.size ?? 50;
    const gridType = scene?.system.grid.type ?? "square";
    const cellLen = scene?.system.cellLength ?? 5;
    const units = scene?.system.units ?? "ft";
    const diagonalRule = scene?.system.diagonalRule ?? "5-5-5";
    const worldW = scene?.system.width ?? 4000;
    const worldH = scene?.system.height ?? 4000;
    const offX = scene?.system.grid.offsetX ?? 0;
    const offY = scene?.system.grid.offsetY ?? 0;

    for (const t of templates) {
      if (t.hidden && !isGM) continue;
      const fillAlpha = t.hidden ? 0.08 : 0.2;
      const strokeAlpha = t.hidden ? 0.45 : 0.88;
      const strokeWidth = t.hidden ? 1.5 : 2.2;

      if (showCells && gridType === "square") {
        const affected = computeAffectedTemplateCells(t, gridSize, worldW, worldH, offX, offY);
        for (const c of affected) {
          cg.rect(c.x + 1, c.y + 1, Math.max(2, c.w - 2), Math.max(2, c.h - 2))
            .fill({ color: t.color, alpha: t.hidden ? 0.06 : 0.14 })
            .stroke({ color: t.color, width: 1, alpha: t.hidden ? 0.18 : 0.35 });
        }
      }

      let labelPos = { x: t.x, y: t.y };

      if (t.kind === "circle") {
        g.circle(t.x, t.y, t.distance)
          .fill({ color: t.color, alpha: fillAlpha })
          .stroke({ color: t.color, width: strokeWidth, alpha: strokeAlpha });
        labelPos = { x: t.x, y: t.y - Math.min(t.distance, 24) };
      } else if (t.kind === "cone") {
        const halfSpread = (t.coneAngle ?? Math.PI / 3) / 2;
        const startA = t.angle - halfSpread;
        const endA = t.angle + halfSpread;
        g.moveTo(t.x, t.y)
          .arc(t.x, t.y, t.distance, startA, endA)
          .lineTo(t.x, t.y)
          .fill({ color: t.color, alpha: fillAlpha })
          .stroke({ color: t.color, width: strokeWidth, alpha: strokeAlpha });
        labelPos = {
          x: t.x + Math.cos(t.angle) * (t.distance * 0.55),
          y: t.y + Math.sin(t.angle) * (t.distance * 0.55),
        };
      } else if (t.kind === "line") {
        const ex = t.x + Math.cos(t.angle) * t.distance;
        const ey = t.y + Math.sin(t.angle) * t.distance;
        const halfW = (t.width ?? gridSize) / 2;
        const perpX = -Math.sin(t.angle) * halfW;
        const perpY = Math.cos(t.angle) * halfW;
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
          .fill({ color: t.color, alpha: fillAlpha })
          .stroke({ color: t.color, width: strokeWidth, alpha: strokeAlpha });
        labelPos = { x: (t.x + ex) / 2, y: (t.y + ey) / 2 };
      } else if (t.kind === "rect") {
        const halfL = t.distance / 2;
        const halfW = (t.width ?? t.distance) / 2;
        const cos = Math.cos(t.angle);
        const sin = Math.sin(t.angle);
        const dxL = cos * halfL;
        const dyL = sin * halfL;
        const dxW = -sin * halfW;
        const dyW = cos * halfW;
        g.poly([
          t.x - dxL - dxW,
          t.y - dyL - dyW,
          t.x + dxL - dxW,
          t.y + dyL - dyW,
          t.x + dxL + dxW,
          t.y + dyL + dyW,
          t.x - dxL + dxW,
          t.y - dyL + dyW,
        ])
          .fill({ color: t.color, alpha: fillAlpha })
          .stroke({ color: t.color, width: strokeWidth, alpha: strokeAlpha });
        labelPos = { x: t.x, y: t.y };
      }

      // Origin anchor dot + measurement label
      g.circle(t.x, t.y, 4)
        .fill({ color: 0xffffff, alpha: strokeAlpha })
        .stroke({ color: 0x0f172a, width: 1.5 });

      const endX = t.x + Math.cos(t.angle) * t.distance;
      const endY = t.y + Math.sin(t.angle) * t.distance;
      const distRes = measureGridDistance({
        x1: t.x,
        y1: t.y,
        x2: endX,
        y2: endY,
        cellSize: gridSize,
        cellLength: cellLen,
        gridType,
        diagonalRule,
      });
      if (distRes.distance > 0) {
        const valText =
          units === "m" ? `${distRes.distance.toFixed(1)} m` : `${Math.round(distRes.distance)} ft`;
        const tag = new Text({
          text: t.kind === "circle" ? `R ${valText}` : valText,
          style: {
            fontFamily: "JetBrains Mono, monospace",
            fontSize: 11,
            fontWeight: "700",
            fill: 0xf8fafc,
            stroke: { color: 0x0f172a, width: 3 },
          },
          resolution: 2,
        });
        tag.anchor.set(0.5);
        tag.position.set(labelPos.x, labelPos.y);
        tag.alpha = strokeAlpha;
        this.templatesTextLayer.addChild(tag);
      }
    }
  }
}
