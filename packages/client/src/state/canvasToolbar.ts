import { computed, effect, signal } from "@preact/signals";
import { isGmRole, type SceneNote } from "@rollforge/protocol";
import { getViewport } from "../canvas/currentViewport";
import { currentUser } from "./auth";
import { activeCombat } from "./combat";
import { documents } from "./documents";
import {
  activeCanvasTool,
  myUserId,
  selectedTokenIds,
  tokens,
  viewedScene,
  type Token,
} from "./scene";

export type DrawSubTool =
  | "freehand"
  | "line"
  | "arrow"
  | "rect"
  | "circle"
  | "text"
  | "laser";

export type TemplateSubKind = "circle" | "cone" | "line" | "rect";

export type WallKindOption = "wall" | "door-closed" | "door-locked" | "window";

export interface LightPreset {
  id: string;
  label: string;
  brightCells: number;
  dimCells: number;
  color: string;
}

export const DRAWING_PALETTE = [
  { label: "Ámbar", value: "#f59e0b" },
  { label: "Rojo", value: "#ef4444" },
  { label: "Naranja", value: "#f97316" },
  { label: "Verde", value: "#22c55e" },
  { label: "Cian", value: "#06b6d4" },
  { label: "Azul", value: "#3b82f6" },
  { label: "Púrpura", value: "#a855f7" },
  { label: "Blanco", value: "#f8fafc" },
] as const;

export const LIGHT_PRESETS: readonly LightPreset[] = [
  { id: "candle", label: "Vela", brightCells: 1, dimCells: 2, color: "#ff9933" },
  { id: "torch", label: "Antorcha", brightCells: 4, dimCells: 8, color: "#ffcc66" },
  { id: "lamp", label: "Lámpara", brightCells: 3, dimCells: 6, color: "#ffd27f" },
  { id: "lantern", label: "Farol", brightCells: 6, dimCells: 12, color: "#ffffee" },
  { id: "campfire", label: "Fogata", brightCells: 8, dimCells: 16, color: "#ff6633" },
];

export const NOTE_ICONS = ["N", "J", "!", "?", "★", "⚔", "⚑", "☠"] as const;

const STORAGE_GRID_KEY = "rf.toolbar.showGrid";
const STORAGE_MACROS_KEY = "rf.toolbar.macroHotbar";

function readBoolStorage(key: string): boolean | null {
  if (typeof window === "undefined") return null;
  try {
    const raw = window.localStorage.getItem(key);
    if (raw === "1" || raw === "true") return true;
    if (raw === "0" || raw === "false") return false;
  } catch {
    // ignore storage access issues
  }
  return null;
}

function writeBoolStorage(key: string, val: boolean): void {
  if (typeof window === "undefined") return;
  try {
    window.localStorage.setItem(key, val ? "1" : "0");
  } catch {
    // ignore storage access issues
  }
}

// --- Drawing sub-bar options ---
export const drawSubTool = signal<DrawSubTool>("freehand");
export const drawColor = signal<string>("#f59e0b");
export const drawStrokeWidth = signal<number>(3);
export const drawFill = signal<boolean>(false);
export const drawSnap = signal<boolean>(false);
export const drawGmOnly = signal<boolean>(false);

// --- Template (AoE) sub-bar options ---
export const templateKind = signal<TemplateSubKind>("circle");
export const templateColor = signal<string>("#f97316");
export const templateConeAngleDeg = signal<number>(53);
export const templateLineWidthUnits = signal<number>(5);
export const templateSnap = signal<boolean>(true);
export const templateShowCells = signal<boolean>(true);
export const templateGmOnly = signal<boolean>(false);

// --- Map Note options & inline popover ---
export const noteDefaultIcon = signal<string>("N");
export const noteDefaultColor = signal<string>("#f59e0b");
export const noteDefaultGmOnly = signal<boolean>(false);

export type NotePopoverState =
  | {
      mode: "create";
      worldX: number;
      worldY: number;
      screenX: number;
      screenY: number;
    }
  | {
      mode: "edit";
      note: SceneNote;
      screenX: number;
      screenY: number;
    };

export const activeNotePopover = signal<NotePopoverState | null>(null);

// Inline canvas text input while drawSubTool === "text"
export interface CanvasTextDraftState {
  worldX: number;
  worldY: number;
  screenX: number;
  screenY: number;
}
export const activeCanvasTextDraft = signal<CanvasTextDraftState | null>(null);

// --- GM Wall options ---
export const wallAction = signal<"draw" | "erase">("draw");
export const wallKind = signal<WallKindOption>("wall");
export const wallChain = signal<boolean>(true);
export const wallSnapGrid = signal<boolean>(true);
export const wallSnapVertices = signal<boolean>(true);
export const wallChainAnchor = signal<{ x: number; y: number } | null>(null);

// --- GM Light options ---
export const lightAction = signal<"place" | "select" | "erase">("place");
export const lightBrightCells = signal<number>(4);
export const lightDimCells = signal<number>(8);
export const lightColor = signal<string>("#ffcc66");
export const selectedLightId = signal<string | null>(null);

// --- GM Fog options ---
export const fogMode = signal<"reveal" | "hide">("reveal");
export const fogShape = signal<"rect" | "circle" | "polygon">("rect");
export const fogSnap = signal<boolean>(true);
export const fogPolygonPoints = signal<Array<{ x: number; y: number }>>([]);

// --- View, Camera & MacroHotbar state ---
export const localShowGrid = signal<boolean>(readBoolStorage(STORAGE_GRID_KEY) ?? true);
export const gmPlayerPreview = signal<boolean>(false);
export const spacePanHeld = signal<boolean>(false);
export const viewportZoomPercent = signal<number>(100);

/**
 * `null` = automatic (hidden when user has 0 macros, shown on desktop once >= 1 macro exists).
 * Explicit `true`/`false` is persisted in localStorage when toggled from the island or `M`.
 */
export const macroHotbarPreference = signal<boolean | null>(readBoolStorage(STORAGE_MACROS_KEY));

export function setLocalShowGrid(show: boolean): void {
  localShowGrid.value = show;
  writeBoolStorage(STORAGE_GRID_KEY, show);
}

export function toggleLocalShowGrid(): void {
  setLocalShowGrid(!localShowGrid.value);
}

export function toggleMacroHotbar(hasMacros: boolean): void {
  const current = macroHotbarPreference.value ?? hasMacros;
  const next = !current;
  macroHotbarPreference.value = next;
  writeBoolStorage(STORAGE_MACROS_KEY, next);
}

/** True when the viewer has GM privileges AND is not currently in GM Player Preview mode. */
export const effectiveIsGM = computed<boolean>(() => {
  return isGmRole(currentUser.value?.role) && !gmPlayerPreview.value;
});

export function toggleGmPlayerPreview(): void {
  if (!isGmRole(currentUser.value?.role)) return;
  const next = !gmPlayerPreview.value;
  gmPlayerPreview.value = next;
  if (next) {
    const gmTools = new Set(["tiles", "wall", "light", "fog"]);
    if (gmTools.has(activeCanvasTool.value)) {
      activeCanvasTool.value = "select";
    }
  }
}

// Clear transient in-progress states whenever the active tool changes
effect(() => {
  const tool = activeCanvasTool.value;
  if (tool !== "wall") {
    wallChainAnchor.value = null;
  }
  if (tool !== "fog") {
    fogPolygonPoints.value = [];
  }
  if (tool !== "light" && selectedLightId.value !== null) {
    selectedLightId.value = null;
  }
  if (tool !== "draw" && activeCanvasTextDraft.value !== null) {
    activeCanvasTextDraft.value = null;
  }
});

effect(() => {
  if (!isGmRole(currentUser.value?.role) && gmPlayerPreview.value) {
    gmPlayerPreview.value = false;
  }
});

// --- Viewport / Camera helpers ---

export function syncViewportZoomSignal(): void {
  const vp = getViewport();
  if (!vp) return;
  viewportZoomPercent.value = Math.round(vp.scale.x * 100);
}

export function zoomViewportBy(factor: number): void {
  const vp = getViewport();
  if (!vp) return;
  const next = Math.max(0.1, Math.min(3, vp.scale.x * factor));
  vp.setZoom(next, true);
  syncViewportZoomSignal();
}

export function resetViewportZoom(): void {
  const vp = getViewport();
  if (!vp) return;
  vp.setZoom(1, true);
  syncViewportZoomSignal();
}

export function fitSceneToViewport(): void {
  const vp = getViewport();
  if (!vp) return;
  const scene = viewedScene.value;
  const w = scene?.system.width ?? vp.worldWidth ?? 4000;
  const h = scene?.system.height ?? vp.worldHeight ?? 4000;
  const screenW = vp.screenWidth || window.innerWidth;
  const screenH = vp.screenHeight || window.innerHeight;
  const pad = 64;
  const availW = Math.max(120, screenW - pad * 2);
  const availH = Math.max(120, screenH - pad * 2);
  const scale = Math.max(0.1, Math.min(2, Math.min(availW / w, availH / h)));
  vp.setZoom(scale, true);
  vp.moveCenter(w / 2, h / 2);
  syncViewportZoomSignal();
}

function userOwnsToken(t: Token, userIds: readonly string[]): boolean {
  for (const id of userIds) {
    if (!id) continue;
    if (t.ownerId === id) return true;
    if (t.ownership?.[id] === "OWNER") return true;
  }
  if (t.ownership?.default === "OWNER") return true;
  if (t.actorId) {
    const actor = documents.value.get(t.actorId);
    if (actor) {
      for (const id of userIds) {
        if (id && actor.ownership?.[id] === "OWNER") return true;
      }
      if (actor.ownership?.default === "OWNER") return true;
    }
  }
  return false;
}

export function listMyTokens(): Token[] {
  const ids = [myUserId.value, currentUser.value?.id ?? "", currentUser.value?.username ?? ""].filter(
    Boolean,
  );
  const showHidden = effectiveIsGM.value;
  return [...tokens.value.values()].filter((t) => (showHidden || !t.hidden) && userOwnsToken(t, ids));
}

let centerCycleCursor = -1;

/**
 * Cycles camera center across:
 * 1) Currently selected tokens (if any)
 * 2) User-owned tokens (or active combatant + scene tokens for GM)
 * 3) Falls back to fitting the whole scene to screen.
 */
export function cycleCenterOnMyToken(): Token | null {
  const vp = getViewport();
  if (!vp) return null;

  const showHidden = effectiveIsGM.value;
  const selected = [...selectedTokenIds.value]
    .map((id) => tokens.value.get(id))
    .filter((t): t is Token => Boolean(t && (showHidden || !t.hidden)));

  let candidates: Token[] = selected;
  if (candidates.length === 0) {
    const mine = listMyTokens();
    if (mine.length > 0) {
      candidates = mine;
    } else if (effectiveIsGM.value) {
      const combat = activeCombat.value;
      const activeTurnTokenId = combat?.system.combatants[combat.system.turn]?.tokenId;
      const activeTok = activeTurnTokenId ? tokens.value.get(activeTurnTokenId) : undefined;
      const allVisible = [...tokens.value.values()];
      candidates = activeTok
        ? [activeTok, ...allVisible.filter((t) => t.id !== activeTok.id)]
        : allVisible;
    }
  }

  if (candidates.length === 0) {
    fitSceneToViewport();
    return null;
  }

  centerCycleCursor = (centerCycleCursor + 1) % candidates.length;
  const target = candidates[centerCycleCursor]!;
  vp.moveCenter(target.x, target.y);
  return target;
}
