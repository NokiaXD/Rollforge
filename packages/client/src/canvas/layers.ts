import { Container } from "pixi.js";
import type { Viewport } from "pixi-viewport";

export interface CanvasLayers {
  readonly background: Container;
  readonly tiles: Container;
  readonly drawings: Container;
  readonly tokens: Container;
  readonly templates: Container;
  readonly notes: Container;
  readonly fog: Container;
  readonly pings: Container;
  destroy(): void;
}

export function createCanvasLayers(viewport: Viewport): CanvasLayers {
  const background = new Container();
  const tiles = new Container();
  const drawings = new Container();
  const tokens = new Container();
  const templates = new Container();
  const notes = new Container();
  const fog = new Container();
  const pings = new Container();

  background.label = "backgroundLayer";
  tiles.label = "tilesLayer";
  drawings.label = "drawingsLayer";
  tokens.label = "tokensLayer";
  templates.label = "templatesLayer";
  notes.label = "notesLayer";
  fog.label = "fogLayer";
  pings.label = "pingsLayer";

  viewport.addChild(background);
  viewport.addChild(tiles);
  viewport.addChild(drawings);
  viewport.addChild(tokens);
  viewport.addChild(templates);
  viewport.addChild(notes);
  viewport.addChild(fog);
  viewport.addChild(pings);

  return {
    background,
    tiles,
    drawings,
    tokens,
    templates,
    notes,
    fog,
    pings,
    destroy() {
      for (const layer of [background, tiles, drawings, tokens, templates, notes, fog, pings]) {
        viewport.removeChild(layer);
        layer.destroy({ children: true });
      }
    },
  };
}
