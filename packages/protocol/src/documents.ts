import type { DiceResult, DiceRoll, RollActor, RollActorRef } from "./dice";
import type { DiagonalRule, GridType } from "./gridMath";
import type { UserRole } from "./permissions";

export type RollMode = "public" | "gm" | "blind" | "self";
export type TokenDisposition = "friendly" | "neutral" | "hostile" | "secret";

export interface TokenAura {
  radius: number;
  color: string;
  alpha?: number;
}

export interface SceneNote {
  id: string;
  x: number;
  y: number;
  journalId?: string;
  text?: string;
  icon?: string;
  color?: string;
  hidden?: boolean;
}

export interface JournalPage {
  id: string;
  name: string;
  type: "text" | "image";
  content: string;
  img?: string;
  order?: number;
}

export type OwnershipLevel = "NONE" | "LIMITED" | "OBSERVER" | "OWNER";

export interface Document<TSystem = Record<string, unknown>> {
  id: string;
  type: string;
  name: string;
  img?: string;
  parentId?: string;
  system: TSystem;
  flags: Record<string, Record<string, unknown>>;
  ownership: Record<string, OwnershipLevel> & { default?: OwnershipLevel };
  schemaVersion: number;
  migrationStatus: "ok" | "blocked";
  _rev: number;
}

//  base-type shapes for *used* runtime types live next to their owner.
// ActorSystem / Item were removed — see customActorSheet for the Actor example.
// Extension authors declare their own System shape alongside their sheet code.

export interface TileRecord {
  id: string;
  x: number;
  y: number;
  w: number;
  h: number;
  img: string;
  hidden?: boolean;
  zIndex?: number;
}

export type SceneDrawing =
  | {
      id: string;
      kind: "freehand";
      points: Array<{ x: number; y: number }>;
      color: number;
      strokeWidth: number;
      hidden?: boolean;
      authorId?: string;
    }
  | {
      id: string;
      kind: "line";
      x1: number;
      y1: number;
      x2: number;
      y2: number;
      color: number;
      strokeWidth: number;
      arrow?: boolean;
      hidden?: boolean;
      authorId?: string;
    }
  | {
      id: string;
      kind: "rect";
      x: number;
      y: number;
      w: number;
      h: number;
      color: number;
      strokeWidth: number;
      fill?: boolean;
      fillAlpha?: number;
      hidden?: boolean;
      authorId?: string;
    }
  | {
      id: string;
      kind: "circle";
      x: number;
      y: number;
      radius: number;
      color: number;
      strokeWidth: number;
      fill?: boolean;
      fillAlpha?: number;
      hidden?: boolean;
      authorId?: string;
    }
  | {
      id: string;
      kind: "text";
      x: number;
      y: number;
      text: string;
      color: number;
      fontSize: number;
      hidden?: boolean;
      authorId?: string;
    };

export interface SceneTemplate {
  id: string;
  kind: "circle" | "cone" | "line" | "rect";
  x: number;
  y: number;
  angle: number;
  distance: number;
  color: number;
  width?: number;
  coneAngle?: number;
  hidden?: boolean;
  flags?: Record<string, Record<string, unknown>>;
  authorId?: string;
}

export type FogShape =
  | { id: string; kind: "rect"; mode: "reveal" | "hide"; x: number; y: number; w: number; h: number }
  | { id: string; kind: "circle"; mode: "reveal" | "hide"; x: number; y: number; radius: number }
  | { id: string; kind: "polygon"; mode: "reveal" | "hide"; points: Array<{ x: number; y: number }> };

export interface SceneFog {
  enabled: boolean;
  revealed: FogShape[];
}

export type WallDoorState = "none" | "closed" | "open" | "locked";

export interface WallSegment {
  id: string;
  x1: number;
  y1: number;
  x2: number;
  y2: number;
  blocksMovement: boolean;
  blocksSight: boolean;
  door?: WallDoorState;
}

export interface SceneLight {
  id: string;
  x: number;
  y: number;
  brightRange: number;
  dimRange?: number;
  color?: string;
}

export interface TokenVision {
  enabled: boolean;
  range: number;
  dimRange?: number;
}

export interface Combatant {
  id: string;
  tokenId?: string;
  actorId?: string;
  name: string;
  img?: string;
  initiative: number | null;
  hidden?: boolean;
  flags?: Record<string, Record<string, unknown>>;
}

export interface CombatSystem {
  sceneId: string;
  round: number;
  turn: number;
  active: boolean;
  combatants: Combatant[];
}
export type CombatDoc = Document<CombatSystem>;

export type BackgroundFit = "native" | "cover" | "contain" | "stretch";

export interface SceneSystem {
  width: number;
  height: number;
  background: string | null;
  // Optional background transform for aligning map images to the grid.
  backgroundOffsetX?: number;
  backgroundOffsetY?: number;
  backgroundScale?: number;
  backgroundFit?: BackgroundFit;
  backgroundColor?: string | null;
  folder?: string | null;
  order?: number;
  grid: {
    size: number;
    color: number;
    type: GridType;
    offsetX?: number;
    offsetY?: number;
    alpha?: number;
  };
  diagonalRule?: DiagonalRule;
  //  ruler measurement scale. Optional on purpose: `Scene` is a base type, so it
  // has no entry in the DocumentTypeRegistry, `currentSchemaVersion("Scene")` is
  // undefined and migrateIfStale() returns early — no migration chain can ever
  // apply. Readers fall back to 5 / "ft" (see the `ruler` extension).
  cellLength?: number;
  units?: "ft" | "m";
  tiles?: TileRecord[];
  drawings?: SceneDrawing[];
  templates?: SceneTemplate[];
  fog?: SceneFog;
  walls?: WallSegment[];
  lights?: SceneLight[];
  notes?: SceneNote[];
}
export type Scene = Document<SceneSystem>;

export interface FolderSystem {
  parent?: string | null;
  scope?: string;
}
export type Folder = Document<FolderSystem>;

export interface JournalSystem {
  content: string;
  img?: string;
  folder?: string | null;
  order?: number;
  pages?: JournalPage[];
}
export type Journal = Document<JournalSystem>;

export interface MacroSystem {
  command: string;
  kind?: "chat" | "script";
  icon?: string;
  slot?: number;
}
export type Macro = Document<MacroSystem>;

export interface RollTableRow {
  min: number;
  max: number;
  text: string;
  documentId?: string;
  img?: string;
}

export interface RollTableSystem {
  formula: string;
  folder?: string | null;
  rows: RollTableRow[];
}
export type RollTable = Document<RollTableSystem>;

export interface AudioTrack {
  id: string;
  name: string;
  url: string;
  loop?: boolean;
  volume?: number;
}

export interface AudioState {
  ambient: {
    url: string;
    name: string;
    playing: boolean;
    volume: number;
  } | null;
}

export interface TokenRecord {
  id: string;
  sceneId: string;
  x: number;
  y: number;
  w: number;
  h: number;
  ownership: Record<string, OwnershipLevel> & { default?: OwnershipLevel };
  _rev: number;
  ownerId?: string;
  actorId?: string;
  name?: string;
  img?: string;
  bars?: TokenBar[];
  hidden?: boolean;
  conditions?: string[];
  vision?: TokenVision;
  rotation?: number;
  elevation?: number;
  disposition?: TokenDisposition;
  aura?: TokenAura | null;
  locked?: boolean;
  flipX?: boolean;
  flags?: Record<string, Record<string, unknown>>;
}

export interface MoveTokenIntent {
  type: "MoveToken";
  sceneId: string;
  tokenId: string;
  x: number;
  y: number;
  _rev: number;
}

export interface AcquireDragLockIntent {
  type: "AcquireDragLock";
  sceneId: string;
  tokenId: string;
}

export interface ReleaseDragLockIntent {
  type: "ReleaseDragLock";
  sceneId: string;
  tokenId: string;
}

export interface DeleteTokenIntent {
  type: "DeleteToken";
  sceneId: string;
  tokenId: string;
}

export interface SetActiveSceneIntent {
  type: "SetActiveScene";
  sceneId: string;
}

export interface CreateSceneIntent {
  type: "CreateScene";
  sceneId: string;
  // human-readable label. Defaults to sceneId on the server if empty.
  name: string;
  system: SceneSystem;
  img?: string | null;
  folder?: string | null;
}

export interface UpdateSceneIntent {
  type: "UpdateScene";
  sceneId: string;
  name: string;
  system: SceneSystem;
  img?: string | null;
  folder?: string | null;
}

export interface DeleteSceneIntent {
  type: "DeleteScene";
  sceneId: string;
}

export interface MoveSceneIntent {
  type: "MoveScene";
  sceneId: string;
  folder?: string | null;
  index: number;
}

export interface CreateFolderIntent {
  type: "CreateFolder";
  folderId: string;
  name: string;
  scope?: string;
  parent?: string | null;
}

export interface UpdateFolderIntent {
  type: "UpdateFolder";
  folderId: string;
  name: string;
  scope?: string;
  parent?: string | null;
}

export interface DeleteFolderIntent {
  type: "DeleteFolder";
  folderId: string;
}

export interface ChatCardPayload {
  extensionId: string;
  kind: string;
  data: Record<string, unknown>;
}

export interface SendChatMessageIntent {
  type: "SendChatMessage";
  text: string;
  actor?: RollActorRef;
  card?: ChatCardPayload;
  rollMode?: RollMode;
}

export type TokenBar =
  | { attribute: string; maxAttribute?: string }
  | { value: number; max: number };

export interface LinkTokenIntent {
  type: "LinkToken";
  sceneId: string;
  tokenId: string;
  actorId?: string;
  attribute?: string;
  maxAttribute?: string;
}

export interface UpdateTokenIntent {
  type: "UpdateToken";
  sceneId: string;
  tokenId: string;
  patch: {
    name?: string | null;
    img?: string | null;
    w?: number;
    h?: number;
    bars?: TokenBar[] | null;
    ownership?: Record<string, OwnershipLevel> & { default?: OwnershipLevel };
    hidden?: boolean;
    conditions?: string[];
    vision?: TokenVision | null;
    rotation?: number;
    elevation?: number;
    disposition?: TokenDisposition;
    aura?: TokenAura | null;
    locked?: boolean;
    flipX?: boolean;
    flags?: Record<string, Record<string, unknown>>;
  };
}

export interface SetTargetsIntent {
  type: "SetTargets";
  sceneId: string;
  tokenIds: string[];
}

export interface PingCanvasIntent {
  type: "PingCanvas";
  sceneId: string;
  x: number;
  y: number;
  pull?: boolean;
  zoom?: number;
}

export interface LaserCanvasIntent {
  type: "LaserCanvas";
  sceneId: string;
  strokeId: string;
  points: Array<{ x: number; y: number }>;
  color: number;
  done?: boolean;
}

export type SceneAnnotationTarget =
  | "drawings"
  | "templates"
  | "tiles"
  | "fog"
  | "walls"
  | "lights"
  | "notes";

export interface AddSceneAnnotationIntent {
  type: "AddSceneAnnotation";
  sceneId: string;
  target: SceneAnnotationTarget;
  item: SceneDrawing | SceneTemplate | TileRecord | FogShape | WallSegment | SceneLight | SceneNote;
}

export interface UpdateSceneAnnotationIntent {
  type: "UpdateSceneAnnotation";
  sceneId: string;
  target: SceneAnnotationTarget;
  item: SceneDrawing | SceneTemplate | TileRecord | FogShape | WallSegment | SceneLight | SceneNote;
}

export interface RemoveSceneAnnotationIntent {
  type: "RemoveSceneAnnotation";
  sceneId: string;
  target: SceneAnnotationTarget;
  itemId: string;
}

export interface UpdateSceneLayerIntent {
  type: "UpdateSceneLayer";
  sceneId: string;
  patch: {
    tiles?: TileRecord[];
    drawings?: SceneDrawing[];
    templates?: SceneTemplate[];
    fog?: SceneFog;
    walls?: WallSegment[];
    lights?: SceneLight[];
    notes?: SceneNote[];
  };
}

export interface ToggleDoorIntent {
  type: "ToggleDoor";
  sceneId: string;
  wallId: string;
  state?: WallDoorState;
}

export interface StartCombatIntent {
  type: "StartCombat";
  sceneId: string;
  combatId?: string;
}

export interface EndCombatIntent {
  type: "EndCombat";
  combatId: string;
}

export interface AddCombatantIntent {
  type: "AddCombatant";
  combatId: string;
  tokenId?: string;
  actorId?: string;
  name: string;
  img?: string;
  initiative?: number | null;
  hidden?: boolean;
}

export interface RemoveCombatantIntent {
  type: "RemoveCombatant";
  combatId: string;
  combatantId: string;
}

export interface SetInitiativeIntent {
  type: "SetInitiative";
  combatId: string;
  combatantId: string;
  initiative: number | null;
}

export interface RollInitiativeIntent {
  type: "RollInitiative";
  combatId: string;
  combatantIds: string[];
  formula?: string;
}

export interface NextTurnIntent {
  type: "NextTurn";
  combatId: string;
}

export interface PrevTurnIntent {
  type: "PrevTurn";
  combatId: string;
}

export interface ShowJournalIntent {
  type: "ShowJournal";
  journalId: string;
  targetUserIds?: string[];
}

export interface AudioControlIntent {
  type: "AudioControl";
  action: "playAmbient" | "stopAmbient" | "playSfx";
  url?: string;
  name?: string;
  volume?: number;
}

export interface NextRoundIntent {
  type: "NextRound";
  combatId: string;
}

export type Intent =
  | MoveTokenIntent
  | AcquireDragLockIntent
  | ReleaseDragLockIntent
  | DeleteTokenIntent
  | LinkTokenIntent
  | UpdateTokenIntent
  | SetTargetsIntent
  | PingCanvasIntent
  | LaserCanvasIntent
  | AddSceneAnnotationIntent
  | UpdateSceneAnnotationIntent
  | RemoveSceneAnnotationIntent
  | UpdateSceneLayerIntent
  | ToggleDoorIntent
  | StartCombatIntent
  | EndCombatIntent
  | AddCombatantIntent
  | RemoveCombatantIntent
  | SetInitiativeIntent
  | RollInitiativeIntent
  | NextTurnIntent
  | PrevTurnIntent
  | NextRoundIntent
  | SetActiveSceneIntent
  | CreateSceneIntent
  | UpdateSceneIntent
  | DeleteSceneIntent
  | MoveSceneIntent
  | CreateFolderIntent
  | UpdateFolderIntent
  | DeleteFolderIntent
  | ShowJournalIntent
  | AudioControlIntent
  | SendChatMessageIntent;

export interface TokenPositionDiff {
  type: "TokenPositionDiff";
  sceneId: string;
  tokenId: string;
  x: number;
  y: number;
  _rev: number;
}

export interface DragLockAcquiredEvent {
  type: "DragLockAcquired";
  sceneId: string;
  tokenId: string;
  ownerId: string;
}

export interface DragLockReleasedEvent {
  type: "DragLockReleased";
  sceneId: string;
  tokenId: string;
}

export interface TokenDeletedEvent {
  type: "TokenDeleted";
  sceneId: string;
  tokenId: string;
}

export interface ActiveSceneChangedEvent {
  type: "ActiveSceneChanged";
  sceneId: string;
}

export interface SceneCreatedEvent {
  type: "SceneCreated";
  sceneId: string;
  name: string;
  system: SceneSystem;
  img?: string;
  folder?: string;
  _rev: number;
}

export interface SceneUpdatedEvent {
  type: "SceneUpdated";
  sceneId: string;
  name: string;
  system: SceneSystem;
  img?: string;
  folder?: string;
  _rev: number;
}

export interface SceneDeletedEvent {
  type: "SceneDeleted";
  sceneId: string;
}

export interface FolderCreatedEvent {
  type: "FolderCreated";
  folderId: string;
  name: string;
  scope?: string;
  parent?: string | null;
  _rev: number;
}

export interface FolderUpdatedEvent {
  type: "FolderUpdated";
  folderId: string;
  name: string;
  scope?: string;
  parent?: string | null;
  _rev: number;
}

export interface FolderDeletedEvent {
  type: "FolderDeleted";
  folderId: string;
}

export interface ChatMessageEvent {
  type: "ChatMessage";
  seq: number;
  id: string;
  userId: string;
  username: string;
  role: UserRole;
  kind: "chat" | "roll";
  text: string;
  rolls?: DiceRoll[];
  result?: DiceResult;
  actor?: RollActor;
  whisperTo?: string;
  rollMode?: RollMode;
  blinded?: boolean;
  card?: ChatCardPayload;
  flags?: Record<string, Record<string, unknown>>;
  createdAt: number;
}

export interface ChatMessageUpdatedEvent {
  type: "ChatMessageUpdated";
  message: ChatMessageEvent;
}

export interface ChatMessageDeletedEvent {
  type: "ChatMessageDeleted";
  id: string;
}

export interface ExtensionRealtimeEvent {
  extensionId: string;
  event: string;
  payload: unknown;
}

export interface ChatHistoryEvent {
  type: "ChatHistory";
  messages: ChatMessageEvent[];
}

export interface TokenUpdatedEvent {
  type: "TokenUpdated";
  sceneId: string;
  tokenId: string;
  patch: {
    actorId?: string | null;
    name?: string | null;
    img?: string | null;
    w?: number;
    h?: number;
    bars?: TokenBar[] | null;
    ownership?: Record<string, OwnershipLevel> & { default?: OwnershipLevel };
    hidden?: boolean;
    conditions?: string[];
    vision?: TokenVision | null;
    rotation?: number;
    elevation?: number;
    disposition?: TokenDisposition;
    aura?: TokenAura | null;
    locked?: boolean;
    flipX?: boolean;
    flags?: Record<string, Record<string, unknown>>;
  };
  _rev: number;
}

export interface CanvasPingEvent {
  type: "CanvasPing";
  sceneId: string;
  x: number;
  y: number;
  userId: string;
  role: UserRole | null;
  pull?: boolean;
  zoom?: number;
}

export interface CanvasLaserEvent {
  type: "CanvasLaser";
  sceneId: string;
  strokeId: string;
  userId: string;
  points: Array<{ x: number; y: number }>;
  color: number;
  done?: boolean;
}

export interface TargetsUpdatedEvent {
  type: "TargetsUpdated";
  sceneId: string;
  userId: string;
  tokenIds: string[];
}

export interface DocumentCreatedEvent {
  type: "DocumentCreated";
  document: Document;
}

export interface DocumentUpdatedEvent {
  type: "DocumentUpdated";
  document: Document;
}

export interface DocumentDeletedEvent {
  type: "DocumentDeleted";
  id: string;
}

export interface JournalShownEvent {
  type: "JournalShown";
  journalId: string;
  name: string;
  content: string;
  img?: string;
  shownBy: string;
}

export interface AudioStateEvent {
  type: "AudioState";
  state: AudioState;
}

export interface AudioSfxEvent {
  type: "AudioSfx";
  url: string;
  name: string;
  volume: number;
}

export type SceneEvent =
  | TokenPositionDiff
  | TokenDeletedEvent
  | TokenUpdatedEvent
  | DragLockAcquiredEvent
  | DragLockReleasedEvent
  | ActiveSceneChangedEvent
  | SceneCreatedEvent
  | SceneUpdatedEvent
  | SceneDeletedEvent
  | FolderCreatedEvent
  | FolderUpdatedEvent
  | FolderDeletedEvent
  | DocumentCreatedEvent
  | DocumentUpdatedEvent
  | DocumentDeletedEvent
  | JournalShownEvent
  | AudioStateEvent
  | AudioSfxEvent
  | CanvasPingEvent
  | CanvasLaserEvent
  | TargetsUpdatedEvent
  | ChatMessageEvent
  | ChatHistoryEvent;