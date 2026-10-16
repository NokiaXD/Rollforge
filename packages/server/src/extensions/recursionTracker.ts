import { AsyncLocalStorage } from "node:async_hooks";
import type { HookRecursionTracker } from "@rollforge/extension-api";

export function createNodeRecursionTracker(): HookRecursionTracker {
  const als = new AsyncLocalStorage<{ depth: number }>();
  return {
    getDepth: () => als.getStore()?.depth ?? 0,
    runWithDepth: <R>(depth: number, fn: () => R): R => als.run({ depth }, fn),
  };
}
