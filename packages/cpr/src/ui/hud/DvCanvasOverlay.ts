import type { ClientExtensionAPI, ClientSceneToken } from "@rollforge/extension-api";
import { measureGridDistance } from "@rollforge/protocol";
import { lookupDv } from "../../shared/dvTables";

interface DvSourceInfo {
  tableName: string | null;
  weaponLabel: string | null;
}

function resolveTokenDvSource(api: ClientExtensionAPI, token: ClientSceneToken): DvSourceInfo {
  const cprFlags = token.flags?.["cpr"];
  const flagTable = typeof cprFlags?.["dvTable"] === "string" ? cprFlags["dvTable"].trim() : "";
  if (flagTable) {
    return { tableName: flagTable, weaponLabel: flagTable.replace(/^DV\s+/, "") };
  }

  if (token.actorId) {
    const docs = api.documents.list();
    const equippedWeapon = docs.find((d) => {
      if (d.parentId !== token.actorId || d.type !== "cpr-weapon") return false;
      const sys = d.system as Record<string, unknown>;
      return (
        sys.equipped === "equipped" &&
        sys.isRanged !== false &&
        typeof sys.dvTable === "string" &&
        sys.dvTable.trim().length > 0
      );
    });
    if (equippedWeapon) {
      const sys = equippedWeapon.system as Record<string, unknown>;
      const tableName = String(sys.dvTable).trim();
      return { tableName, weaponLabel: equippedWeapon.name };
    }
  }

  return { tableName: null, weaponLabel: null };
}

function computeDistanceMeters(
  api: ClientExtensionAPI,
  tokA: ClientSceneToken,
  tokB: ClientSceneToken,
): number {
  const scene = api.scene.viewedScene();
  const cell = api.scene.cellSize();
  const cellLength = api.scene.cellLength();
  const units = api.scene.units();
  const measured = measureGridDistance({
    x1: tokA.x,
    y1: tokA.y,
    x2: tokB.x,
    y2: tokB.y,
    cellSize: cell,
    cellLength,
    gridType: scene?.grid.type ?? "square",
    diagonalRule: scene?.diagonalRule ?? "5-5-5",
  });
  if (units === "ft") {
    return Math.round(measured.distance * 0.3048 * 10) / 10;
  }
  return Math.round(measured.distance * 10) / 10;
}

export function installDvCanvasOverlay(api: ClientExtensionAPI): void {
  let root: any = null;
  let rafId: number | null = null;
  let lastSig = "";

  const cleanup = () => {
    if (rafId !== null) {
      cancelAnimationFrame(rafId);
      rafId = null;
    }
    if (root) {
      root.parent?.removeChild(root);
      root.destroy?.({ children: true });
      root = null;
    }
    lastSig = "";
  };

  api.canvas.onReady((viewport) => {
    cleanup();
    const { Container, Graphics, Text } = api.canvas.pixi;
    const layers = (api.canvas as unknown as { layers?: { templates?: any } }).layers;
    const hostLayer = layers?.templates ?? viewport;

    root = new Container();
    root.label = "cprDvCheckOverlay";
    root.zIndex = 210;
    root.eventMode = "none";
    hostLayer.addChild(root);

    const drawPairs = () => {
      const selectedIds = api.scene.selectedTokenIds();
      const hoveredId = api.scene.hoveredTokenId();
      const targetedIds = api.scene.targetedTokenIds();

      if (selectedIds.length === 0 || (!hoveredId && targetedIds.length === 0)) {
        if (lastSig !== "") {
          lastSig = "";
          root.removeChildren().forEach((c: any) => c.destroy?.({ children: true }));
        }
        return;
      }

      const pairs: Array<{ source: ClientSceneToken; target: ClientSceneToken; isTarget: boolean }> = [];
      const targetSet = new Set(targetedIds);

      for (const sid of selectedIds) {
        const src = api.scene.tokenById(sid);
        if (!src) continue;

        for (const tid of targetedIds) {
          if (tid === sid) continue;
          const tgt = api.scene.tokenById(tid);
          if (tgt) pairs.push({ source: src, target: tgt, isTarget: true });
        }

        if (hoveredId && hoveredId !== sid && !targetSet.has(hoveredId)) {
          const hov = api.scene.tokenById(hoveredId);
          if (hov) pairs.push({ source: src, target: hov, isTarget: false });
        }
      }

      if (pairs.length === 0) {
        if (lastSig !== "") {
          lastSig = "";
          root.removeChildren().forEach((c: any) => c.destroy?.({ children: true }));
        }
        return;
      }

      const sigParts: string[] = [];
      for (const p of pairs) {
        const dvSrc = resolveTokenDvSource(api, p.source);
        sigParts.push(
          `${p.source.id}:${p.source.x},${p.source.y}->${p.target.id}:${p.target.x},${p.target.y}:${p.isTarget ? 1 : 0}:${dvSrc.tableName ?? ""}`,
        );
      }
      const nextSig = sigParts.join("|");
      if (nextSig === lastSig) return;
      lastSig = nextSig;

      root.removeChildren().forEach((c: any) => c.destroy?.({ children: true }));

      const resolution = Math.max(2, window.devicePixelRatio || 1);

      for (const p of pairs) {
        const dx = p.target.x - p.source.x;
        const dy = p.target.y - p.source.y;
        const distPx = Math.hypot(dx, dy);
        if (distPx < 8) continue;

        const distM = computeDistanceMeters(api, p.source, p.target);
        const dvSrc = resolveTokenDvSource(api, p.source);
        const lookup = dvSrc.tableName ? lookupDv(dvSrc.tableName, distM) : null;

        let labelText = `${distM} m`;
        let borderColor = p.isTarget ? 0xef4444 : 0x38bdf8;

        if (dvSrc.tableName && lookup) {
          if (lookup.dv === null) {
            labelText = `FUERA DE ALCANCE · ${distM} m (${dvSrc.weaponLabel ?? dvSrc.tableName})`;
            borderColor = 0xf97316;
          } else {
            labelText = `DV ${lookup.dv} · ${distM} m (${dvSrc.weaponLabel ?? dvSrc.tableName})`;
          }
        } else if (dvSrc.tableName) {
          labelText = `FUERA DE ALCANCE · ${distM} m (${dvSrc.weaponLabel ?? dvSrc.tableName})`;
          borderColor = 0xf97316;
        } else {
          labelText = `${distM} m · Sin tabla DV`;
        }

        // Compute angle parallel to the aiming line, keeping text upright
        let angle = Math.atan2(dy, dx);
        if (angle > Math.PI / 2 || angle < -Math.PI / 2) {
          angle += Math.PI;
        }

        // Offset perpendicular to the line so the pill sits parallel beside it
        let nx = -dy / distPx;
        let ny = dx / distPx;
        if (ny > 0) {
          nx = -nx;
          ny = -ny;
        }

        const mx = (p.source.x + p.target.x) / 2 + nx * 18;
        const my = (p.source.y + p.target.y) / 2 + ny * 18;

        const pill = new Container();
        pill.position.set(mx, my);
        pill.rotation = angle;

        const text = new Text({
          text: labelText,
          style: {
            fontFamily: "Inter, system-ui, -apple-system, sans-serif",
            fontSize: 12,
            fontWeight: "700",
            fill: 0xf8fafc,
          },
          resolution,
        });
        text.anchor.set(0.5);

        const padX = 10;
        const padY = 5;
        const bw = text.width + padX * 2;
        const bh = text.height + padY * 2;

        const bg = new Graphics();
        bg.roundRect(-bw / 2, -bh / 2, bw, bh, 6)
          .fill({ color: 0x0f172a, alpha: 0.92 })
          .stroke({ color: borderColor, width: 1.5, alpha: 0.95 });

        pill.addChild(bg);
        pill.addChild(text);
        root.addChild(pill);
      }
    };

    const loop = () => {
      if (!root) return;
      drawPairs();
      rafId = requestAnimationFrame(loop);
    };
    rafId = requestAnimationFrame(loop);
  });
}
