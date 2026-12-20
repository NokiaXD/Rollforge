import { useEffect, useState } from "preact/hooks";
import { effect } from "@preact/signals";
import { Graphics } from "pixi.js";
import { LuX } from "react-icons/lu";
import { authStatus, currentUser } from "../state/auth";
import { loadWorldPermissions } from "../state/permissions";
import { lastError, currentSceneId, cellSize, targetedTokenIds, tokenAt } from "../state/scene";
import { runClientFilter } from "../extensions/clientHooks";
import {
  activeSidebarTab,
  toggleSidebar,
  gmUsersModalOpen,
  extensionsManagerOpen,
  settingsModalOpen,
  worldsModalOpen,
  openContextMenu,
  openOwnershipModal,
  openTokenConfigModal,
  sceneAlignmentPreview,
  type ContextMenuItem,
} from "../state/ui";
import { LoginForm } from "./LoginForm";
import { TopBar } from "./layout/TopBar";
import { ActivityBar } from "./layout/ActivityBar";
import { Sidebar } from "./layout/Sidebar";
import { RightSidebar } from "./layout/RightSidebar";
import { StatusBar } from "./layout/StatusBar";
import { toggleChat } from "../state/chat";
import { toggleLeftSidebar, toggleRightSidebar } from "../state/layout";
import { showCenterDropHint } from "../state/panelDrag";
import {
  DOCUMENT_DRAG_MIME,
  handleImageTileDrop,
  handleSceneCanvasDrop,
  hasImageFileDrag,
} from "../state/dragDrop";
import { ToastContainer } from "./ToastContainer";
import { GmUsersModal } from "./GmUsersModal";
import { SettingsModal } from "./SettingsModal";
import { ExtensionsManagerModal } from "./ExtensionsManagerModal";
import { WorldsModal } from "./WorldsModal";
import { ShownJournalModal } from "./ShownJournalModal";
import { JournalModal } from "./JournalModal";
import { JournalShareModal } from "./JournalShareModal";
import { RollTableModal } from "./RollTableModal";
import { GlobalSearchModal } from "./GlobalSearchModal";
import { MacroHotbar } from "./MacroHotbar";
import { TokenHud } from "./TokenHud";
import { TileHud } from "./TileHud";
import { dispatchKeybinding } from "../extensions/clientKeybindings";
import { globalSearchOpen } from "../state/campaign";
import { OwnershipModal } from "./OwnershipModal";
import { TokenConfigModal } from "./TokenConfigModal";
import { SceneFormModal } from "./SceneFormModal";
import { FolderFormModal } from "./FolderFormModal";
import { FolderDeleteModal } from "./FolderDeleteModal";
import { ExtensionModals } from "./ExtensionModal";
import { HudOverlays } from "./HudOverlays";
import { ContextMenu } from "./ContextMenu";
import { SheetModal } from "./SheetModal";
import { FloatingPanels } from "./FloatingPanels";
import "../extensions/bootstrap";
import { createPixi } from "../canvas/pixiApp";
import { setViewport, setLayers } from "../canvas/currentViewport";
import { createCanvasLayers } from "../canvas/layers";
import { drawGrid } from "../canvas/grid";
import { drawBackground, type BackgroundHandle } from "../canvas/background";
import { SceneRenderer } from "../canvas/sceneRenderer";
import { TilesRenderer } from "../canvas/tilesRenderer";
import { AnnotationsRenderer } from "../canvas/annotationsRenderer";
import { NotesRenderer } from "../canvas/notesRenderer";
import { FogRenderer } from "../canvas/fogRenderer";
import { PingsRenderer } from "../canvas/pingsRenderer";
import { CanvasToolsController } from "../canvas/canvasTools";
import { CanvasToolbar } from "./CanvasToolbar";
import { tokenConditions } from "../state/conditions";
import { activeCombat, addTokenToCombat } from "../state/combat";
import {
  clearTargetsRequest,
  connectSocket,
  createTokenRequest,
  deleteTokenRequest,
  disconnectSocket,
  sendIntent,
  toggleTargetRequest,
} from "../net/socket";
import { viewedScene } from "../state/scenes";

export function App() {
  const status = authStatus.value;
  const [showTileDropHint, setShowTileDropHint] = useState(false);

  // Global keyboard shortcuts (e.g. Ctrl+B for primary sidebar, Ctrl+Alt+B for chat sidebar)
  useEffect(() => {
    if (status !== "authenticated") return;
    const handleKeyDown = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "k") {
        e.preventDefault();
        globalSearchOpen.value = !globalSearchOpen.value;
        return;
      }
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "b") {
        e.preventDefault();
        if (e.altKey || e.shiftKey) {
          toggleRightSidebar();
        } else {
          toggleLeftSidebar();
        }
        return;
      }
      dispatchKeybinding(e);
    };
    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [status]);

  useEffect(() => {
    if (status !== "authenticated") return;
    let isCancelled = false;
    let cleanup: (() => void) | undefined;
    void (async () => {
      const host = document.getElementById("canvas-host");
      if (!host) return;
      const ctx = await createPixi(host);
      if (isCancelled) {
        ctx.destroy();
        return;
      }
      let grid: Graphics | null = null;
      let bgToken = 0;
      let background: BackgroundHandle | null = null;
      const disposers: Array<() => void> = [];

      const layers = createCanvasLayers(ctx.viewport);
      disposers.push(() => layers.destroy());

      // Reactive grid + viewport size. Re-draws whenever the rendered scene's grid/world changes
      // or when the GM adjusts alignment live inside SceneFormModal.
      const offGrid = effect(() => {
        const scene = viewedScene.value;
        const preview = sceneAlignmentPreview.value;
        const usePreview = Boolean(scene && preview && preview.sceneId === scene.id);
        const type = usePreview ? preview!.gridType : (scene?.system.grid.type ?? "square");
        const size = usePreview ? preview!.gridSize : (scene?.system.grid.size ?? 50);
        const width = usePreview ? preview!.width : (scene?.system.width ?? 4000);
        const height = usePreview ? preview!.height : (scene?.system.height ?? 4000);
        const color = usePreview ? preview!.gridColor : (scene?.system.grid.color ?? 0x2c313a);
        const offsetX = usePreview ? preview!.gridOffsetX : (scene?.system.grid.offsetX ?? 0);
        const offsetY = usePreview ? preview!.gridOffsetY : (scene?.system.grid.offsetY ?? 0);
        const alpha = usePreview ? preview!.gridAlpha : (scene?.system.grid.alpha ?? 0.6);
        ctx.viewport.resize(ctx.viewport.screenWidth, ctx.viewport.screenHeight, width, height);
        if (grid) {
          layers.background.removeChild(grid);
          grid.destroy();
        }
        grid = drawGrid(layers.background, width, height, size, color, {
          type,
          offsetX,
          offsetY,
          alpha,
        });
      });
      disposers.push(offGrid);

      // Reactive background. Token-cancellable so a slow image load can't override a newer scene.
      const offBg = effect(() => {
        const scene = viewedScene.value;
        const preview = sceneAlignmentPreview.value;
        const usePreview = Boolean(scene && preview && preview.sceneId === scene.id);
        const bg = usePreview ? preview!.background : (scene?.system.background ?? null);
        const w = usePreview ? preview!.width : (scene?.system.width ?? 4000);
        const h = usePreview ? preview!.height : (scene?.system.height ?? 4000);
        const offsetX = usePreview ? preview!.backgroundOffsetX : (scene?.system.backgroundOffsetX ?? 0);
        const offsetY = usePreview ? preview!.backgroundOffsetY : (scene?.system.backgroundOffsetY ?? 0);
        const scale = usePreview ? preview!.backgroundScale : (scene?.system.backgroundScale ?? 1);
        const fit = usePreview ? preview!.backgroundFit : (scene?.system.backgroundFit ?? "native");
        const backgroundColor = usePreview
          ? preview!.backgroundColor
          : (scene?.system.backgroundColor ?? null);
        if (background) {
          background.destroy();
          background = null;
        }
        const myToken = ++bgToken;
        void drawBackground(layers.background, bg, w, h, {
          offsetX,
          offsetY,
          scale,
          fit,
          backgroundColor,
        }).then((handle) => {
          if (myToken !== bgToken) {
            handle?.destroy();
            return;
          }
          background = handle;
        });
      });
      disposers.push(offBg);

      const tilesRenderer = new TilesRenderer(ctx.viewport, layers.tiles);
      disposers.push(() => tilesRenderer.destroy());
      const annotationsRenderer = new AnnotationsRenderer(layers.drawings, layers.templates);
      disposers.push(() => annotationsRenderer.destroy());
      const notesRenderer = new NotesRenderer(layers.notes);
      disposers.push(() => notesRenderer.destroy());
      const renderer = new SceneRenderer(ctx.viewport, layers.tokens, sendIntent);
      disposers.push(() => renderer.destroy());
      const fogRenderer = new FogRenderer(layers.fog);
      disposers.push(() => fogRenderer.destroy());
      const pingsRenderer = new PingsRenderer(ctx.viewport, layers.pings);
      disposers.push(() => pingsRenderer.destroy());
      const toolsController = new CanvasToolsController(ctx.viewport, layers.pings);
      disposers.push(() => toolsController.destroy());

      //  Publishes the viewport & layers to the extension host (canvas/currentViewport.ts).
      //  Cleared in cleanup so extensions don't read a destroyed Pixi instance.
      setLayers(layers);
      setViewport(ctx.viewport);
      disposers.push(() => {
        setLayers(null);
        setViewport(null);
      });
      connectSocket();
      void loadWorldPermissions();

      //  native contextmenu fires after a non-drag right-click; the browser
      //  suppresses it when the user actually panned with right-mouse. Token menu
      //  when the cursor is over a token, "crear aquí" on empty canvas.
      const isGM = currentUser.value?.role === "GM";
      const onContextMenu = (e: MouseEvent) => {
        const rect = ctx.app.canvas.getBoundingClientRect();
        if (e.clientX < rect.left || e.clientX > rect.right || e.clientY < rect.top || e.clientY > rect.bottom) return;
        const world = ctx.viewport.toWorld({ x: e.clientX - rect.left, y: e.clientY - rect.top });
        const t = tokenAt(world.x, world.y);
        if (!t && !isGM) return;
        e.preventDefault();

        const targetItems: ContextMenuItem[] = t
          ? [
              {
                label: targetedTokenIds.value.has(t.id) ? "Dejar de apuntar" : "Apuntar",
                hint: "T",
                onClick: () => toggleTargetRequest(t.sceneId, t.id, false),
              },
              ...(targetedTokenIds.value.size > 0
                ? [
                    {
                      label: targetedTokenIds.value.has(t.id)
                        ? "Quitar de objetivos"
                        : "Añadir a objetivos",
                      hint: "Shift+T",
                      onClick: () => toggleTargetRequest(t.sceneId, t.id, true),
                    },
                    {
                      label: "Limpiar objetivos",
                      hint: "Alt+T",
                      onClick: () => clearTargetsRequest(t.sceneId),
                    },
                  ]
                : []),
            ]
          : [];

        const baseItems: ContextMenuItem[] = t
          ? isGM
            ? [
                ...targetItems,
                { divider: true },
                {
                  label: "Configurar token...",
                  onClick: () =>
                    openTokenConfigModal({ sceneId: t.sceneId, tokenId: t.id }),
                },
                { label: "Centrar cámara aquí", onClick: () => ctx.viewport.moveCenter(t.x, t.y) },
                {
                  label: "Copiar posición",
                  hint: `${Math.round(t.x)}, ${Math.round(t.y)}`,
                  onClick: () => void navigator.clipboard?.writeText(`${Math.round(t.x)}, ${Math.round(t.y)}`),
                },
                {
                  label: "Duplicar",
                  onClick: () => createTokenRequest(t.sceneId, t.x + cellSize.value, t.y),
                },
                {
                  label: "Permisos (Ownership)",
                  onClick: () =>
                    openOwnershipModal({ kind: "token", sceneId: t.sceneId, tokenId: t.id }),
                },
                {
                  label: t.hidden ? "Mostrar a jugadores" : "Ocultar a jugadores",
                  onClick: () =>
                    sendIntent({
                      type: "UpdateToken",
                      sceneId: t.sceneId,
                      tokenId: t.id,
                      patch: { hidden: !t.hidden },
                    }),
                },
                {
                  label: t.vision?.enabled ? "Desactivar visión" : "Activar visión (60 ft)",
                  onClick: () =>
                    sendIntent({
                      type: "UpdateToken",
                      sceneId: t.sceneId,
                      tokenId: t.id,
                      patch: {
                        vision: t.vision?.enabled ? null : { enabled: true, range: cellSize.value * 12 },
                      },
                    }),
                },
                ...(activeCombat.value
                  ? [
                      {
                        label: "Añadir al combate",
                        onClick: () => addTokenToCombat(activeCombat.value!.id, t.id),
                      },
                    ]
                  : []),
                { divider: true },
                ...tokenConditions.value.map((cond) => {
                  const has = t.conditions?.includes(cond.id) ?? false;
                  return {
                    label: `${has ? "✓ " : ""}${cond.label}`,
                    onClick: () => {
                      const prev = t.conditions ?? [];
                      const next = has ? prev.filter((c) => c !== cond.id) : [...prev, cond.id];
                      sendIntent({
                        type: "UpdateToken",
                        sceneId: t.sceneId,
                        tokenId: t.id,
                        patch: { conditions: next },
                      });
                    },
                  };
                }),
                { divider: true },
                {
                  label: "Eliminar token",
                  danger: true,
                  onClick: () => {
                    if (window.confirm(`Eliminar token ${t.id}?`)) deleteTokenRequest(t.sceneId, t.id);
                  },
                },
              ]
            : targetItems
          : [
              {
                label: "Crear token aquí",
                hint: `${Math.round(world.x)}, ${Math.round(world.y)}`,
                onClick: () => createTokenRequest(currentSceneId.value, world.x, world.y),
              },
            ];
        if (!t) {
          openContextMenu(e, baseItems);
          return;
        }
        void (async () => {
          const filtered = await runClientFilter("tokenContextMenu", {
            token: {
              id: t.id,
              sceneId: t.sceneId,
              x: t.x,
              y: t.y,
              w: t.w,
              h: t.h,
              ...(t.actorId !== undefined ? { actorId: t.actorId } : {}),
              ...(t.name !== undefined ? { name: t.name } : {}),
              ...(t.flags !== undefined ? { flags: t.flags } : {}),
            },
            world,
            items: baseItems,
          });
          if (filtered === null) return;
          openContextMenu(e, filtered.items as ContextMenuItem[]);
        })();
      };
      ctx.app.canvas.addEventListener("contextmenu", onContextMenu);
      disposers.push(() => ctx.app.canvas.removeEventListener("contextmenu", onContextMenu));

      cleanup = () => {
        for (const d of disposers) d();
        if (grid) grid.destroy();
        if (background) background.destroy();
        ctx.destroy();
        disconnectSocket();
      };
      if (isCancelled) {
        cleanup();
      }
      if (import.meta.hot) {
        import.meta.hot.dispose(() => {
          cleanup?.();
        });
      }
    })();
    return () => {
      isCancelled = true;
      cleanup?.();
    };
  }, [status === "authenticated"]);

  if (status === "loading") return null;
  if (status === "anon") return <LoginForm />;

  return (
    <div class="relative h-screen w-screen overflow-hidden bg-[#0a0c0e] text-[#e7e9ee] select-none">
      {/* 1. Canvas Layer (Plano base / fondo completo) */}
      <div
        id="canvas-host"
        class="absolute inset-0 z-0"
        onDragOver={(e) => {
          if (e.dataTransfer?.types.includes(DOCUMENT_DRAG_MIME)) {
            e.preventDefault();
            e.dataTransfer.dropEffect = "copy";
          } else if (currentUser.value?.role === "GM" && hasImageFileDrag(e)) {
            e.preventDefault();
            e.dataTransfer!.dropEffect = "copy";
            if (!showTileDropHint) setShowTileDropHint(true);
          }
        }}
        onDragLeave={(e) => {
          if (e.currentTarget === e.target && showTileDropHint) {
            setShowTileDropHint(false);
          }
        }}
        onDrop={(e) => {
          setShowTileDropHint(false);
          if (e.dataTransfer?.types.includes(DOCUMENT_DRAG_MIME)) {
            void handleSceneCanvasDrop(e);
          } else if (currentUser.value?.role === "GM" && hasImageFileDrag(e)) {
            void handleImageTileDrop(e);
          }
        }}
      />
      <TokenHud />

      {/* 2. UI Overlay Layer (Plano superior por encima del canvas) */}
      <div class="relative z-10 flex h-full w-full flex-col pointer-events-none">
        <TopBar />

        <div class="flex flex-1 min-h-0 relative">
          <ActivityBar />
          <Sidebar />

          {/* Área central transparente passthrough para interactuar directamente con el canvas */}
          <div class="flex-1 h-full pointer-events-none relative">
            <div class="pointer-events-none absolute inset-0 z-10">
              <HudOverlays slot="viewport" />
            </div>
            <div class="pointer-events-none absolute inset-0 z-20 flex items-center justify-center">
              <HudOverlays slot="center-overlay" />
            </div>
            <div class="absolute left-3 top-3 z-20 flex flex-col items-start gap-2">
              <CanvasToolbar />
              <TileHud />
              <HudOverlays slot="left" />
            </div>
            <div class="absolute left-1/2 top-3 -translate-x-1/2 z-20 flex flex-col items-center gap-2">
              <HudOverlays slot="top-center" />
            </div>
            <div class="absolute right-3 top-3 z-20 flex flex-col items-end gap-2">
              <HudOverlays slot="top-right" />
              <HudOverlays slot="right" />
            </div>
            <div class="absolute bottom-3 left-3 z-20 flex flex-col items-start gap-2">
              <HudOverlays slot="bottom-left" />
            </div>
            <div class="absolute bottom-3 right-3 z-20 flex flex-col items-end gap-2">
              <HudOverlays slot="bottom-right" />
            </div>
            <div class="absolute bottom-3 left-1/2 -translate-x-1/2 z-20">
              <MacroHotbar />
            </div>
            {showTileDropHint && (
              <div class="pointer-events-none absolute inset-3 flex items-center justify-center rounded-xl border-2 border-dashed border-sky-400/70 bg-sky-400/10">
                <span class="rounded bg-sky-500/90 px-3 py-1 text-xs font-semibold text-white shadow">
                  Soltar imagen como tile en el mapa
                </span>
              </div>
            )}
            {showCenterDropHint.value && (
              <div class="pointer-events-none absolute inset-3 flex items-center justify-center rounded-xl border-2 border-dashed border-accent/70 bg-accent/5">
                <span class="rounded bg-accent/90 px-3 py-1 text-xs font-semibold text-white">
                  Soltar para abrir como ventana
                </span>
              </div>
            )}
            {lastError.value && (
              <div
                role="alert"
                class="pointer-events-auto fixed left-1/2 top-12 z-40 -translate-x-1/2 rounded border border-red-500/40 bg-red-500/20 px-3 py-1.5 text-xs text-red-200 shadow-lg backdrop-blur-md"
              >
                {lastError.value}{" "}
                <button
                  type="button"
                  onClick={() => (lastError.value = null)}
                  class="ml-2 inline-flex items-center text-red-300/70 hover:text-white"
                  title="Cerrar"
                >
                  <LuX className="h-3 w-3" aria-hidden="true" />
                </button>
              </div>
            )}
          </div>

          <RightSidebar />
        </div>

        <StatusBar />
      </div>

      {/* Modales, diálogos y menú contextual */}
      {gmUsersModalOpen.value && <GmUsersModal />}
      {settingsModalOpen.value && <SettingsModal />}
      {extensionsManagerOpen.value && <ExtensionsManagerModal />}
      {worldsModalOpen.value && <WorldsModal />}
      <ShownJournalModal />
      <JournalModal />
      <JournalShareModal />
      <RollTableModal />
      <GlobalSearchModal />
      <OwnershipModal />
      <TokenConfigModal />
      <SceneFormModal />
      <FolderFormModal />
      <FolderDeleteModal />
      <ContextMenu />
      <ExtensionModals />
      <FloatingPanels />
      <SheetModal />
      <ToastContainer />
    </div>
  );
}
