import type { FilterHandler, HookName, HooksAPI, NotifyHandler } from "@rollforge/protocol";

interface FilterEntry {
  handler: FilterHandler<unknown>;
  priority: number;
}

const notifyMap = new Map<HookName, Set<NotifyHandler<unknown>>>();
const filterMap = new Map<HookName, FilterEntry[]>();

export const clientHooks: HooksAPI = {
  on<T = unknown>(event: HookName, handler: NotifyHandler<T>): void {
    let set = notifyMap.get(event);
    if (!set) {
      set = new Set();
      notifyMap.set(event, set);
    }
    set.add(handler as NotifyHandler<unknown>);
  },
  filter<T = unknown>(
    event: HookName,
    handler: FilterHandler<T>,
    opts?: { priority?: number },
  ): void {
    let list = filterMap.get(event);
    if (!list) {
      list = [];
      filterMap.set(event, list);
    }
    list.push({ handler: handler as FilterHandler<unknown>, priority: opts?.priority ?? 0 });
    list.sort((a, b) => a.priority - b.priority);
  },
  off(event: HookName, handler: NotifyHandler<any> | FilterHandler<any>): void {
    notifyMap.get(event)?.delete(handler as NotifyHandler<unknown>);
    const list = filterMap.get(event);
    if (list) {
      const idx = list.findIndex((e) => e.handler === handler);
      if (idx >= 0) list.splice(idx, 1);
    }
  },
};

export async function emitClientHook<T = unknown>(event: HookName, payload: T): Promise<void> {
  const set = notifyMap.get(event);
  if (!set || set.size === 0) return;
  for (const fn of [...set]) {
    try {
      await fn(payload);
    } catch (err) {
      console.warn(`[clientHooks] "${String(event)}" handler threw:`, err);
    }
  }
}

export async function runClientFilter<T = unknown>(event: HookName, initial: T): Promise<T | null> {
  const list = filterMap.get(event);
  if (!list || list.length === 0) return initial;
  let current: T | null = initial;
  for (const entry of [...list]) {
    if (current === null) return null;
    try {
      current = (await entry.handler(current)) as T | null;
    } catch (err) {
      console.warn(`[clientHooks] "${String(event)}" filter threw:`, err);
    }
  }
  return current;
}

export function clearClientHooks(): void {
  notifyMap.clear();
  filterMap.clear();
}
