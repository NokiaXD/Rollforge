import {
  Assets,
  Container,
  FederatedPointerEvent,
  Graphics,
  Sprite,
  Text,
  type Texture,
} from "pixi.js";
import type { Viewport } from "pixi-viewport";
import { effect } from "@preact/signals";
import { measureGridDistance, type Intent } from "@rollforge/protocol";
import type { Token } from "../state/scene";
import {
  activeCanvasTool,
  cellSize,
  draggedTokenPosition,
  focusedTokenId,
  hoveredTokenId,
  locks,
  markTokenPointerDown,
  myUserId,
  selectedTokenIds,
  selectToken,
  targetsByUser,
  targetUserColor,
  tokens,
  usersTargetingToken,
  viewedScene,
} from "../state/scene";
import { currentUser } from "../state/auth";
import { effectiveIsGM } from "../state/canvasToolbar";
import { documents } from "../state/documents";
import { activeCombatTokenId } from "../state/combat";
import { openDocument } from "../state/ui";
import { runClientFilter } from "../extensions/clientHooks";
import { conditionColor } from "../state/conditions";
import { identiconCells, tokenSeed, type IdenticonCells } from "./identicon";
import { resolveTokenBars } from "./tokenBars";

const THROTTLE_MS = 50; // ~20Hz cap; client-side throttle per plan Paso 4.

// The identicon / image owns the token's interior, so lock/focus/selection live on the border.
const COLORS = {
  own: 0xff9f43,
  lockedOther: 0x9b59b6,
  focus: 0xffeb3b,
  selected: 0x38bdf8,
  hover: 0x94a3b8,
  activeTurn: 0x00e5ff,
  targetSelf: 0xef4444,
  empty: 0x1c212a,
  ghost: 0x38bdf8,
  hiddenBadge: 0x64748b,
  barTrack: 0x0f172a,
  dispositionFriendly: 0x22c55e,
  dispositionNeutral: 0xf59e0b,
  dispositionHostile: 0xef4444,
  dispositionSecret: 0xa855f7,
};

const NAME_MAX_CHARS = 24;

// Snap position to grid. Odd dimensions align to cell centers; even dimensions (2x2, 4x4) align to intersections.
export function snapToGrid(
  x: number,
  y: number,
  cell: number,
  w = 1,
  h = 1,
): { x: number; y: number } {
  const offX = Math.max(1, Math.round(w)) % 2 === 1 ? cell / 2 : 0;
  const offY = Math.max(1, Math.round(h)) % 2 === 1 ? cell / 2 : 0;
  return {
    x: Math.round((x - offX) / cell) * cell + offX,
    y: Math.round((y - offY) / cell) * cell + offY,
  };
}

export interface TokenSpriteOptions {
  viewport: Viewport;
  token: Token;
  sendIntent: (intent: Intent) => void;
  onGroupDragPreview?: (leaderId: string, dx: number | null, dy: number | null) => void;
}

export class TokenSprite {
  readonly container: Container;
  private bgGfx: Graphics;
  private imgSprite: Sprite;
  private imgMask: Graphics;
  private overlayGfx: Graphics;
  private nameBg: Graphics;
  private nameText: Text;
  private condOverflowText: Text;
  private barLabelText: Text;
  private elevationText: Text;
  private dragDistText: Text;
  private auraGfx: Graphics;

  private token: Token;
  private identicon: IdenticonCells;
  private currentImgUrl: string | undefined = undefined;
  private imgLoadSeq = 0;
  private hasLoadedTexture = false;
  private hovered = false;
  private dragging = false;
  private pendingDrag = false;
  private groupDragActive = false;
  private hasSentMoveInDrag = false;
  private lastSentX = 0;
  private lastSentY = 0;
  private pausedViewportDrag = false;
  private dragStartX = 0;
  private dragStartY = 0;
  private grabOffsetX = 0;
  private grabOffsetY = 0;
  private lastSent = 0;
  private destroyed = false;

  private readonly viewport: Viewport;
  private readonly sendIntent: (i: Intent) => void;
  private readonly onGroupDragPreview: TokenSpriteOptions["onGroupDragPreview"];
  private disposers: Array<() => void> = [];

  // Client-side tween state. Remote updates arrive at ~20Hz (THROTTLE_MS); we interpolate to 60fps.
  private targetX = 0;
  private targetY = 0;
  private tweenFromX = 0;
  private tweenFromY = 0;
  private tweenStart = 0;
  private tweening = false;
  private rafHandle: number | null = null;
  private lastTapAt = 0;
  private static readonly TWEEN_MS = 80;
  private static readonly DBLCLICK_MS = 320;

  constructor(opts: TokenSpriteOptions) {
    this.viewport = opts.viewport;
    this.token = opts.token;
    this.sendIntent = opts.sendIntent;
    this.onGroupDragPreview = opts.onGroupDragPreview;
    this.targetX = opts.token.x;
    this.targetY = opts.token.y;

    this.container = new Container();
    this.container.eventMode = "static";
    this.container.cursor = "pointer";
    this.container.position.set(opts.token.x, opts.token.y);

    this.identicon = identiconCells(tokenSeed(opts.token.id, opts.token.actorId));

    this.auraGfx = new Graphics();
    this.container.addChild(this.auraGfx);

    this.bgGfx = new Graphics();
    this.container.addChild(this.bgGfx);

    this.imgMask = new Graphics();
    this.container.addChild(this.imgMask);

    this.imgSprite = new Sprite();
    this.imgSprite.anchor.set(0.5);
    this.imgSprite.visible = false;
    this.imgSprite.mask = this.imgMask;
    this.container.addChild(this.imgSprite);

    this.overlayGfx = new Graphics();
    this.container.addChild(this.overlayGfx);

    this.nameBg = new Graphics();
    this.nameBg.visible = false;
    this.container.addChild(this.nameBg);

    this.nameText = new Text({
      text: "",
      style: {
        fontFamily: "Inter, system-ui, sans-serif",
        fontSize: 11,
        fontWeight: "600",
        fill: 0xf8fafc,
      },
      resolution: 2,
    });
    this.nameText.anchor.set(0.5, 0);
    this.nameText.visible = false;
    this.container.addChild(this.nameText);

    this.condOverflowText = new Text({
      text: "",
      style: {
        fontFamily: "Inter, system-ui, sans-serif",
        fontSize: 9,
        fontWeight: "700",
        fill: 0xf8fafc,
        stroke: { color: 0x0f172a, width: 2 },
      },
      resolution: 2,
    });
    this.condOverflowText.anchor.set(0.5);
    this.condOverflowText.visible = false;
    this.container.addChild(this.condOverflowText);

    this.barLabelText = new Text({
      text: "",
      style: {
        fontFamily: "Inter, system-ui, sans-serif",
        fontSize: 9,
        fontWeight: "700",
        fill: 0xffffff,
        stroke: { color: 0x0f172a, width: 2.5 },
      },
      resolution: 2,
    });
    this.barLabelText.anchor.set(0.5, 1);
    this.barLabelText.visible = false;
    this.container.addChild(this.barLabelText);

    this.elevationText = new Text({
      text: "",
      style: {
        fontFamily: "Inter, system-ui, sans-serif",
        fontSize: 9,
        fontWeight: "700",
        fill: 0x38bdf8,
        stroke: { color: 0x0f172a, width: 2.5 },
      },
      resolution: 2,
    });
    this.elevationText.anchor.set(0, 0);
    this.elevationText.visible = false;
    this.container.addChild(this.elevationText);

    this.dragDistText = new Text({
      text: "",
      style: {
        fontFamily: "JetBrains Mono, monospace",
        fontSize: 11,
        fontWeight: "700",
        fill: 0xffffff,
        stroke: { color: 0x0f172a, width: 3 },
      },
      resolution: 2,
    });
    this.dragDistText.anchor.set(0.5, 1);
    this.dragDistText.visible = false;
    this.container.addChild(this.dragDistText);

    this.syncImageTexture(opts.token.img);
    this.draw();

    this.container.on("pointerdown", this.onPointerDown);
    this.container.on("pointertap", this.onPointerTap);
    this.container.on("pointerover", this.onPointerOver);
    this.container.on("pointerout", this.onPointerOut);

    // Reactive redraw on lock, focus, selection, targets, active turn, cell size, role, or linked actor docs.
    const off = effect(() => {
      locks.value.get(this.token.id);
      myUserId.value;
      focusedTokenId.value;
      selectedTokenIds.value;
      targetsByUser.value;
      activeCombatTokenId.value;
      cellSize.value;
      currentUser.value?.role;
      effectiveIsGM.value;
      if (this.token.actorId) documents.value.get(this.token.actorId);
      this.draw();
    });
    this.disposers.push(off);

    this.container.on("destroyed", () => {
      this.runDisposers();
    });
  }

  private runDisposers(): void {
    if (this.disposers.length === 0) return;
    const toRun = this.disposers;
    this.disposers = [];
    for (const d of toRun) d();
  }

  destroy(): void {
    if (this.destroyed) return;
    this.destroyed = true;
    if (hoveredTokenId.value === this.token.id) hoveredTokenId.value = null;
    if (draggedTokenPosition.value?.tokenId === this.token.id) {
      draggedTokenPosition.value = null;
    }
    this.releaseViewportDrag();
    this.runDisposers();
    this.stopTweenLoop();
    this.container.destroy({ children: true });
  }

  /** Used by SceneRenderer to show live preview offsets for sibling tokens during a group drag. */
  setPreviewOffset(dx: number | null, dy: number | null): void {
    if (this.dragging) return;
    if (dx === null || dy === null) {
      this.syncTo(this.token.x, this.token.y);
      return;
    }
    this.syncTo(this.token.x + dx, this.token.y + dy);
  }

  private syncImageTexture(imgUrl: string | undefined): void {
    const normalized = imgUrl && imgUrl.trim().length > 0 ? imgUrl.trim() : undefined;
    if (normalized === this.currentImgUrl) return;
    this.currentImgUrl = normalized;
    const seq = ++this.imgLoadSeq;

    if (!normalized) {
      this.hasLoadedTexture = false;
      this.imgSprite.visible = false;
      this.draw();
      return;
    }

    this.hasLoadedTexture = false;
    this.imgSprite.visible = false;

    void Assets.load<Texture>(normalized)
      .then((texture) => {
        if (this.destroyed || seq !== this.imgLoadSeq) return;
        this.imgSprite.texture = texture;
        this.hasLoadedTexture = true;
        this.imgSprite.visible = true;
        this.draw();
      })
      .catch(() => {
        if (this.destroyed || seq !== this.imgLoadSeq) return;
        this.hasLoadedTexture = false;
        this.imgSprite.visible = false;
        this.draw();
      });
  }

  // Snap the visual position to a value, cancelling any in-flight tween. Local drag uses this so the cursor stays 1:1.
  private syncTo(x: number, y: number): void {
    this.targetX = x;
    this.targetY = y;
    this.container.position.set(x, y);
    this.tweening = false;
    this.stopTweenLoop();
  }

  private startTweenLoop(): void {
    if (this.rafHandle !== null) return;
    const tick = () => {
      if (this.tweening && !this.dragging && !this.destroyed) {
        const elapsed = performance.now() - this.tweenStart;
        const f = Math.min(1, elapsed / TokenSprite.TWEEN_MS);
        this.container.position.x = this.tweenFromX + (this.targetX - this.tweenFromX) * f;
        this.container.position.y = this.tweenFromY + (this.targetY - this.tweenFromY) * f;
        if (f >= 1) {
          this.tweening = false;
          this.rafHandle = null;
          return;
        }
      } else {
        this.tweening = false;
        this.rafHandle = null;
        return;
      }
      this.rafHandle = requestAnimationFrame(tick);
    };
    this.rafHandle = requestAnimationFrame(tick);
  }

  private stopTweenLoop(): void {
    if (this.rafHandle !== null) {
      cancelAnimationFrame(this.rafHandle);
      this.rafHandle = null;
    }
  }

  private releaseViewportDrag(): void {
    if (!this.pausedViewportDrag) return;
    this.pausedViewportDrag = false;
    try {
      this.viewport.plugins.resume("drag");
    } catch {
      // viewport may already be destroyed
    }
  }

  /** Reconcile local optimistic state back to the authoritative server token (e.g. after intentRejected). */
  resyncFromServer(token: Token): void {
    this.token = token;
    this.syncImageTexture(token.img);
    if (!this.dragging) {
      this.syncTo(token.x, token.y);
    }
    this.draw();
  }

  getExpectedToken(): Token {
    return this.token;
  }

  nudgeTo(x: number, y: number): void {
    if (x === this.token.x && y === this.token.y) return;
    this.syncTo(x, y);
    this.sendMove(x, y);
    this.draw();
  }

  applyRemote(token: Token): void {
    if (token._rev <= this.token._rev) return;
    const moved = token.x !== this.token.x || token.y !== this.token.y;
    const seedChanged = token.actorId !== this.token.actorId;
    this.token = token;

    if (seedChanged) {
      this.identicon = identiconCells(tokenSeed(token.id, token.actorId));
    }
    this.syncImageTexture(token.img);
    this.draw();

    if (this.dragging || !moved) return;
    this.tweenFromX = this.container.position.x;
    this.tweenFromY = this.container.position.y;
    this.targetX = token.x;
    this.targetY = token.y;
    this.tweenStart = performance.now();
    this.tweening = true;
    this.startTweenLoop();
  }

  private draw(): void {
    if (this.destroyed) return;
    const lockOwner = locks.value.get(this.token.id);
    const me = myUserId.value;
    const focused = focusedTokenId.value === this.token.id;
    const selected = selectedTokenIds.value.has(this.token.id);
    const isActiveTurn = activeCombatTokenId.value === this.token.id;
    const isGM = effectiveIsGM.value;
    if (this.token.hidden && !isGM) {
      this.container.visible = false;
      return;
    }
    this.container.visible = true;
    const cell = cellSize.value;
    const w = this.token.w * cell;
    const h = this.token.h * cell;
    const radius = Math.max(4, Math.min(8, Math.min(w, h) * 0.14));
    const pad = 2;
    const gw = w - pad * 2;
    const gh = h - pad * 2;

    this.container.alpha = this.token.hidden ? 0.48 : 1;
    this.container.zIndex = this.dragging
      ? 100
      : focused || isActiveTurn
        ? 30
        : selected
          ? 20
          : this.hovered
            ? 10
            : 1;

    // 1. Background + identicon fallback
    this.bgGfx.clear();
    this.bgGfx.roundRect(-w / 2, -h / 2, w, h, radius).fill({ color: COLORS.empty });

    if (!this.hasLoadedTexture && gw > 0 && gh > 0) {
      const cw = gw / 5;
      const ch = gh / 5;
      const fill = `hsl(${this.identicon.hue} 95% 45%)`;
      for (const [cx, cy] of this.identicon.cells) {
        this.bgGfx.rect(-gw / 2 + cx * cw, -gh / 2 + cy * ch, cw, ch).fill(fill);
      }
    }

    // 2. Token image (cover fit inside rounded mask)
    this.imgMask.clear();
    if (this.hasLoadedTexture && gw > 0 && gh > 0) {
      const tex = this.imgSprite.texture;
      const texW = tex.width || 1;
      const texH = tex.height || 1;
      const scale = Math.max(gw / texW, gh / texH);
      this.imgSprite.width = texW * scale;
      this.imgSprite.height = texH * scale;
      this.imgSprite.position.set(0, 0);
      this.imgSprite.visible = true;
      this.imgMask
        .roundRect(-gw / 2, -gh / 2, gw, gh, Math.max(2, radius - 1))
        .fill({ color: 0xffffff });
    } else {
      this.imgSprite.visible = false;
    }

    // 3. Overlay: drag ghost, borders, active turn ring, hidden badge, conditions, bars
    const og = this.overlayGfx;
    og.clear();

    // Snapped destination cell preview while dragging
    if (this.dragging) {
      const snapped = snapToGrid(
        this.container.position.x,
        this.container.position.y,
        cell,
        this.token.w,
        this.token.h,
      );
      const gx = snapped.x - this.container.position.x;
      const gy = snapped.y - this.container.position.y;
      og.roundRect(gx - w / 2, gy - h / 2, w, h, radius)
        .fill({ color: COLORS.ghost, alpha: 0.14 })
        .stroke({ color: COLORS.ghost, width: 1.5, alpha: 0.85 });
    }

    const border = lockOwner
      ? lockOwner === me
        ? COLORS.own
        : COLORS.lockedOther
      : focused
        ? COLORS.focus
        : selected
          ? COLORS.selected
          : this.hovered
            ? COLORS.hover
            : this.token.disposition === "friendly"
              ? COLORS.dispositionFriendly
              : this.token.disposition === "neutral"
                ? COLORS.dispositionNeutral
                : this.token.disposition === "hostile"
                  ? COLORS.dispositionHostile
                  : this.token.disposition === "secret"
                    ? COLORS.dispositionSecret
                    : null;
    if (border !== null) {
      og.roundRect(-w / 2, -h / 2, w, h, radius).stroke({
        color: border,
        width: focused || selected || lockOwner ? 3 : 2,
      });
    }

    // Aura rendering (radius in scene units converted via cellLength)
    const ag = this.auraGfx;
    ag.clear();
    if (this.token.aura && this.token.aura.radius > 0) {
      const scene = viewedScene.value;
      const cellLen = scene?.system.cellLength ?? 5;
      const pxPerUnit = cellLen > 0 ? cell / cellLen : cell / 5;
      const auraPx = this.token.aura.radius * pxPerUnit + Math.max(w, h) / 2;
      const hexStr = this.token.aura.color.replace("#", "");
      const auraColor = Number.parseInt(hexStr, 16);
      const auraAlpha = this.token.aura.alpha ?? 0.22;
      if (Number.isFinite(auraColor)) {
        ag.circle(0, 0, auraPx)
          .fill({ color: auraColor, alpha: auraAlpha })
          .stroke({ color: auraColor, width: 2, alpha: Math.min(1, auraAlpha + 0.35) });
      }
    }

    // Rotation & horizontal flip on token artwork
    const rotRad = ((this.token.rotation ?? 0) * Math.PI) / 180;
    const flipScale = this.token.flipX ? -1 : 1;
    this.imgSprite.rotation = rotRad;
    this.imgSprite.scale.x = Math.abs(this.imgSprite.scale.x) * flipScale;

    // Elevation badge (top-left)
    const elev = this.token.elevation ?? 0;
    if (elev !== 0) {
      const units = viewedScene.value?.system.units ?? "ft";
      this.elevationText.text = `${elev > 0 ? "+" : ""}${elev}${units}`;
      this.elevationText.position.set(-w / 2 + 3, -h / 2 + 2);
      this.elevationText.visible = true;
    } else {
      this.elevationText.visible = false;
    }

    // Drag-ruler distance preview while dragging
    if (this.dragging) {
      const snapped = snapToGrid(
        this.container.position.x,
        this.container.position.y,
        cell,
        this.token.w,
        this.token.h,
      );
      const scene = viewedScene.value;
      const dist = measureGridDistance({
        x1: this.dragStartX,
        y1: this.dragStartY,
        x2: snapped.x,
        y2: snapped.y,
        cellSize: cell,
        cellLength: scene?.system.cellLength ?? 5,
        gridType: scene?.system.grid.type ?? "square",
        diagonalRule: scene?.system.diagonalRule ?? "5-5-5",
      });
      if (dist.distance > 0) {
        const units = scene?.system.units ?? "ft";
        const sx = this.dragStartX - this.container.position.x;
        const sy = this.dragStartY - this.container.position.y;
        const ex = snapped.x - this.container.position.x;
        const ey = snapped.y - this.container.position.y;
        og.moveTo(sx, sy).lineTo(ex, ey).stroke({ color: 0xfef08a, width: 2, alpha: 0.9 });
        this.dragDistText.text = `${dist.distance} ${units}`;
        this.dragDistText.position.set((sx + ex) / 2, (sy + ey) / 2 - 4);
        this.dragDistText.visible = true;
      } else {
        this.dragDistText.visible = false;
      }
    } else {
      this.dragDistText.visible = false;
    }

    if (isActiveTurn) {
      og.roundRect(-w / 2 - 4, -h / 2 - 4, w + 8, h + 8, radius + 3).stroke({
        color: COLORS.activeTurn,
        width: 3,
      });
    }

    // Target reticle (corner brackets + midpoint ticks for my target) and player pips
    const targetingUsers = usersTargetingToken(this.token.id);
    if (targetingUsers.length > 0) {
      const targetedByMe = me.length > 0 && targetingUsers.includes(me);
      const reticleColor = targetedByMe
        ? COLORS.targetSelf
        : targetUserColor(targetingUsers[0]!);
      const margin = isActiveTurn ? 7 : 3;
      const rx = w / 2 + margin;
      const ry = h / 2 + margin;
      const arm = Math.max(7, Math.min(12, Math.min(w, h) * 0.24));
      const strokeW = targetedByMe ? 2.5 : 2;
      // Top-left, top-right, bottom-left, bottom-right brackets
      og.moveTo(-rx, -ry + arm).lineTo(-rx, -ry).lineTo(-rx + arm, -ry);
      og.moveTo(rx - arm, -ry).lineTo(rx, -ry).lineTo(rx, -ry + arm);
      og.moveTo(-rx, ry - arm).lineTo(-rx, ry).lineTo(-rx + arm, ry);
      og.moveTo(rx - arm, ry).lineTo(rx, ry).lineTo(rx, ry - arm);
      if (targetedByMe) {
        const tick = 4;
        og.moveTo(0, -ry - tick).lineTo(0, -ry + 2);
        og.moveTo(0, ry - 2).lineTo(0, ry + tick);
        og.moveTo(-rx - tick, 0).lineTo(-rx + 2, 0);
        og.moveTo(rx - 2, 0).lineTo(rx + tick, 0);
      }
      og.stroke({ color: reticleColor, width: strokeW });

      // Small colored pips (top-left corner) showing who is targeting this token
      const pipR = Math.max(3, Math.min(4.5, cell * 0.08));
      const pipStep = pipR * 2 + 2;
      const maxPips = Math.min(targetingUsers.length, 4);
      for (let i = 0; i < maxPips; i++) {
        const uid = targetingUsers[i]!;
        const px = -w / 2 + pipR + 3 + i * pipStep;
        const py = -h / 2 + pipR + 3;
        og.circle(px, py, pipR)
          .fill({ color: uid === me ? COLORS.targetSelf : targetUserColor(uid) })
          .stroke({ color: 0x0f172a, width: 1.2 });
      }
    }

    // Hidden indicator (top-right corner) for GM
    if (this.token.hidden && isGM) {
      const hx = w / 2 - 7;
      const hy = -h / 2 + 7;
      og.circle(hx, hy, 5.5)
        .fill({ color: COLORS.hiddenBadge, alpha: 0.95 })
        .stroke({ color: 0x0f172a, width: 1.5 });
      og.moveTo(hx - 2.5, hy + 2.5).lineTo(hx + 2.5, hy - 2.5).stroke({ color: 0xffffff, width: 1.2 });
    }

    // Resource / HP bars along the top edge (above the frame)
    const actorDoc = this.token.actorId ? documents.value.get(this.token.actorId) ?? null : null;
    const resolvedBars = resolveTokenBars(this.token.bars, actorDoc);
    if (resolvedBars.length > 0) {
      const barH = Math.max(4, Math.min(6, cell * 0.1));
      const barGap = 2;
      const barW = Math.max(24, w - 4);
      const startY = -h / 2 - 4 - resolvedBars.length * barH - (resolvedBars.length - 1) * barGap;
      for (let i = 0; i < resolvedBars.length; i++) {
        const b = resolvedBars[i]!;
        const by = startY + i * (barH + barGap);
        og.roundRect(-barW / 2 - 1, by - 1, barW + 2, barH + 2, 2).fill({
          color: COLORS.barTrack,
          alpha: 0.85,
        });
        if (b.ratio > 0) {
          og.roundRect(-barW / 2, by, Math.max(2, barW * b.ratio), barH, 1.5).fill({
            color: b.color,
          });
        }
      }
      if (this.hovered || selected || focused) {
        this.barLabelText.text = resolvedBars[0]!.label;
        this.barLabelText.position.set(0, startY - 2);
        this.barLabelText.visible = true;
      } else {
        this.barLabelText.visible = false;
      }
    } else {
      this.barLabelText.visible = false;
    }

    // Condition badges along the bottom edge
    const conditions = this.token.conditions ?? [];
    if (conditions.length > 0) {
      const badgeR = Math.max(4, Math.min(7, cell * 0.13));
      const step = badgeR * 2 + 2;
      const fitCount = Math.max(1, Math.floor((w - 4) / step));
      const hasOverflow = conditions.length > fitCount;
      const visibleCount = hasOverflow ? Math.max(1, fitCount - 1) : conditions.length;
      for (let i = 0; i < visibleCount; i++) {
        const bx = -w / 2 + badgeR + 3 + i * step;
        const by = h / 2 - badgeR - 3;
        og.circle(bx, by, badgeR)
          .fill({ color: conditionColor(conditions[i]!) })
          .stroke({ color: 0x0f172a, width: 1.5 });
      }
      if (hasOverflow) {
        const bx = -w / 2 + badgeR + 3 + visibleCount * step;
        const by = h / 2 - badgeR - 3;
        og.circle(bx, by, badgeR)
          .fill({ color: 0x1e293b })
          .stroke({ color: 0x0f172a, width: 1.5 });
        this.condOverflowText.text = `+${conditions.length - visibleCount}`;
        this.condOverflowText.position.set(bx, by);
        this.condOverflowText.visible = true;
      } else {
        this.condOverflowText.visible = false;
      }
    } else {
      this.condOverflowText.visible = false;
    }

    // 4. Nameplate below token
    const rawName = this.token.name?.trim() ?? "";
    if (rawName.length > 0) {
      const displayName =
        rawName.length > NAME_MAX_CHARS ? `${rawName.slice(0, NAME_MAX_CHARS - 1)}…` : rawName;
      this.nameText.text = displayName;
      const ty = h / 2 + 5;
      this.nameText.position.set(0, ty);
      this.nameText.visible = true;
      const pillW = Math.max(24, this.nameText.width + 10);
      const pillH = this.nameText.height + 4;
      this.nameBg.clear();
      this.nameBg
        .roundRect(-pillW / 2, ty - 2, pillW, pillH, 4)
        .fill({ color: 0x0a0e16, alpha: this.hovered || selected || focused ? 0.92 : 0.72 })
        .stroke({ color: selected || focused ? COLORS.selected : 0x334155, width: 1, alpha: 0.65 });
      this.nameBg.visible = true;
    } else {
      this.nameText.visible = false;
      this.nameBg.visible = false;
    }
  }

  private onPointerOver = () => {
    hoveredTokenId.value = this.token.id;
    if (this.hovered) return;
    this.hovered = true;
    this.draw();
  };

  private onPointerOut = () => {
    if (hoveredTokenId.value === this.token.id) hoveredTokenId.value = null;
    if (!this.hovered) return;
    this.hovered = false;
    this.draw();
  };

  private onPointerTap = (e: FederatedPointerEvent) => {
    selectToken(this.token.id, e.shiftKey);
    if (e.button !== 0 || e.shiftKey) {
      this.lastTapAt = 0;
      return;
    }
    const now = performance.now();
    if (now - this.lastTapAt <= TokenSprite.DBLCLICK_MS) {
      this.lastTapAt = 0;
      void this.handleDoubleClick();
    } else {
      this.lastTapAt = now;
    }
  };

  private async handleDoubleClick(): Promise<void> {
    const res = await runClientFilter("preTokenDoubleClick", {
      tokenId: this.token.id,
      sceneId: this.token.sceneId,
      ...(this.token.actorId !== undefined ? { actorId: this.token.actorId } : {}),
    });
    if (res === null) return;
    if (res.actorId) {
      await openDocument(res.actorId, { tokenId: this.token.id, source: "token-dblclick" });
    }
  }

  private onPointerDown = (e: FederatedPointerEvent) => {
    // Only left-button starts a drag. Right/middle are reserved for viewport pan and context menu.
    if (e.button !== 0) return;
    // Let active canvas tools (ping, note, templates, drawings, fog, wall, tiles) handle clicks over tokens.
    if (activeCanvasTool.value !== "select") return;
    // Do not stopPropagation so the ruler extension listening on Viewport can measure from the token center.
    markTokenPointerDown(e);
    const isGM = currentUser.value?.role === "GM" || currentUser.value?.role === "AssistantGM";
    if (!isGM && this.token.locked) return;
    const world = this.viewport.toWorld(e.global);
    this.pendingDrag = true;
    this.groupDragActive = false;
    this.hasSentMoveInDrag = false;
    this.dragStartX = this.token.x;
    this.dragStartY = this.token.y;
    this.lastSentX = this.token.x;
    this.lastSentY = this.token.y;
    this.grabOffsetX = this.container.position.x - world.x;
    this.grabOffsetY = this.container.position.y - world.y;
    this.syncTo(this.container.position.x, this.container.position.y);
    this.sendIntent({
      type: "AcquireDragLock",
      sceneId: this.token.sceneId,
      tokenId: this.token.id,
    });
    if (!this.pausedViewportDrag) {
      this.pausedViewportDrag = true;
      this.viewport.plugins.pause("drag");
    }
    this.viewport.eventMode = "static";
    this.viewport.on("pointermove", this.onViewportMove);
    this.viewport.once("pointerup", this.endDrag);
    this.viewport.once("pointerupoutside", this.endDrag);
  };

  private endDrag = () => {
    if (!this.pendingDrag && !this.dragging) return;
    const wasDragging = this.dragging;
    const wasGroupDrag = this.groupDragActive;
    const hadSentMove = this.hasSentMoveInDrag;
    this.dragging = false;
    this.pendingDrag = false;
    this.groupDragActive = false;
    this.hasSentMoveInDrag = false;
    if (draggedTokenPosition.value?.tokenId === this.token.id) {
      draggedTokenPosition.value = null;
    }
    this.releaseViewportDrag();
    this.viewport.off("pointermove", this.onViewportMove);
    this.viewport.off("pointerup", this.endDrag);
    this.viewport.off("pointerupoutside", this.endDrag);
    if (wasGroupDrag) {
      this.onGroupDragPreview?.(this.token.id, null, null);
    }

    this.sendIntent({
      type: "ReleaseDragLock",
      sceneId: this.token.sceneId,
      tokenId: this.token.id,
    });

    if (!wasDragging) {
      this.syncTo(this.token.x, this.token.y);
      this.draw();
      return;
    }

    const cell = cellSize.value;
    const snapped = snapToGrid(
      this.container.position.x,
      this.container.position.y,
      cell,
      this.token.w,
      this.token.h,
    );
    const dx = snapped.x - this.dragStartX;
    const dy = snapped.y - this.dragStartY;
    this.syncTo(snapped.x, snapped.y);
    this.draw();

    const movedSinceLastSend = hadSentMove
      ? snapped.x !== this.lastSentX || snapped.y !== this.lastSentY
      : dx !== 0 || dy !== 0;
    if (movedSinceLastSend) {
      this.sendMove(snapped.x, snapped.y);
    }

    // Group drag: apply the same delta to other selected tokens
    const selected = selectedTokenIds.value;
    if (selected.has(this.token.id) && selected.size > 1 && (dx !== 0 || dy !== 0)) {
      for (const otherId of selected) {
        if (otherId === this.token.id) continue;
        const other = tokens.value.get(otherId);
        if (!other) continue;
        const target = snapToGrid(other.x + dx, other.y + dy, cell, other.w, other.h);
        this.sendIntent({
          type: "MoveToken",
          sceneId: other.sceneId,
          tokenId: other.id,
          x: target.x,
          y: target.y,
          _rev: other._rev,
        });
      }
    }
  };

  private sendMove(snappedX: number, snappedY: number): void {
    const rev = this.token._rev;
    // Optimistic _rev + position update — keeps drag-ruler origin and applyRemote coherent.
    this.token = { ...this.token, x: snappedX, y: snappedY, _rev: rev + 1 };
    this.lastSentX = snappedX;
    this.lastSentY = snappedY;
    this.hasSentMoveInDrag = true;
    this.sendIntent({
      type: "MoveToken",
      sceneId: this.token.sceneId,
      tokenId: this.token.id,
      x: snappedX,
      y: snappedY,
      _rev: rev,
    });
  }

  private onViewportMove = (e: FederatedPointerEvent) => {
    if (!this.pendingDrag) return;
    if (!this.dragging) {
      const owner = locks.value.get(this.token.id);
      const me = myUserId.value;
      if (owner !== me) return;
      this.dragging = true;
    }
    const local = this.viewport.toWorld(e.global);
    const nextX = local.x + this.grabOffsetX;
    const nextY = local.y + this.grabOffsetY;
    this.syncTo(nextX, nextY);
    draggedTokenPosition.value = { tokenId: this.token.id, x: nextX, y: nextY };
    this.draw();

    const selected = selectedTokenIds.value;
    if (selected.has(this.token.id) && selected.size > 1) {
      this.groupDragActive = true;
      this.onGroupDragPreview?.(this.token.id, nextX - this.dragStartX, nextY - this.dragStartY);
    }

    const now = Date.now();
    if (now - this.lastSent >= THROTTLE_MS) {
      this.lastSent = now;
      const snapped = snapToGrid(nextX, nextY, cellSize.value, this.token.w, this.token.h);
      this.sendMove(snapped.x, snapped.y);
    }
  };
}
