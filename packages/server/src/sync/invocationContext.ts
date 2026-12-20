import { AsyncLocalStorage } from "node:async_hooks";
import type { RollActorRef, UserRole } from "@rollforge/protocol";

export interface InvocationContext {
  userId: string;
  username: string;
  role: UserRole;
  isGM: boolean;
  actor?: RollActorRef;
}

export const invocationStorage = new AsyncLocalStorage<InvocationContext>();
