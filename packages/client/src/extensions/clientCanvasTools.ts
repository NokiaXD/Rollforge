import { effect, signal } from "@preact/signals";
import type {
  ClientCanvasToolGroup,
  ClientCanvasToolRegistration,
  ClientExtensionAPI,
} from "@rollforge/extension-api";
import { activeCanvasTool } from "../state/scene";

export interface RegisteredCanvasTool {
  extensionId: string;
  toolId: string;
  registration: ClientCanvasToolRegistration;
  api: ClientExtensionAPI;
}

export const extensionCanvasTools = signal<RegisteredCanvasTool[]>([]);

export function makeExtensionToolId(extensionId: string, id: string): `ext:${string}` {
  return `ext:${extensionId}:${id}`;
}

export function registerCanvasTool(
  extensionId: string,
  registration: ClientCanvasToolRegistration,
  api: ClientExtensionAPI,
): () => void {
  const toolId = makeExtensionToolId(extensionId, registration.id);
  const entry: RegisteredCanvasTool = {
    extensionId,
    toolId,
    registration,
    api,
  };
  extensionCanvasTools.value = [
    ...extensionCanvasTools.value.filter((t) => t.toolId !== toolId),
    entry,
  ];
  return () => {
    if (activeCanvasTool.value === toolId) {
      activeCanvasTool.value = "select";
    }
    extensionCanvasTools.value = extensionCanvasTools.value.filter((t) => t !== entry);
  };
}

export function listExtensionToolsForGroup(
  group: ClientCanvasToolGroup,
  isGM: boolean,
): RegisteredCanvasTool[] {
  return extensionCanvasTools.value
    .filter((entry) => (entry.registration.group ?? "interact") === group)
    .filter((entry) => !entry.registration.gmOnly || isGM)
    .sort((a, b) => (a.registration.order ?? 100) - (b.registration.order ?? 100));
}

export function findActiveExtensionTool(activeId: string): RegisteredCanvasTool | null {
  if (!activeId.startsWith("ext:")) return null;
  return extensionCanvasTools.value.find((entry) => entry.toolId === activeId) ?? null;
}

let prevActiveToolId: string = activeCanvasTool.value;

effect(() => {
  const currentId = activeCanvasTool.value;
  if (currentId === prevActiveToolId) return;
  const prevEntry = findActiveExtensionTool(prevActiveToolId);
  const nextEntry = findActiveExtensionTool(currentId);
  prevActiveToolId = currentId;
  try {
    prevEntry?.registration.onDeactivate?.();
  } catch (err) {
    console.warn("[clientCanvasTools] onDeactivate threw:", err);
  }
  try {
    nextEntry?.registration.onActivate?.();
  } catch (err) {
    console.warn("[clientCanvasTools] onActivate threw:", err);
  }
});

export function clearExtensionCanvasTools(): void {
  extensionCanvasTools.value = [];
}
