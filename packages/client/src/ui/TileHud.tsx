import { useRef, useState } from "preact/hooks";
import {
  LuArrowDown,
  LuArrowDownToLine,
  LuArrowUp,
  LuArrowUpToLine,
  LuEye,
  LuEyeOff,
  LuImagePlus,
  LuTrash2,
} from "react-icons/lu";
import {
  activeCanvasTool,
  currentSceneId,
  selectedTileId,
  viewedScene,
} from "../state/scene";
import { currentUser } from "../state/auth";
import { sendIntent } from "../net/socket";
import { getViewport } from "../canvas/currentViewport";
import { reorderTiles, replaceTile, type TileOrderAction } from "../canvas/tileMath";
import { createTileFromFile } from "../state/dragDrop";

export function TileHud() {
  const fileRef = useRef<HTMLInputElement>(null);
  const [uploading, setUploading] = useState(false);

  const isGM = currentUser.value?.role === "GM";
  if (!isGM || activeCanvasTool.value !== "tiles") return null;

  const scene = viewedScene.value;
  const tiles = scene?.system.tiles ?? [];
  const selectedId = selectedTileId.value;
  const tile = selectedId ? tiles.find((t) => t.id === selectedId) : null;

  const handleOrder = (action: TileOrderAction) => {
    if (!scene || !tile) return;
    sendIntent({
      type: "UpdateSceneLayer",
      sceneId: scene.id,
      patch: { tiles: reorderTiles(tiles, tile.id, action) },
    });
  };

  const handleToggleHidden = () => {
    if (!scene || !tile) return;
    sendIntent({
      type: "UpdateSceneLayer",
      sceneId: scene.id,
      patch: { tiles: replaceTile(tiles, { ...tile, hidden: !tile.hidden }) },
    });
  };

  const handleDelete = () => {
    if (!tile) return;
    sendIntent({
      type: "RemoveSceneAnnotation",
      sceneId: currentSceneId.value,
      target: "tiles",
      itemId: tile.id,
    });
    selectedTileId.value = null;
  };

  const handleFileChange = async (e: Event) => {
    const input = e.currentTarget as HTMLInputElement;
    const files = input.files;
    if (!files || files.length === 0) return;
    setUploading(true);
    try {
      const vp = getViewport();
      const center = vp
        ? { x: vp.center.x, y: vp.center.y }
        : {
            x: (scene?.system.width ?? 1000) / 2,
            y: (scene?.system.height ?? 1000) / 2,
          };
      for (let i = 0; i < files.length; i++) {
        await createTileFromFile(files[i]!, {
          x: center.x + i * 24,
          y: center.y + i * 24,
        });
      }
    } finally {
      input.value = "";
      setUploading(false);
    }
  };

  return (
    <div class="rf-island-strong pointer-events-auto flex items-center gap-1 rounded-[var(--rf-r-pill)] p-1.5 text-xs">
      <input
        ref={fileRef}
        type="file"
        accept="image/*"
        multiple
        class="hidden"
        onChange={(e) => void handleFileChange(e)}
      />
      <button
        type="button"
        disabled={uploading}
        onClick={() => fileRef.current?.click()}
        class="flex h-8 items-center gap-1.5 rounded-[var(--rf-r-pill)] bg-[var(--rf-primary)] px-3 text-[11px] font-bold text-[var(--rf-on-primary)] hover:brightness-105 disabled:opacity-50 cursor-pointer"
        title="Subir imagen como tile en el centro de la vista"
      >
        <LuImagePlus className="h-3.5 w-3.5" aria-hidden="true" />
        <span>{uploading ? "Subiendo…" : "Añadir tile"}</span>
      </button>

      {tile ? (
        <>
          <div class="mx-0.5 h-4 w-px bg-[var(--rf-outline-variant)]" />
          <span class="px-1.5 font-mono text-[10.5px] font-semibold text-[var(--rf-on-surface-variant)] tabular-nums">
            {Math.round(tile.w)}×{Math.round(tile.h)}
          </span>
          <div class="mx-0.5 h-4 w-px bg-[var(--rf-outline-variant)]" />
          <button
            type="button"
            onClick={() => handleOrder("front")}
            title="Traer al frente"
            class="rf-icon-btn flex h-7 w-7 items-center justify-center cursor-pointer"
          >
            <LuArrowUpToLine className="h-3.5 w-3.5" aria-hidden="true" />
          </button>
          <button
            type="button"
            onClick={() => handleOrder("forward")}
            title="Subir una capa"
            class="rf-icon-btn flex h-7 w-7 items-center justify-center cursor-pointer"
          >
            <LuArrowUp className="h-3.5 w-3.5" aria-hidden="true" />
          </button>
          <button
            type="button"
            onClick={() => handleOrder("backward")}
            title="Bajar una capa"
            class="rf-icon-btn flex h-7 w-7 items-center justify-center cursor-pointer"
          >
            <LuArrowDown className="h-3.5 w-3.5" aria-hidden="true" />
          </button>
          <button
            type="button"
            onClick={() => handleOrder("back")}
            title="Enviar al fondo"
            class="rf-icon-btn flex h-7 w-7 items-center justify-center cursor-pointer"
          >
            <LuArrowDownToLine className="h-3.5 w-3.5" aria-hidden="true" />
          </button>
          <div class="mx-0.5 h-4 w-px bg-[var(--rf-outline-variant)]" />
          <button
            type="button"
            onClick={handleToggleHidden}
            title={tile.hidden ? "Mostrar a jugadores" : "Ocultar a jugadores"}
            class={`flex h-7 w-7 items-center justify-center rounded-[var(--rf-r-pill)] transition-colors cursor-pointer ${
              tile.hidden
                ? "bg-[color-mix(in_srgb,var(--rf-warning)_22%,transparent)] text-[var(--rf-warning)]"
                : "rf-icon-btn"
            }`}
          >
            {tile.hidden ? (
              <LuEyeOff className="h-3.5 w-3.5" aria-hidden="true" />
            ) : (
              <LuEye className="h-3.5 w-3.5" aria-hidden="true" />
            )}
          </button>
          <button
            type="button"
            onClick={handleDelete}
            title="Eliminar tile (Supr)"
            class="rf-icon-btn flex h-7 w-7 items-center justify-center hover:text-[var(--rf-error)] cursor-pointer"
          >
            <LuTrash2 className="h-3.5 w-3.5" aria-hidden="true" />
          </button>
        </>
      ) : (
        <span class="px-2 text-[11px] text-[var(--rf-on-surface-variant)]">
          Arrastra imágenes o selecciona un tile
        </span>
      )}
    </div>
  );
}
