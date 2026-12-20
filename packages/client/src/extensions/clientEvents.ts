import type { ExtensionRealtimeEvent } from "@rollforge/protocol";

type ExtensionEventHandler = (payload: unknown) => void;

const listeners = new Map<string, Map<string, Set<ExtensionEventHandler>>>();

export function subscribeExtensionEvent<T = unknown>(
  extensionId: string,
  event: string,
  handler: (payload: T) => void,
): () => void {
  let extMap = listeners.get(extensionId);
  if (!extMap) {
    extMap = new Map();
    listeners.set(extensionId, extMap);
  }
  let set = extMap.get(event);
  if (!set) {
    set = new Set();
    extMap.set(event, set);
  }
  const wrapped = handler as ExtensionEventHandler;
  set.add(wrapped);
  return () => {
    unsubscribeExtensionEvent(extensionId, event, wrapped);
  };
}

export function unsubscribeExtensionEvent(
  extensionId: string,
  event: string,
  handler: (payload: any) => void,
): void {
  const extMap = listeners.get(extensionId);
  if (!extMap) return;
  const set = extMap.get(event);
  if (!set) return;
  set.delete(handler as ExtensionEventHandler);
  if (set.size === 0) extMap.delete(event);
  if (extMap.size === 0) listeners.delete(extensionId);
}

export function dispatchExtensionEvent(ev: ExtensionRealtimeEvent): void {
  if (!ev || typeof ev.extensionId !== "string" || typeof ev.event !== "string") return;
  const set = listeners.get(ev.extensionId)?.get(ev.event);
  if (!set || set.size === 0) return;
  for (const fn of [...set]) {
    try {
      fn(ev.payload);
    } catch (err) {
      console.warn(`[clientEvents] "${ev.extensionId}:${ev.event}" handler threw:`, err);
    }
  }
}

export function clearExtensionEvents(): void {
  listeners.clear();
}
