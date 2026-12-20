import { Container, Graphics, FederatedPointerEvent } from "pixi.js";
import type { Viewport } from "pixi-viewport";
import { effect } from "@preact/signals";
import type { Intent } from "@rollforge/protocol";
import type { Token } from "../state/scene";
import {
  cellSize,
  focusedTokenId,
  locks,
  myUserId,
  selectedTokenIds,
  selectToken,
  tokens,
} from "../state/scene";
import { activeCombatTokenId } from "../state/combat";
import { openDocument } from "../state/ui";
import { runClientFilter } from "../extensions/clientHooks";
import { conditionColor } from "../state/conditions";
import { identiconCells, tokenSeed, type IdenticonCells } from "./identicon";

const THROTTLE_MS = 50; // ~20Hz cap; client-side throttle per plan Paso 4.

//  The identicon owns the token's interior, so lock state lives on the border —
//  before, the fill was the only lock signal and a background image would have
//  silently erased it. Unlocked + unfocused = no border at all.
const COLORS = {
  own: 0xff9f43,
  lockedOther: 0x9b59b6,
  stroke: 0xffffff,
  focus: 0xffeb3b,
  selected: 0x38bdf8,
  activeTurn: 0x00e5ff,
  empty: 0x1c212a,
};

// snap position to nearest grid cell. Offset by half-cell so a 1x1 token center sits on a cell center, not a corner.
function snapToGrid(x: number, y: number, cell: number): { x: number; y: number } {
  const half = cell / 2;
  return {
    x: Math.round((x - half) / cell) * cell + half,
    y: Math.round((y - half) / cell) * cell + half,
  };
}

export interface TokenSpriteOptions {
  viewport: Viewport;
  token: Token;
  sendIntent: (intent: Intent) => void;
}

export class TokenSprite {
  readonly container: Container;
  private gfx: Graphics;
  private token: Token;
  /** parsed once: minidenticons is a pure seed -> SVG function, so this never changes. */
  private readonly identicon: IdenticonCells;
  private dragging = false;
  private pendingDrag = false;
  private dragStartX = 0;
  private dragStartY = 0;
  private lastSent = 0;
  private readonly viewport: Viewport;
  private readonly sendIntent: (i: Intent) => void;
  private disposers: Array<() => void> = [];

  // client-side tween state. Remote updates arrive at ~20Hz (THROTTLE_MS); we interpolate to 60fps.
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
    this.targetX = opts.token.x;
    this.targetY = opts.token.y;

    this.container = new Container();
    this.container.eventMode = "static";
    this.container.cursor = "pointer";
    this.container.position.set(opts.token.x, opts.token.y);

    this.identicon = identiconCells(tokenSeed(opts.token.id));

    this.gfx = new Graphics();
    this.container.addChild(this.gfx);

    this.draw();

    this.container.on("pointerdown", this.onPointerDown);
    // pointertap fires on click without drag, so it doesn't conflict with the drag flow.
    this.container.on("pointertap", this.onPointerTap);

    // Reactive redraw on lock, focus, selection, or active combat turn change.
    const off = effect(() => {
      // touch signals so the effect tracks them
      locks.value.get(this.token.id);
      myUserId.value;
      focusedTokenId.value;
      selectedTokenIds.value;
      activeCombatTokenId.value;
      this.draw();
    });
    this.disposers.push(off);

    // Cleanup on destroy
    this.container.on("destroyed", () => {
      for (const d of this.disposers) d();
    });
  }

  destroy(): void {
    for (const d of this.disposers) d();
    this.stopTweenLoop();
    this.container.destroy({ children: true });
  }

  // snap the visual position to a value, cancelling any in-flight tween. Local drag uses this so the cursor stays 1:1.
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
      if (this.tweening && !this.dragging) {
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

  applyRemote(token: Token): void {
    if (token._rev <= this.token._rev) return;
    this.token = token;
    this.draw();
    if (this.dragging) return;
    this.tweenFromX = this.container.position.x;
    this.tweenFromY = this.container.position.y;
    this.targetX = token.x;
    this.targetY = token.y;
    this.tweenStart = performance.now();
    this.tweening = true;
    this.startTweenLoop();
  }

  private setLockedBy(ownerId: string | undefined, myId: string): void {
    // kept for symmetry; the lock effect now also redraws via the combined effect above.
    void ownerId;
    void myId;
  }

  private draw(): void {
    const lockOwner = locks.value.get(this.token.id);
    const me = myUserId.value;
    const focused = focusedTokenId.value === this.token.id;
    const selected = selectedTokenIds.value.has(this.token.id);
    this.container.alpha = this.token.hidden ? 0.45 : 1;
    //  No border unless something has to say: an unlocused, unlocked token draws
    //  nothing. The identicon is the token; a permanent ring just boxes it in.
    const border = lockOwner
      ? lockOwner === me
        ? COLORS.own
        : COLORS.lockedOther
      : focused
        ? COLORS.focus
        : selected
          ? COLORS.selected
          : null;
    const cell = cellSize.value;
    const w = this.token.w * cell;
    const h = this.token.h * cell;
    this.gfx.clear();
    this.gfx.roundRect(-w / 2, -h / 2, w, h, 6).fill({ color: COLORS.empty });
    if (border !== null) {
      this.gfx.stroke({ color: border, width: focused || selected ? 3 : 2 });
    }
    if (activeCombatTokenId.value === this.token.id) {
      this.gfx.roundRect(-w / 2 - 4, -h / 2 - 4, w + 8, h + 8, 9).stroke({
        color: COLORS.activeTurn,
        width: 3,
      });
    }

    // 5x5 identicon inset by 2px so it never sits under the border. Drawn as plain
    // rects: same sync Graphics path the roundRect already used, so a token needs no
    // texture load and there is no blank frame between "token created" and "visible".
    const pad = 2;
    const gw = w - pad * 2;
    const gh = h - pad * 2;
    if (gw <= 0 || gh <= 0) return;
    const cw = gw / 5;
    const ch = gh / 5;
    const fill = `hsl(${this.identicon.hue} 95% 45%)`;
    for (const [cx, cy] of this.identicon.cells) {
      this.gfx.rect(-gw / 2 + cx * cw, -gh / 2 + cy * ch, cw, ch).fill(fill);
    }

    // Condition badges along the bottom edge
    const conditions = this.token.conditions ?? [];
    if (conditions.length > 0) {
      const badgeR = Math.max(4, Math.min(7, cell * 0.13));
      const step = badgeR * 2 + 2;
      const maxBadges = Math.min(conditions.length, Math.max(1, Math.floor((w - 4) / step)));
      for (let i = 0; i < maxBadges; i++) {
        const bx = -w / 2 + badgeR + 3 + i * step;
        const by = h / 2 - badgeR - 3;
        this.gfx
          .circle(bx, by, badgeR)
          .fill({ color: conditionColor(conditions[i]!) })
          .stroke({ color: 0x0f172a, width: 1.5 });
      }
    }
  }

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
    //  only left-button starts a drag. Right/middle are reserved for
    // viewport pan and our context menu; without this guard, right-clicking a
    // token would silently acquire its drag lock.
    if (e.button !== 0) return;
    e.stopPropagation();
    this.pendingDrag = true;
    this.dragStartX = this.token.x;
    this.dragStartY = this.token.y;
    this.syncTo(this.container.position.x, this.container.position.y);
    this.sendIntent({
      type: "AcquireDragLock",
      sceneId: this.token.sceneId,
      tokenId: this.token.id,
    });
    this.viewport.eventMode = "static";
    this.viewport.on("pointermove", this.onViewportMove);
    this.viewport.once("pointerup", this.endDrag);
    this.viewport.once("pointerupoutside", this.endDrag);
  };

  private endDrag = () => {
    if (!this.pendingDrag && !this.dragging) return;
    this.dragging = false;
    this.pendingDrag = false;
    this.viewport.off("pointermove", this.onViewportMove);
    this.viewport.off("pointerup", this.endDrag);
    this.viewport.off("pointerupoutside", this.endDrag);
    const snapped = snapToGrid(this.container.position.x, this.container.position.y, cellSize.value);
    const dx = snapped.x - this.dragStartX;
    const dy = snapped.y - this.dragStartY;
    this.syncTo(snapped.x, snapped.y);
    this.sendIntent({
      type: "ReleaseDragLock",
      sceneId: this.token.sceneId,
      tokenId: this.token.id,
    });
    this.sendMove(snapped.x, snapped.y);

    // Group drag: apply the same delta to other selected tokens
    const selected = selectedTokenIds.value;
    if (selected.has(this.token.id) && selected.size > 1 && (dx !== 0 || dy !== 0)) {
      for (const otherId of selected) {
        if (otherId === this.token.id) continue;
        const other = tokens.value.get(otherId);
        if (!other) continue;
        this.sendIntent({
          type: "MoveToken",
          sceneId: other.sceneId,
          tokenId: other.id,
          x: other.x + dx,
          y: other.y + dy,
          _rev: other._rev,
        });
      }
    }
  };

  private sendMove(snappedX: number, snappedY: number): void {
    const rev = this.token._rev;
    //  optimistic _rev bump — server's TokenPositionDiff takes a round trip
    // to come back, but we send the next throttled MoveToken 50ms later, often before
    // the diff arrives. Without this bump the next packet carries the rev we already
    // consumed and the server correctly rejects it as stale.
    this.token = { ...this.token, _rev: rev + 1 };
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
    this.syncTo(local.x, local.y);
    const now = Date.now();
    if (now - this.lastSent >= THROTTLE_MS) {
      this.lastSent = now;
      const snapped = snapToGrid(local.x, local.y, cellSize.value);
      this.sendMove(snapped.x, snapped.y);
    }
  };
}
