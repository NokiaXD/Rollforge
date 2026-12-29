import { signal, computed } from "@preact/signals";
import type { BackgroundFit, GridType } from "@rollforge/protocol";
import { runClientFilter } from "../extensions/clientHooks";

//  Core tabs are a fixed union; extension panels (Paso 18's
//  api.ui.registerPanel) add their own ids at runtime, so the tab is just a
//  string. The core views are matched by their literal ids; anything else is
//  looked up in the panel registry.
export type CoreSidebarTab = "scenes" | "tokens";
export type SidebarTab = CoreSidebarTab | (string & {});

import {
  openWindowState,
  closeWindowState,
  focusWindowState,
} from "../ui/windowFrameUtils";

export const activeSidebarTab = signal<SidebarTab | null>("scenes");
export const windowFocusOrder = signal<string[]>([]);

export const openDocuments = computed<string[]>(() => {
  return windowFocusOrder.value
    .filter((k) => k.startsWith("doc:"))
    .map((k) => k.slice(4));
});

export const activeDocument = computed<string | null>(() => {
  const docs = windowFocusOrder.value.filter((k) => k.startsWith("doc:"));
  return docs.length > 0 ? docs[docs.length - 1]!.slice(4) : null;
});

export async function openDocument(
  id: string,
  opts?: { tokenId?: string; source?: "token-dblclick" | "sheet" | "api" },
): Promise<void> {
  const filtered = await runClientFilter("preOpenDocument", {
    documentId: id,
    ...(opts?.tokenId !== undefined ? { tokenId: opts.tokenId } : {}),
    ...(opts?.source !== undefined ? { source: opts.source } : {}),
  });
  if (filtered === null) return;
  windowFocusOrder.value = openWindowState(windowFocusOrder.value, `doc:${filtered.documentId}`);
}

export function closeDocument(id: string): void {
  windowFocusOrder.value = closeWindowState(windowFocusOrder.value, `doc:${id}`);
}

export function focusDocument(id: string): void {
  windowFocusOrder.value = focusWindowState(windowFocusOrder.value, `doc:${id}`);
}

export function openWindow(key: string): void {
  windowFocusOrder.value = openWindowState(windowFocusOrder.value, key);
}

export function closeWindow(key: string): void {
  windowFocusOrder.value = closeWindowState(windowFocusOrder.value, key);
}

export function focusWindow(key: string): void {
  windowFocusOrder.value = focusWindowState(windowFocusOrder.value, key);
}

export const settingsModalOpen = signal<boolean>(false);
export const activeSettingsTab = signal<string>("account");
export const settingsMobileContentOpen = signal<boolean>(false);

/**
 * Opens the full-screen Settings modal.
 * - Without `tabId`: opens on mobile sidebar menu first (`settingsMobileContentOpen = false`).
 * - With `tabId`: jumps directly to that tab (`settingsMobileContentOpen = true`).
 */
export function openSettings(tabId?: string): void {
  if (tabId !== undefined) {
    activeSettingsTab.value = tabId;
    settingsMobileContentOpen.value = true;
  } else {
    settingsMobileContentOpen.value = false;
  }
  settingsModalOpen.value = true;
}

export function closeSettings(): void {
  settingsModalOpen.value = false;
  settingsMobileContentOpen.value = false;
}

export type OwnershipModalTarget =
  | { kind: "document"; documentId: string }
  | { kind: "token"; sceneId: string; tokenId: string };

export const ownershipModalTarget = signal<OwnershipModalTarget | null>(null);

export function openOwnershipModal(target: OwnershipModalTarget): void {
  ownershipModalTarget.value = target;
}

export function closeOwnershipModal(): void {
  ownershipModalTarget.value = null;
}

export type TokenConfigModalTarget = { sceneId: string; tokenId: string };

export const tokenConfigModalTarget = signal<TokenConfigModalTarget | null>(null);

export function openTokenConfigModal(target: TokenConfigModalTarget): void {
  tokenConfigModalTarget.value = target;
}

export function closeTokenConfigModal(): void {
  tokenConfigModalTarget.value = null;
}

export type SceneFormContext =
  | { mode: "create"; folderId?: string | null }
  | { mode: "edit"; sceneId: string };

export const sceneFormModal = signal<SceneFormContext | null>(null);

export type JournalModalContext =
  | { mode: "create"; folderId?: string | null }
  | { mode: "view"; journalId: string }
  | { mode: "edit"; journalId: string };

export const journalModal = signal<JournalModalContext | null>(null);

export const journalShareModal = signal<{ journalId: string } | null>(null);

export type RollTableModalContext =
  | { mode: "create"; folderId?: string | null }
  | { mode: "edit"; tableId: string };

export const rollTableModal = signal<RollTableModalContext | null>(null);

export interface SceneAlignmentPreview {
  sceneId: string;
  width: number;
  height: number;
  background: string | null;
  backgroundOffsetX: number;
  backgroundOffsetY: number;
  backgroundScale: number;
  backgroundFit: BackgroundFit;
  backgroundColor: string | null;
  gridType: GridType;
  gridSize: number;
  gridColor: number;
  gridOffsetX: number;
  gridOffsetY: number;
  gridAlpha: number;
}

export const sceneAlignmentPreview = signal<SceneAlignmentPreview | null>(null);
export const sceneAlignmentInteractive = signal<boolean>(false);
export const sceneAlignmentOffsetOverride = signal<{ x: number; y: number } | null>(null);

export type FolderFormContext = { folderId: string };

export const folderFormModal = signal<FolderFormContext | null>(null);

export const folderDeleteConfirm = signal<string | null>(null);

export type ContextMenuItem = {
  label?: string;
  onClick?: () => void;
  hint?: string;
  danger?: boolean;
  disabled?: boolean;
  divider?: boolean;
};

export type ContextMenuState = {
  x: number;
  y: number;
  items: ContextMenuItem[];
};

export const contextMenu = signal<ContextMenuState | null>(null);

export function openContextMenu(
  e: { clientX: number; clientY: number; preventDefault?: () => void; stopPropagation?: () => void },
  items: ContextMenuItem[]
): void {
  e.preventDefault?.();
  e.stopPropagation?.();
  contextMenu.value = { x: e.clientX, y: e.clientY, items };
}

export function toggleSidebar(tab: SidebarTab) {
  if (activeSidebarTab.value === tab) {
    activeSidebarTab.value = null;
  } else {
    activeSidebarTab.value = tab;
  }
}

export function openSidebar(tab: SidebarTab) {
  activeSidebarTab.value = tab;
}

export function closeSidebar() {
  activeSidebarTab.value = null;
}
