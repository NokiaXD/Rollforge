import {
  DEFAULT_WORLD_PERMISSIONS,
  roleHasPermission,
  type Document,
  type OwnershipLevel,
  type PermissionKey,
  type UserRole,
  type WorldPermissions,
} from "@rollforge/protocol";

export type ActionType =
  | "MoveToken"
  | "AcquireDragLock"
  | "ReleaseDragLock"
  | "CreateToken"
  | "ReadDocument"
  | "EditDocument";

// Actions that don't bind to a Document — chat sends, whispers, drawing, scripts, etc.
export type NonDocActionType = "SendChatMessage" | "SendWhisper" | PermissionKey;

const NON_DOC_TO_PERMISSION: Record<string, PermissionKey> = {
  SendChatMessage: "sendChat",
  SendWhisper: "sendWhisper",
};

const RANK: Record<OwnershipLevel, number> = {
  NONE: 0,
  OBSERVER: 1,
  LIMITED: 2,
  OWNER: 3,
};

const REQUIRED: Record<ActionType, OwnershipLevel> = {
  MoveToken: "LIMITED",
  AcquireDragLock: "LIMITED",
  ReleaseDragLock: "LIMITED",
  CreateToken: "LIMITED",
  ReadDocument: "LIMITED",
  EditDocument: "OWNER",
};

export function levelSatisfies(actual: OwnershipLevel, required: OwnershipLevel): boolean {
  return RANK[actual] >= RANK[required];
}

export function maxOwnershipLevel(a: OwnershipLevel, b: OwnershipLevel): OwnershipLevel {
  return RANK[a] >= RANK[b] ? a : b;
}

export function requiredLevelFor(action: ActionType): OwnershipLevel {
  return REQUIRED[action];
}

export function authorize(
  userId: string,
  action: ActionType,
  doc: Document<unknown>,
  isGM: boolean,
  getParent?: (parentId: string) => Document<unknown> | null,
): boolean {
  if (isGM) return true;
  const level = effectiveOwnershipLevel(userId, doc, false, getParent);
  return levelSatisfies(level, requiredLevelFor(action));
}

export function authorizeAction(
  _userId: string,
  action: NonDocActionType,
  roleOrIsGM: boolean | UserRole | null,
  worldPermissions: WorldPermissions = DEFAULT_WORLD_PERMISSIONS,
): boolean {
  const role: UserRole | null =
    typeof roleOrIsGM === "boolean"
      ? roleOrIsGM
        ? "GM"
        : "Player"
      : roleOrIsGM;
  if (role === "GM") return true;
  const key = NON_DOC_TO_PERMISSION[action] ?? (action as PermissionKey);
  return roleHasPermission(role, key, worldPermissions);
}

export function canEditOwnership(isGM: boolean): boolean {
  return isGM;
}

// Returns true when `userId` is allowed to roll on behalf of the given character.
// Today: GM always yes; otherwise the user must hold OWNER (or default=OWNER) on the doc.
// Tighten in a later Paso once per-system ownership rules exist.
export function effectiveOwnershipLevel(
  userId: string,
  doc: Document<unknown>,
  isGM: boolean,
  getParent?: (parentId: string) => Document<unknown> | null,
  visited = new Set<string>(),
): OwnershipLevel {
  if (isGM) return "OWNER";
  const direct = doc.ownership?.[userId];
  if (direct !== undefined) return direct;
  if (doc.ownership?.default !== undefined) return doc.ownership.default;
  if (doc.parentId && getParent && !visited.has(doc.id)) {
    visited.add(doc.id);
    const parent = getParent(doc.parentId);
    if (parent) {
      return effectiveOwnershipLevel(userId, parent, false, getParent, visited);
    }
  }
  return "NONE";
}

export function redactDocumentForLevel<T>(
  doc: Document<T>,
  level: OwnershipLevel,
): Document<T> | null {
  if (level === "NONE") return null;
  if (level === "LIMITED") {
    return {
      ...doc,
      system: {} as T,
    };
  }
  return doc;
}

export function canRollAsCharacter(
  userId: string,
  characterDoc: Document<unknown> | null,
  isGM: boolean,
  getParent?: (parentId: string) => Document<unknown> | null,
): boolean {
  if (isGM) return true;
  if (!characterDoc) return false;
  const level = effectiveOwnershipLevel(userId, characterDoc, false, getParent);
  return levelSatisfies(level, "OWNER");
}
