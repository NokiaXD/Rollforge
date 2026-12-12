import type { DiceResult, RollActorRef } from "./dice";
import type { Combatant, CombatDoc, Document } from "./documents";

export type CoreHookName =
  | "ready"
  | "preChatMessage"
  | "chatMessage"
  | "preDiceRoll"
  | "postDiceRoll"
  | "preInitiativeRoll"
  | "postInitiativeRoll"
  | "onTurnStart"
  | "onRoundEnd"
  | "onCombatEnd"
  | "sceneChanged"
  | "tokenMoved"
  | "documentCreated"
  | "documentUpdated"
  | "documentDeleted";
export type HookName = CoreHookName | (string & {});

export type ChangeOrigin =
  | { kind: "user"; userId: string }
  | { kind: "extension"; extensionId: string; userId?: string }
  | { kind: "system" };

export interface DocumentCreatedPayload<TSystem = Record<string, unknown>> {
  doc: Document<TSystem>;
  changedBy: ChangeOrigin;
}

export interface DocumentUpdatedPayload<TSystem = Record<string, unknown>> {
  before: Document<TSystem>;
  after: Document<TSystem>;
  changedBy: ChangeOrigin;
}

export interface DocumentDeletedPayload<TSystem = Record<string, unknown>> {
  doc: Document<TSystem>;
  changedBy: ChangeOrigin;
}

export interface PreChatMessagePayload {
  text: string;
  userId: string;
  isGM: boolean;
}

export interface PreDiceRollPayload {
  notation: string;
  userId: string;
  actor?: RollActorRef;
}

export interface PostDiceRollPayload {
  notation: string;
  userId: string;
  result: DiceResult;
  actor: RollActorRef;
}

export interface PreInitiativeRollPayload {
  combat: CombatDoc;
  combatant: Combatant;
  formula: string;
  modifier: number;
  userId: string;
}

export interface PostInitiativeRollPayload {
  combat: CombatDoc;
  combatant: Combatant;
  formula: string;
  total: number;
  userId: string;
}

export interface CombatTurnPayload {
  combat: CombatDoc;
  combatant: Combatant | null;
  round: number;
  turn: number;
}

export interface SceneChangedPayload {
  sceneId: string;
}

export interface TokenMovedPayload {
  sceneId: string;
  tokenId: string;
  x: number;
  y: number;
  _rev: number;
}

export type NotifyHandler<T = unknown> = (payload: T) => void | Promise<void>;

export type FilterHandler<T = unknown> = (
  value: T,
) => T | null | Promise<T | null>;

export interface HooksAPI {
  on<T = unknown>(event: HookName, handler: NotifyHandler<T>): void;
  filter<T = unknown>(event: HookName, handler: FilterHandler<T>, opts?: { priority?: number }): void;
  off(event: HookName, handler: NotifyHandler<any> | FilterHandler<any>): void;
}