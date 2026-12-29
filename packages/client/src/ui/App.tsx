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
  settingsModalOpen,
  openContextMenu,
  openOwnershipModal,
  openTokenConfigModal,
  sceneAlignmentInteractive,
  sceneAlignmentOffsetOverride,
  sceneAlignmentPreview,
  type ContextMenuItem,
} from "../state/ui";
import { LoginForm } from "./LoginForm";
import { TopBar } from "./layout/TopBar";
import { ActivityBar } from "./layout/ActivityBar";
import { Sidebar } from "./layout/Sidebar";
import { RightSidebar } from "./layout/RightSidebar";
import { StatusBar } from "./layout/StatusBar";
import { MobileShell } from "./layout/MobileShell";
import {
  gmPlayerPreview,
  localShowGrid,
  toggleGmPlayerPreview,
} from "../state/canvasToolbar";
import {
  isMobileViewport,
  toggleLeftSidebar,
  toggleRightSidebar,
} from "../state/layout";
import { readThemeCanvasColors, themeRevision } from "../extensions/clientThemes";
import { showCenterDropHint } from "../state/panelDrag";
import {
  DOCUMENT_DRAG_MIME,
  handleImageTileDrop,
  handleSceneCanvasDrop,
  hasImageFileDrag,
} from "../state/dragDrop";
import { ToastContainer } from "./ToastContainer";
import { SettingsModal } from "./SettingsModal";
import { ShownJournalModal } from "./ShownJournalModal";
import { JournalModal } from "./JournalModal";
import { JournalShareModal } from "./JournalShareModal";
import { RollTableModal } from "./RollTableModal";
import { GlobalSearchModal } from "./GlobalSearchModal";
import { MacroHotbar } from "./MacroHotbar";
import { TokenHud } from "./TokenHud";
import { TileHud } from "./TileHud";
import { dispatchKeybinding, registerKeybinding } from "../extensions/clientKeybindings";
import { runLayerSafe } from "../canvas/safeRender";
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
import { CanvasSubbar } from "./CanvasSubbar";
import { NotePopover } from "./NotePopover";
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

  // Global keyboard shortcuts (registered in clientKeybindings.ts)
  useEffect(() => {
    if (status !== "authenticated") return;
    const offSearchCtrl = registerKeybinding({
      id: "core.globalSearch",
      label: "Búsqueda global",
      category: "navigation",
      key: "k",
      ctrl: true,
      ignoreInputs: false,
      handler: (e) => {
        e.preventDefault();
        globalSearchOpen.value = !globalSearchOpen.value;
      },
    });
    const offSearchMeta = registerKeybinding({
      id: "core.globalSearch.meta",
      label: "Búsqueda global",
      category: "navigation",
      key: "k",
      meta: true,
      ignoreInputs: false,
      handler: (e) => {
        e.preventDefault();
        globalSearchOpen.value = !globalSearchOpen.value;
      },
    });
    const offLeftCtrl = registerKeybinding({
      id: "core.toggleLeftSidebar",
      label: "Alternar panel izquierdo",
      category: "navigation",
      key: "b",
      ctrl: true,
      ignoreInputs: false,
      handler: (e) => {
        e.preventDefault();
        toggleLeftSidebar();
      },
    });
    const offRightCtrlAlt = registerKeybinding({
      id: "core.toggleRightSidebar.alt",
      label: "Alternar panel derecho",
      category: "navigation",
      key: "b",
      ctrl: true,
      alt: true,
      ignoreInputs: false,
      handler: (e) => {
        e.preventDefault();
        toggleRightSidebar();
      },
    });
    const offRightCtrlShift = registerKeybinding({
      id: "core.toggleRightSidebar.shift",
      label: "Alternar panel derecho",
      category: "navigation",
      key: "b",
      ctrl: true,
      shift: true,
      ignoreInputs: false,
      handler: (e) => {
        e.preventDefault();
        toggleRightSidebar();
      },
    });
    const handleKeyDown = (e: KeyboardEvent) => {
      dispatchKeybinding(e);
    };
    window.addEventListener("keydown", handleKeyDown);
    return () => {
      offSearchCtrl();
      offSearchMeta();
      offLeftCtrl();
      offRightCtrlAlt();
      offRightCtrlShift();
      window.removeEventListener("keydown", handleKeyDown);
    };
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

      // Reactive Pixi background + default grid tint synchronized with active theme
      const offTheme = effect(() => {
        void themeRevision.value;
        const colors = readThemeCanvasColors();
        ctx.setBackground(colors.background);
      });
      disposers.push(offTheme);

      // Reactive grid + viewport size. Re-draws whenever the rendered scene's grid/world changes
      // or when the GM adjusts alignment live inside SceneFormModal.
      const offGrid = effect(() => {
        void themeRevision.value;
        const scene = viewedScene.value;
        const preview = sceneAlignmentPreview.value;
        const usePreview = Boolean(scene && preview && preview.sceneId === scene.id);
        const type = usePreview ? preview!.gridType : (scene?.system.grid.type ?? "square");
        const size = usePreview ? preview!.gridSize : (scene?.system.grid.size ?? 50);
        const width = usePreview ? preview!.width : (scene?.system.width ?? 4000);
        const height = usePreview ? preview!.height : (scene?.system.height ?? 4000);
        const themeGrid = readThemeCanvasColors().grid;
        const color = usePreview ? preview!.gridColor : (scene?.system.grid.color ?? themeGrid);
        const offsetX = usePreview ? preview!.gridOffsetX : (scene?.system.grid.offsetX ?? 0);
        const offsetY = usePreview ? preview!.gridOffsetY : (scene?.system.grid.offsetY ?? 0);
        const rawAlpha = usePreview ? preview!.gridAlpha : (scene?.system.grid.alpha ?? 0.6);
        const alpha = localShowGrid.value ? rawAlpha : 0;
        ctx.viewport.resize(ctx.viewport.screenWidth, ctx.viewport.screenHeight, width, height);
        runLayerSafe("grid", () => {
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
        runLayerSafe("background", () => {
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
      });
      disposers.push(offBg);

      runLayerSafe("tiles", () => {
        const tilesRenderer = new TilesRenderer(ctx.viewport, layers.tiles);
        disposers.push(() => tilesRenderer.destroy());
      });
      runLayerSafe("annotations", () => {
        const annotationsRenderer = new AnnotationsRenderer(layers.drawings, layers.templates);
        disposers.push(() => annotationsRenderer.destroy());
      });
      runLayerSafe("notes", () => {
        const notesRenderer = new NotesRenderer(layers.notes);
        disposers.push(() => notesRenderer.destroy());
      });
      const renderer = new SceneRenderer(ctx.viewport, layers.tokens, sendIntent, layers.templates);
      disposers.push(() => renderer.destroy());
      const fogRenderer = new FogRenderer(layers.fog);
      disposers.push(() => fogRenderer.destroy());
      runLayerSafe("pings", () => {
        const pingsRenderer = new PingsRenderer(ctx.viewport, layers.pings);
        disposers.push(() => pingsRenderer.destroy());
      });
      const toolsController = new CanvasToolsController(ctx.viewport, layers.pings);
      disposers.push(() => toolsController.destroy());

      // Interactive grid alignment click handler (active only when "Alinear en mapa" is toggled in SceneFormModal)
      const onAlignClick = (e: MouseEvent) => {
        if (e.button !== 0) return;
        if (!sceneAlignmentInteractive.value) return;
        const preview = sceneAlignmentPreview.value;
        if (!preview || !preview.gridSize) return;
        const rect = ctx.app.canvas.getBoundingClientRect();
        if (e.clientX < rect.left || e.clientX > rect.right || e.clientY < rect.top || e.clientY > rect.bottom) {
          return;
        }
        const world = ctx.viewport.toWorld({ x: e.clientX - rect.left, y: e.clientY - rect.top });
        const gs = preview.gridSize;
        const ox = Math.round(((world.x % gs) + gs) % gs);
        const oy = Math.round(((world.y % gs) + gs) % gs);
        sceneAlignmentOffsetOverride.value = { x: ox, y: oy };
      };
      ctx.app.canvas.addEventListener("mousedown", onAlignClick);
      disposers.push(() => ctx.app.canvas.removeEventListener("mousedown", onAlignClick));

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

  const isMobile = isMobileViewport.value;

  return (
    <div class="relative h-dvh w-screen overflow-hidden bg-[var(--rf-map-void)] text-[var(--rf-on-surface)] select-none">
      {/* 1. Canvas Layer (100% edge-to-edge) */}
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

      {/* 2. Floating UI Overlay Layer */}
      <div class="relative z-10 h-full w-full pointer-events-none">
        <TopBar />

        {/* HUD overlay slots */}
        <div class="pointer-events-none absolute inset-0 z-10">
          <HudOverlays slot="viewport" />
        </div>
        <div class="pointer-events-none absolute inset-0 z-20 flex items-center justify-center">
          <HudOverlays slot="center-overlay" />
        </div>
        <div class="pointer-events-none absolute left-1/2 top-[70px] -translate-x-1/2 z-20 flex flex-col items-center gap-2">
          {gmPlayerPreview.value && (
            <button
              type="button"
              onClick={toggleGmPlayerPreview}
              class="pointer-events-auto flex items-center gap-2 rounded-[var(--rf-r-pill)] bg-[var(--rf-warning)] px-3.5 py-1 text-xs font-extrabold text-black shadow-[var(--rf-elev-island)] hover:brightness-105 cursor-pointer"
            >
              <span>Vista previa como jugador activa</span>
              <span class="rounded-[var(--rf-r-pill)] bg-black/15 px-1.5 py-0.5 font-mono text-[10px]">
                Salir (Esc)
              </span>
            </button>
          )}
          <HudOverlays slot="top-center" />
        </div>

        {!isMobile ? (
          <>
            {/* Desktop floating left dock: Navigation Rail + Collapsible Drawer */}
            <div class="pointer-events-none fixed left-3.5 top-[72px] bottom-3.5 z-20 flex items-stretch gap-2.5">
              <ActivityBar />
              <Sidebar />
              <div class="pointer-events-none flex flex-col items-start justify-between gap-2 py-0.5">
                <div class="flex flex-col items-start gap-2">
                  <TileHud />
                  <HudOverlays slot="left" />
                </div>
                <div class="flex flex-col items-start gap-2">
                  <HudOverlays slot="bottom-left" />
                  <StatusBar />
                </div>
              </div>
            </div>

            {/* Desktop floating right dock: Chat / Right Sidebar (leaves room for bottom toolbar on <=1535px) */}
            <div class="pointer-events-none fixed right-3.5 top-[72px] bottom-[84px] 2xl:bottom-3.5 z-20 flex items-stretch gap-2.5">
              <div class="pointer-events-none flex flex-col items-end justify-between gap-2 py-0.5">
                <div class="flex flex-col items-end gap-2">
                  <HudOverlays slot="top-right" />
                  <HudOverlays slot="right" />
                </div>
                <HudOverlays slot="bottom-right" />
              </div>
              <RightSidebar />
            </div>

            {/* Desktop bottom unified floating island + contextual sub-bar + toggleable MacroHotbar */}
            <div class="pointer-events-none fixed bottom-3.5 left-1/2 z-30 flex -translate-x-1/2 flex-col items-center gap-1.5 rf-safe-bottom">
              <CanvasSubbar />
              <MacroHotbar />
              <CanvasToolbar />
            </div>
          </>
        ) : (
          <MobileShell />
        )}

        {showTileDropHint && (
          <div class="pointer-events-none fixed inset-4 z-40 flex items-center justify-center rounded-[var(--rf-r-xl)] border-2 border-dashed border-[var(--rf-primary)]/70 bg-[var(--rf-primary)]/10">
            <span class="rounded-[var(--rf-r-pill)] bg-[var(--rf-primary)] px-4 py-1.5 text-xs font-bold text-[var(--rf-on-primary)] shadow-lg">
              Soltar imagen como tile en el mapa
            </span>
          </div>
        )}
        {showCenterDropHint.value && (
          <div class="pointer-events-none fixed inset-4 z-40 flex items-center justify-center rounded-[var(--rf-r-xl)] border-2 border-dashed border-[var(--rf-primary)]/70 bg-[var(--rf-primary)]/10">
            <span class="rounded-[var(--rf-r-pill)] bg-[var(--rf-primary)] px-4 py-1.5 text-xs font-bold text-[var(--rf-on-primary)] shadow-lg">
              Soltar para abrir como ventana
            </span>
          </div>
        )}
        {lastError.value && (
          <div
            role="alert"
            class="pointer-events-auto fixed left-1/2 top-[68px] z-40 -translate-x-1/2 flex items-center gap-2 rounded-[var(--rf-r-pill)] bg-[var(--rf-error-container)] px-4 py-1.5 text-xs font-semibold text-[var(--rf-on-error-container)] shadow-[var(--rf-elev-island)]"
          >
            <span>{lastError.value}</span>
            <button
              type="button"
              onClick={() => (lastError.value = null)}
              class="inline-flex items-center opacity-75 hover:opacity-100 cursor-pointer"
              title="Cerrar"
            >
              <LuX className="h-3.5 w-3.5" aria-hidden="true" />
            </button>
          </div>
        )}
      </div>

      {/* Modales, diálogos y menú contextual */}
      {settingsModalOpen.value && <SettingsModal />}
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
      <NotePopover />
      <ContextMenu />
      <ExtensionModals />
      <FloatingPanels />
      <SheetModal />
      <ToastContainer />
    </div>
  );
}
