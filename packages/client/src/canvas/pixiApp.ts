import { Application } from "pixi.js";
import { Viewport } from "pixi-viewport";
import { readThemeCanvasColors } from "../extensions/clientThemes";

export interface PixiCtx {
  app: Application;
  viewport: Viewport;
  width: number;
  height: number;
  setBackground: (color: number) => void;
  destroy: () => void;
}

export async function createPixi(host: HTMLElement): Promise<PixiCtx> {
  const width = host.clientWidth || window.innerWidth;
  const height = host.clientHeight || window.innerHeight;
  const themeColors = readThemeCanvasColors();

  const app = new Application();
  await app.init({
    width,
    height,
    background: themeColors.background,
    antialias: true,
    resolution: window.devicePixelRatio || 1,
    autoDensity: true,
  });
  host.appendChild(app.canvas);

  const viewport = new Viewport({
    screenWidth: width,
    screenHeight: height,
    worldWidth: 4000,
    worldHeight: 4000,
    events: app.renderer.events,
  });
  app.stage.addChild(viewport);

  //  Needed for a pointerdown over empty space to reach the viewport at all —
  //  token drags already had to ask for it (canvas/tokens.ts sets it on
  //  pointerdown), and client extensions doing the same cannot set it before
  //  the press happens.
  viewport.eventMode = "static";

  // wheel = zoom centered on cursor; right-mouse / middle = pan; pinch = mobile touch zoom.
  viewport
    .drag({ mouseButtons: "right-middle" })
    .pinch()
    .wheel({ smooth: 6 })
    .clampZoom({ minScale: 0.1, maxScale: 3 });

  const setBackground = (color: number) => {
    app.renderer.background.color = color;
  };

  const resizeCanvas = () => {
    const w = host.clientWidth || window.innerWidth;
    const h = host.clientHeight || window.innerHeight;
    if (w <= 0 || h <= 0) return;
    app.renderer.resize(w, h);
    viewport.resize(w, h, viewport.worldWidth, viewport.worldHeight);
  };

  window.addEventListener("resize", resizeCanvas);
  const observer = typeof ResizeObserver !== "undefined" ? new ResizeObserver(resizeCanvas) : null;
  if (observer) {
    observer.observe(host);
  }

  const destroy = () => {
    window.removeEventListener("resize", resizeCanvas);
    observer?.disconnect();
    app.destroy(true, { children: true });
  };

  return { app, viewport, width, height, setBackground, destroy };
}

