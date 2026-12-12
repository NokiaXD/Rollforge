import { useEffect } from "preact/hooks";
import { effect } from "@preact/signals";
import { Graphics } from "pixi.js";
import { LuX } from "react-icons/lu";
import { authStatus, currentUser } from "../state/auth";
import { lastError, currentSceneId, cellSize, tokenAt } from "../state/scene";
import {
  activeSidebarTab,
  toggleSidebar,
  gmUsersModalOpen,
  settingsModalOpen,
  openContextMenu,
  openOwnershipModal,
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
import { DOCUMENT_DRAG_MIME, handleSceneCanvasDrop } from "../state/dragDrop";
import { ToastContainer } from "./ToastContainer";
import { GmUsersModal } from "./GmUsersModal";
import { SettingsModal } from "./SettingsModal";
import { ShownJournalModal } from "./ShownJournalModal";
import { GlobalSearchModal } from "./GlobalSearchModal";
import { MacroHotbar } from "./MacroHotbar";
import { globalSearchOpen } from "../state/campaign";
import { OwnershipModal } from "./OwnershipModal";
import { SceneFormModal } from "./SceneFormModal";
import { FolderFormModal } from "./FolderFormModal";
import { FolderDeleteModal } from "./FolderDeleteModal";
import { ExtensionModals } from "./ExtensionModal";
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
import { FogRenderer } from "../canvas/fogRenderer";
import { PingsRenderer } from "../canvas/pingsRenderer";
import { CanvasToolsController } from "../canvas/canvasTools";
import { CanvasToolbar } from "./CanvasToolbar";
import { tokenConditions } from "../state/conditions";
import { activeCombat, addTokenToCombat } from "../state/combat";
import {
  connectSocket,
  createTokenRequest,
  deleteTokenRequest,
  disconnectSocket,
  sendIntent,
} from "../net/socket";
import { viewedScene } from "../state/scenes";

export function App() {
  const status = authStatus.value;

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
      }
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

      // Reactive grid + viewport size. Re-draws whenever the rendered scene's grid/world changes.
      const offGrid = effect(() => {
        const scene = viewedScene.value;
        const size = scene?.system.grid.size ?? 50;
        const width = scene?.system.width ?? 4000;
        const height = scene?.system.height ?? 4000;
        const color = scene?.system.grid.color ?? 0x2c313a;
        ctx.viewport.resize(ctx.viewport.screenWidth, ctx.viewport.screenHeight, width, height);
        if (grid) {
          layers.background.removeChild(grid);
          grid.destroy();
        }
        grid = drawGrid(layers.background, width, height, size, color);
      });
      disposers.push(offGrid);

      // Reactive background. Token-cancellable so a slow image load can't override a newer scene.
      const offBg = effect(() => {
        const scene = viewedScene.value;
        const bg = scene?.system.background ?? null;
        const w = scene?.system.width ?? 4000;
        const h = scene?.system.height ?? 4000;
        if (background) {
          background.destroy();
          background = null;
        }
        if (!bg) return;
        const myToken = ++bgToken;
        void drawBackground(layers.background, bg, w, h).then((handle) => {
          if (myToken !== bgToken) {
            handle?.destroy();
            return;
          }
          background = handle;
        });
      });
      disposers.push(offBg);

      const tilesRenderer = new TilesRenderer(layers.tiles);
      disposers.push(() => tilesRenderer.destroy());
      const annotationsRenderer = new AnnotationsRenderer(layers.drawings, layers.templates);
      disposers.push(() => annotationsRenderer.destroy());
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

      //  native contextmenu fires after a non-drag right-click; the browser
      //  suppresses it when the user actually panned with right-mouse. Token menu
      //  when the cursor is over a token, "crear aquí" on empty canvas.
      const isGM = currentUser.value?.role === "GM";
      if (isGM) {
        const onContextMenu = (e: MouseEvent) => {
          const rect = ctx.app.canvas.getBoundingClientRect();
          if (e.clientX < rect.left || e.clientX > rect.right || e.clientY < rect.top || e.clientY > rect.bottom) return;
          const world = ctx.viewport.toWorld({ x: e.clientX - rect.left, y: e.clientY - rect.top });
          const t = tokenAt(world.x, world.y);
          const items: ContextMenuItem[] = t
            ? [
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
                ...tokenConditions.value.slice(0, 4).map((cond) => {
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
            : [
                {
                  label: "Crear token aquí",
                  hint: `${Math.round(world.x)}, ${Math.round(world.y)}`,
                  onClick: () => createTokenRequest(currentSceneId.value, world.x, world.y),
                },
              ];
          openContextMenu(e, items);
        };
        ctx.app.canvas.addEventListener("contextmenu", onContextMenu);
        disposers.push(() => ctx.app.canvas.removeEventListener("contextmenu", onContextMenu));
      }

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
          }
        }}
        onDrop={(e) => {
          void handleSceneCanvasDrop(e);
        }}
      />

      {/* 2. UI Overlay Layer (Plano superior por encima del canvas) */}
      <div class="relative z-10 flex h-full w-full flex-col pointer-events-none">
        <TopBar />

        <div class="flex flex-1 min-h-0 relative">
          <ActivityBar />
          <Sidebar />

          {/* Área central transparente passthrough para interactuar directamente con el canvas */}
          <div class="flex-1 h-full pointer-events-none relative">
            <div class="absolute left-3 top-3 z-20">
              <CanvasToolbar />
            </div>
            <div class="absolute bottom-3 left-1/2 -translate-x-1/2 z-20">
              <MacroHotbar />
            </div>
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
      <ShownJournalModal />
      <GlobalSearchModal />
      <OwnershipModal />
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
