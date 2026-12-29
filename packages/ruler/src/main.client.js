//  Served RAW at /api/extension-sources/ruler.js and parsed by the BROWSER as
//  plain ESM:
//    - no JSX, only h() — the browser has no JSX transform;
//    - no relative imports and no bare imports: preact comes from api.ui.preact
//      and Pixi classes from api.canvas.pixi so this works both in Vite dev and
//      in the Express-served production build.

let h, useEffect, useState;

const TOOL_ID = "ext:ruler:ruler";
const FADE_MS = 400;
const COLOR = 0xffe066;
const WIDTH = 5;
const THIN = 3;
const ARROW = 26;
const NOSE = 12;

const SHAPES = [
  ["line", "Línea"],
  ["square", "Cuadrado"],
  ["circle", "Círculo"],
];

const SNAPS = [
  ["center", "Centro"],
  ["corner", "Esquina"],
  ["off", "Libre"],
];

const opts = { on: false, shape: "line", snap: "center", fade: true };
const subs = new Set();

let api = null;
let vp = null;
let box = null;
let gfx = null;
let tag = null;
let bound = [];
let anchor = null;
let tip = null;
let drawing = false;
let fadeAt = 0;
let fadeRaf = 0;

function computeHexCells(dxSigned, dySigned, cell, gridType) {
  const radius = cell / Math.sqrt(3);
  const sx = gridType === "hex" ? dxSigned : dySigned;
  const sy = gridType === "hex" ? dySigned : dxSigned;
  const q = ((2 / 3) * sx) / radius;
  const r = ((-1 / 3) * sx + (Math.sqrt(3) / 3) * sy) / radius;
  const rq = Math.round(q);
  const rr = Math.round(r);
  const rs = Math.round(-q - r);
  const qDiff = Math.abs(rq - q);
  const rDiff = Math.abs(rr - r);
  const sDiff = Math.abs(rs - (-q - r));
  let aq = rq;
  let ar = rr;
  let as = rs;
  if (qDiff > rDiff && qDiff > sDiff) {
    aq = -ar - as;
  } else if (rDiff > sDiff) {
    ar = -aq - as;
  } else {
    as = -aq - ar;
  }
  return Math.max(Math.abs(aq), Math.abs(ar), Math.abs(as));
}

//  Pure, tested by test/measure.test.js without a browser.
//  Default gridType="square" and diagonalRule=undefined keep classic euclidean
//  behaviour when no diagonalRule is passed; when the scene specifies "5-5-5",
//  "5-10-5", or a hex grid, snapped measurements honour the scene's tactical rule.
export function measure(
  ax,
  ay,
  bx,
  by,
  cell,
  cellLength,
  units,
  snap = "off",
  gridType = "square",
  diagonalRule = undefined,
) {
  const dxSigned = bx - ax;
  const dySigned = by - ay;
  const dx = Math.abs(dxSigned);
  const dy = Math.abs(dySigned);
  const dist = cell > 0 ? Math.hypot(dx, dy) : 0;
  const raw = cell > 0 ? dist / cell : 0;

  let cells;
  if (!(cell > 0) || dist === 0) {
    cells = 0;
  } else if (gridType === "gridless" || snap === "off" || diagonalRule === "euclidean") {
    cells = raw;
  } else if (gridType === "hex" || gridType === "hex-pointy") {
    cells = computeHexCells(dxSigned, dySigned, cell, gridType);
  } else if (diagonalRule === "5-5-5" || diagonalRule === "5-10-5") {
    const cx = snap === "corner" ? (dx > 0 ? Math.ceil(dx / cell - 1e-9) : 0) : Math.round(dx / cell);
    const cy = snap === "corner" ? (dy > 0 ? Math.ceil(dy / cell - 1e-9) : 0) : Math.round(dy / cell);
    const diag = Math.min(cx, cy);
    const straight = Math.abs(cx - cy);
    cells = diagonalRule === "5-10-5" ? straight + diag + Math.floor(diag / 2) : straight + diag;
  } else {
    cells = snap === "center" ? Math.round(raw) : snap === "corner" ? (dist > 0 ? Math.ceil(raw - 1e-9) : 0) : raw;
  }

  const value = cells * cellLength;
  const amount = units === "m" ? `${value.toFixed(1)} m` : `${Math.round(value)} ft`;
  const round = Math.round(cells * 10) / 10;
  const shown = Number.isInteger(round) ? String(round) : round.toFixed(1);
  return { cells, value, text: `${amount} - ${shown} ${round === 1 ? "casilla" : "casillas"}` };
}

export function snapPoint(p, cell, mode) {
  if (mode === "off" || !(cell > 0)) return p;
  const off = mode === "center" ? 0.5 : 0;
  return {
    x: (Math.round(p.x / cell - off) + off) * cell,
    y: (Math.round(p.y / cell - off) + off) * cell,
  };
}

export function squarePoints(ax, ay, bx, by) {
  const dx = bx - ax;
  const dy = by - ay;
  const r = Math.hypot(dx, dy);
  if (!(r > 0)) return null;
  const ux = dx / r;
  const uy = dy / r;
  const vx = -uy;
  const vy = ux;
  return [
    { x: ax + ux * r + vx * r, y: ay + uy * r + vy * r },
    { x: ax + ux * r - vx * r, y: ay + uy * r - vy * r },
    { x: ax - ux * r - vx * r, y: ay - uy * r - vy * r },
    { x: ax - ux * r + vx * r, y: ay - uy * r + vy * r },
  ];
}

function anchorFor(p) {
  const cell = api.scene.cellSize();
  for (const t of api.scene.tokens()) {
    if (t.hidden && api.context.role !== "GM") continue;
    const hw = (t.w * cell) / 2;
    const hh = (t.h * cell) / 2;
    if (p.x >= t.x - hw && p.x <= t.x + hw && p.y >= t.y - hh && p.y <= t.y + hh) {
      return { x: t.x, y: t.y };
    }
  }
  return p;
}

function clear() {
  cancelAnimationFrame(fadeRaf);
  fadeRaf = 0;
  anchor = null;
  tip = null;
  drawing = false;
  if (box) {
    box.alpha = 1;
    draw();
  }
}

function currentGridRules() {
  const vs = api && api.scene.viewedScene ? api.scene.viewedScene() : null;
  return {
    gridType: (vs && vs.grid && vs.grid.type) || "square",
    diagonalRule: (vs && vs.diagonalRule) || "5-5-5",
  };
}

function draw() {
  if (!gfx || !tag) return;
  gfx.clear();
  if (!anchor || !tip) {
    tag.text = "";
    return;
  }
  const rules = currentGridRules();
  const m = measure(
    anchor.x,
    anchor.y,
    tip.x,
    tip.y,
    api.scene.cellSize(),
    api.scene.cellLength(),
    api.scene.units(),
    opts.snap,
    rules.gridType,
    rules.diagonalRule,
  );
  tag.text = m.text;

  if (opts.shape === "square") {
    const q = squarePoints(anchor.x, anchor.y, tip.x, tip.y);
    if (!q) return;
    gfx
      .poly(q.flatMap((p) => [p.x, p.y]))
      .fill({ color: COLOR, alpha: 0.15 })
      .stroke({ color: COLOR, width: WIDTH })
      .moveTo(anchor.x, anchor.y)
      .lineTo(tip.x, tip.y)
      .stroke({ color: COLOR, width: THIN });
    tag.position.set(anchor.x, anchor.y);
    return;
  }
  if (opts.shape === "circle") {
    const r = Math.hypot(tip.x - anchor.x, tip.y - anchor.y);
    gfx
      .circle(anchor.x, anchor.y, r)
      .fill({ color: COLOR, alpha: 0.12 })
      .stroke({ color: COLOR, width: WIDTH })
      .moveTo(anchor.x, anchor.y)
      .lineTo(tip.x, tip.y)
      .stroke({ color: COLOR, width: THIN });
    tag.position.set(anchor.x, anchor.y - r);
    return;
  }
  gfx.moveTo(anchor.x, anchor.y).lineTo(tip.x, tip.y).stroke({ color: COLOR, width: WIDTH });
  const ang = Math.atan2(tip.y - anchor.y, tip.x - anchor.x);
  gfx
    .poly([
      tip.x + Math.cos(ang) * NOSE,
      tip.y + Math.sin(ang) * NOSE,
      tip.x - Math.cos(ang - 0.55) * ARROW,
      tip.y - Math.sin(ang - 0.55) * ARROW,
      tip.x - Math.cos(ang + 0.55) * ARROW,
      tip.y - Math.sin(ang + 0.55) * ARROW,
    ])
    .fill({ color: COLOR });
  tag.position.set((anchor.x + tip.x) / 2, (anchor.y + tip.y) / 2);
}

function onDown(e) {
  if (!opts.on || e.button !== 0) return;
  if (vp && (vp.cursor === "grab" || vp.cursor === "grabbing")) return;
  cancelAnimationFrame(fadeRaf);
  fadeRaf = 0;
  drawing = true;
  anchor = snapPoint(anchorFor(vp.toWorld(e.global)), api.scene.cellSize(), opts.snap);
  tip = anchor;
  box.alpha = 1;
  draw();
}

function onMove(e) {
  if (!drawing) return;
  const p = vp.toWorld(e.global);
  tip = snapPoint(p, api.scene.cellSize(), opts.snap);
  draw();
}

function onUp() {
  if (!drawing) return;
  drawing = false;
  if (!opts.fade) return;
  fadeAt = performance.now();
  const step = () => {
    const k = Math.min(1, (performance.now() - fadeAt) / FADE_MS);
    box.alpha = 1 - k;
    draw();
    fadeRaf = k < 1 ? requestAnimationFrame(step) : 0;
    if (k >= 1) clear();
  };
  fadeRaf = requestAnimationFrame(step);
}

function isTyping(e) {
  const t = e.target;
  return (
    !!t &&
    (t.tagName === "INPUT" ||
      t.tagName === "TEXTAREA" ||
      t.tagName === "SELECT" ||
      t.isContentEditable === true)
  );
}

function emit() {
  for (const fn of [...subs]) fn();
}

function setSnap(id) {
  opts.snap = id;
  emit();
  if (box) draw();
}

function toggleRulerTool() {
  if (api && api.ui.getActiveCanvasTool && api.ui.setActiveCanvasTool) {
    const cur = api.ui.getActiveCanvasTool();
    api.ui.setActiveCanvasTool(cur === TOOL_ID ? "select" : TOOL_ID);
    return;
  }
  opts.on = !opts.on;
  if (!opts.on) clear();
  emit();
}

function onKey(e) {
  if (e.ctrlKey || e.metaKey || e.altKey) return;
  if (isTyping(e)) return;
  if (e.key === "Escape") {
    if (anchor || tip) {
      clear();
    } else if (opts.on && api && api.ui.setActiveCanvasTool) {
      api.ui.setActiveCanvasTool("select");
    }
    return;
  }
  if (e.key !== "r" && e.key !== "R") return;
  e.preventDefault();
  if (e.shiftKey) {
    if (!opts.on && api && api.ui.setActiveCanvasTool) {
      api.ui.setActiveCanvasTool(TOOL_ID);
    }
    setSnap(SNAPS[(SNAPS.findIndex(([id]) => id === opts.snap) + 1) % SNAPS.length][0]);
  } else {
    toggleRulerTool();
  }
}

function attach(next) {
  if (vp) for (const [ev, fn] of bound) vp.off(ev, fn);
  if (vp && box) vp.removeChild(box);
  if (box) box.destroy({ children: true });

  vp = next;
  vp.sortableChildren = true;
  box = new api.canvas.pixi.Container();
  box.zIndex = 1000;
  gfx = new api.canvas.pixi.Graphics();
  tag = new api.canvas.pixi.Text({
    text: "",
    style: {
      fill: 0xffffff,
      fontSize: 15,
      fontFamily: "system-ui",
      stroke: { color: 0x000000, width: 4, join: "round" },
    },
  });
  tag.anchor.set(0.5);
  box.addChild(gfx, tag);
  vp.addChild(box);

  bound = [
    ["pointerdown", onDown],
    ["pointermove", onMove],
    ["pointerup", onUp],
    ["pointerupoutside", onUp],
  ];
  for (const [ev, fn] of bound) vp.on(ev, fn);
  clear();
}

function Subbar() {
  const [, bump] = useState(0);
  useEffect(() => {
    const fn = () => bump((n) => n + 1);
    subs.add(fn);
    return () => {
      subs.delete(fn);
    };
  }, []);

  const rules = currentGridRules();

  return h(
    "div",
    {
      class:
        "flex flex-wrap items-center gap-1.5 text-[11px] text-[var(--rf-on-surface)]",
    },
    h(
      "div",
      { class: "flex items-center gap-0.5 rounded-[var(--rf-r-pill)] bg-[var(--rf-surface-low)] p-0.5" },
      SHAPES.map(([id, text]) =>
        h(
          "button",
          {
            key: id,
            type: "button",
            onClick: () => {
              opts.shape = id;
              emit();
              if (box) draw();
            },
            class: `rounded-[var(--rf-r-pill)] px-2.5 py-1 text-[11px] font-bold transition-colors cursor-pointer ${
              opts.shape === id
                ? "bg-[var(--rf-primary-container)] text-[var(--rf-on-primary-container)]"
                : "text-[var(--rf-on-surface-variant)] hover:text-[var(--rf-on-surface)]"
            }`,
          },
          text,
        ),
      ),
    ),
    h("span", { class: "h-4 w-px bg-[var(--rf-outline-variant)]" }),
    h(
      "div",
      {
        title: "Ajuste a cuadrícula (Shift+R)",
        class: "flex items-center gap-0.5 rounded-[var(--rf-r-pill)] bg-[var(--rf-surface-low)] p-0.5",
      },
      SNAPS.map(([id, text]) =>
        h(
          "button",
          {
            key: id,
            type: "button",
            onClick: () => setSnap(id),
            class: `rounded-[var(--rf-r-pill)] px-2 py-1 text-[11px] font-bold transition-colors cursor-pointer ${
              opts.snap === id
                ? "bg-[var(--rf-secondary-container)] text-[var(--rf-on-secondary-container)]"
                : "text-[var(--rf-on-surface-variant)] hover:text-[var(--rf-on-surface)]"
            }`,
          },
          text,
        ),
      ),
    ),
    h(
      "button",
      {
        type: "button",
        title: "Desvanecer línea al soltar el clic",
        onClick: () => {
          opts.fade = !opts.fade;
          if (opts.fade && !drawing && anchor) clear();
          emit();
        },
        class: `rounded-[var(--rf-r-pill)] px-2.5 py-1 text-[11px] font-bold transition-colors cursor-pointer ${
          opts.fade
            ? "bg-[var(--rf-tertiary-container)] text-[var(--rf-on-tertiary-container)]"
            : "bg-[var(--rf-surface-low)] text-[var(--rf-on-surface-variant)] hover:text-[var(--rf-on-surface)]"
        }`,
      },
      opts.fade ? "Auto-borrar" : "Fijar trazo",
    ),
    h(
      "span",
      {
        class:
          "hidden sm:inline-flex items-center gap-1 rounded-[var(--rf-r-pill)] bg-[var(--rf-surface-low)] px-2.5 py-1 font-mono text-[10px] text-[var(--rf-on-surface-variant)]",
      },
      `1 cas = ${api.scene.cellLength()} ${api.scene.units() === "m" ? "m" : "ft"} · ${rules.diagonalRule}`,
    ),
  );
}

export default function activate(host) {
  api = host;
  ({ h, useEffect, useState } = api.ui.preact);
  api.canvas.onReady(attach);
  window.addEventListener("keydown", onKey);

  if (host.ui.registerCanvasTool) {
    host.ui.registerCanvasTool({
      id: "ruler",
      label: "Regla",
      title: "Medir distancia (Shift+R cambia ajuste)",
      icon: "nf-fa-ruler_vertical",
      group: "interact",
      order: 30,
      kind: "tool",
      shortcut: "R",
      showOnMobile: true,
      onActivate: () => {
        opts.on = true;
        emit();
      },
      onDeactivate: () => {
        opts.on = false;
        clear();
        emit();
      },
      subbar: Subbar,
    });
  }
}
