import { Container, Graphics, Text } from "pixi.js";
import { effect } from "@preact/signals";
import type { SceneNote } from "@rollforge/protocol";
import { isGmRole } from "@rollforge/protocol";
import { currentSceneId, viewedScene } from "../state/scene";
import { currentUser } from "../state/auth";
import { journalModal } from "../state/ui";
import { documents } from "../state/documents";
import { sendIntent } from "../net/socket";
import { addToast } from "../state/toasts";

export class NotesRenderer {
  private layer: Container;
  private dispose: () => void;

  constructor(layer: Container) {
    this.layer = layer;
    this.dispose = effect(() => {
      const scene = viewedScene.value;
      const isGM = isGmRole(currentUser.value?.role);
      const notes = scene?.system.notes ?? [];
      this.render(scene?.id ?? currentSceneId.value, notes, isGM);
    });
  }

  destroy(): void {
    this.dispose();
    for (const child of this.layer.removeChildren()) {
      child.destroy({ children: true });
    }
  }

  private render(sceneId: string, notes: SceneNote[], isGM: boolean): void {
    for (const child of this.layer.removeChildren()) {
      child.destroy({ children: true });
    }

    for (const note of notes) {
      if (note.hidden && !isGM) continue;

      const pin = new Container();
      pin.position.set(note.x, note.y);
      pin.eventMode = "static";
      pin.cursor = "pointer";
      pin.alpha = note.hidden ? 0.55 : 1;

      const colorHex = (note.color ?? "#f59e0b").replace("#", "");
      const colorNum = Number.parseInt(colorHex, 16);
      const fill = Number.isFinite(colorNum) ? colorNum : 0xf59e0b;

      const circle = new Graphics();
      circle
        .circle(0, 0, 14)
        .fill({ color: fill, alpha: 0.92 })
        .stroke({ color: 0x0f172a, width: 2.5 });
      pin.addChild(circle);

      const glyph = new Text({
        text: note.icon ?? "N",
        style: {
          fontFamily: "Inter, system-ui, sans-serif",
          fontSize: 12,
          fontWeight: "700",
          fill: 0x0f172a,
        },
        resolution: 2,
      });
      glyph.anchor.set(0.5);
      pin.addChild(glyph);

      const linkedDoc = note.journalId ? documents.value.get(note.journalId) : undefined;
      const labelStr = note.text?.trim() || linkedDoc?.name || "";
      if (labelStr) {
        const label = new Text({
          text: labelStr.length > 24 ? `${labelStr.slice(0, 23)}…` : labelStr,
          style: {
            fontFamily: "Inter, system-ui, sans-serif",
            fontSize: 10,
            fontWeight: "600",
            fill: 0xf8fafc,
            stroke: { color: 0x0f172a, width: 3 },
          },
          resolution: 2,
        });
        label.anchor.set(0.5, 0);
        label.position.set(0, 17);
        pin.addChild(label);
      }

      pin.on("pointertap", (e) => {
        e.stopPropagation();
        if (e.button === 2 && isGM) {
          sendIntent({
            type: "RemoveSceneAnnotation",
            sceneId,
            target: "notes",
            itemId: note.id,
          });
          return;
        }
        if (note.journalId && documents.value.has(note.journalId)) {
          journalModal.value = { mode: "view", journalId: note.journalId };
        } else if (note.text) {
          addToast({ text: note.text, kind: "info" });
        }
      });

      this.layer.addChild(pin);
    }
  }
}
