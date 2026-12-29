import type { ClientKeybindingRegistration } from "@rollforge/extension-api";

const bindings = new Set<ClientKeybindingRegistration>();

export function isEditableTarget(target: EventTarget | null): boolean {
  if (!(target instanceof HTMLElement)) return false;
  const tag = target.tagName;
  if (tag === "INPUT" || tag === "TEXTAREA" || tag === "SELECT") return true;
  return target.isContentEditable;
}

export function registerKeybinding(reg: ClientKeybindingRegistration): () => void {
  bindings.add(reg);
  return () => {
    bindings.delete(reg);
  };
}

export function listKeybindings(): readonly ClientKeybindingRegistration[] {
  return [...bindings];
}

export function dispatchKeybinding(e: KeyboardEvent): boolean {
  if (bindings.size === 0) return false;
  const keyLower = e.key.toLowerCase();
  let handled = false;
  for (const reg of [...bindings]) {
    if (reg.ignoreInputs !== false && isEditableTarget(e.target)) continue;
    if (reg.when && !reg.when()) continue;
    if (reg.key.toLowerCase() !== keyLower) continue;
    if (Boolean(reg.ctrl) !== e.ctrlKey) continue;
    if (Boolean(reg.shift) !== e.shiftKey) continue;
    if (Boolean(reg.alt) !== e.altKey) continue;
    if (Boolean(reg.meta) !== e.metaKey) continue;
    try {
      reg.handler(e);
      handled = true;
    } catch (err) {
      console.warn("[clientKeybindings] handler threw:", err);
    }
  }
  return handled;
}

export function clearKeybindings(): void {
  bindings.clear();
}
