import type {
  Document,
  HookName,
  MigrationChain,
  NotifyHandler,
  FilterHandler,
  DiceResult,
  RollActorRef,
  RollActor,
  TokenRecord,
  ChatCardPayload,
  ChatMessageEvent,
  Combatant,
  CombatDoc,
  RollMode,
  SceneTemplate,
  UserRole,
} from "@rollforge/protocol";
import { CommandRejection, errors } from "./errors";

export interface DocumentListResult<T extends Document = Document> {
  items: T[];
  total: number;
  hasMore: boolean;
}

export interface DocumentCreatorInput {
  id: string;
  type: string;
  name: string;
  img?: string;
  parentId?: string;
  ownership?: Document["ownership"];
  userId: string;
  isGM: boolean;
}

export type DocumentCreator<T extends Document = Document> = (
  input: DocumentCreatorInput,
) => Promise<T>;

export interface DocumentsAPI {
  get<T extends Document = Document>(id: string): Promise<T | null>;
  create<T extends Document>(input: Omit<T, "_rev">): Promise<T>;
  update<T extends Document>(id: string, patch: Partial<T>): Promise<T>;
  delete(id: string): Promise<void>;
  list<T extends Document = Document>(
    type: string,
    opts?: { limit?: number; offset?: number },
  ): Promise<DocumentListResult<T>>;
  listChildren<T extends Document = Document>(
    parentId: string,
    opts?: { type?: string; limit?: number; offset?: number },
  ): Promise<DocumentListResult<T>>;
  query<T extends Document = Document>(
    type: string,
    filter: (doc: T) => boolean,
    opts?: { limit?: number },
  ): Promise<DocumentListResult<T>>;
  // Paso 15 — register a chain of single-version migrations for a document
  // type this extension owns. The chain must be contiguous and end at the
  // schemaVersion declared in the manifest. Returns ok=false on validation
  // failures so the host can mark the extension Incompatible without
  // throwing out of the load loop.
  registerMigrations<TSystem = Record<string, unknown>>(
    documentType: string,
    chain: MigrationChain<TSystem>,
  ): { ok: true } | { ok: false; reason: string };
  // Optional factory invoked by POST /api/documents when a client creates a
  // document of a type owned by this extension without supplying `system`.
  registerCreator?<T extends Document = Document>(
    documentType: string,
    creator: DocumentCreator<T>,
  ): { ok: true } | { ok: false; reason: string };
}

export interface BlockedDoc {
  docId: string;
  docType: string;
  prevVersion: number;
  createdAt: number;
}

export type MigrationResult =
  | { ok: true; fromVersion: number; toVersion: number }
  | { ok: false; atFrom: number; atTo: number; error: string };

//  Narrow admin surface for the /migrations command. Lives on the
// frozen ServerExtensionAPI so the builtin can recover blocked docs
// without reaching into host internals (db, registry, lock). The host
// owns the implementation; the extension only sees an ok/result contract.
export interface MigrationsAPI {
  listBlocked(): Promise<BlockedDoc[]>;
  retry(docId: string): Promise<MigrationResult>;
  // GM recovery path: substitute the result of a broken step. The chain
  // continues from there; skipSteps names the `from` versions that should
  // be skipped (their `up` result is replaced by `systemOverride`).
  review(
    docId: string,
    patch: { skipSteps: number[]; systemOverride?: unknown },
  ): Promise<MigrationResult>;
}

export interface ChatSendOptions {
  to?: string;
  kind?: "chat" | "whisper" | "system" | "roll";
  rolls?: any[];
  result?: any;
  actor?: RollActor;
  card?: ChatCardPayload;
  /** Merged under flags[extensionId] on the persisted chat message. */
  flags?: Record<string, unknown>;
  rollMode?: RollMode;
}

export interface ChatUpdatePatch {
  text?: string;
  card?: ChatCardPayload | null;
  /** Merged under flags[extensionId] on the persisted chat message. */
  flags?: Record<string, unknown>;
  rollMode?: RollMode;
}

export interface CommandHandlerCtx {
  userId: string;
  isGM: boolean;
}

export type CommandHandler = (
  args: { args: string[]; rest: string },
  ctx: CommandHandlerCtx
) => Promise<void> | void;

export interface ChatCommandRegistration {
  name: string;
  description: string;
  handler: CommandHandler;
  requiredPermission?: "GM" | "Player";
}

export interface ChatAPI {
  send(message: string, opts?: ChatSendOptions): Promise<ChatMessageEvent | null | void>;
  get?(id: string): Promise<ChatMessageEvent | null>;
  update?(id: string, patch: ChatUpdatePatch): Promise<ChatMessageEvent | null>;
  delete?(id: string): Promise<boolean>;
  registerCommand(cmd: ChatCommandRegistration): void;
}

export interface DiceRollOptions {
  actor?: RollActorRef;
  actorId?: string;
  label?: string;
  userId?: string;
}

export interface DiceAPI {
  roll(notation: string, opts?: DiceRollOptions): Promise<DiceResult>;
}

export interface OnlineUserInfo {
  id: string;
  name: string;
  role: UserRole | null;
}

export interface UsersAPI {
  findByName(name: string): { id: string; name: string } | null;
  getById?(id: string): OnlineUserInfo | null;
  listOnline?(): OnlineUserInfo[];
}

export type EventAudience =
  | "world"
  | "gm"
  | "players"
  | { sceneId: string }
  | { users: readonly string[] };

export interface ServerEventsAPI {
  emit(event: string, payload: unknown, opts?: { to?: EventAudience }): void;
}

export interface ServerAudioAPI {
  sfx(url: string, opts?: { name?: string; volume?: number; to?: EventAudience }): void;
}

export interface ServerTemplateCreateInput
  extends Omit<SceneTemplate, "id" | "flags"> {
  id?: string;
  /** Stored under flags[extensionId]. */
  flags?: Record<string, unknown>;
}

export interface ServerTemplateUpdatePatch
  extends Partial<Omit<SceneTemplate, "id" | "flags">> {
  /** Merged under flags[extensionId]. */
  flags?: Record<string, unknown>;
}

export interface ServerTemplatesAPI {
  list(sceneId: string): Promise<SceneTemplate[]>;
  create(sceneId: string, input: ServerTemplateCreateInput): Promise<SceneTemplate>;
  update(
    sceneId: string,
    templateId: string,
    patch: ServerTemplateUpdatePatch,
  ): Promise<SceneTemplate>;
  delete(sceneId: string, templateId: string): Promise<boolean>;
}

export interface ServerCombatAPI {
  getActive(sceneId?: string): Promise<CombatDoc | null>;
  updateCombatant(
    combatId: string,
    combatantId: string,
    patch: Partial<Pick<Combatant, "initiative" | "hidden" | "name" | "img">> & {
      /** Merged under flags[extensionId]. */
      flags?: Record<string, unknown>;
    },
  ): Promise<CombatDoc | null>;
  updateFlags(combatId: string, flags: Record<string, unknown>): Promise<CombatDoc | null>;
}

export interface ServerTokensAPI {
  listInScene(sceneId: string): Promise<TokenRecord[]>;
  create(
    sceneId: string,
    input: Omit<TokenRecord, "id" | "_rev" | "sceneId"> & { id?: string },
  ): Promise<TokenRecord>;
  update(
    sceneId: string,
    tokenId: string,
    patch: Partial<Omit<TokenRecord, "id" | "sceneId" | "_rev">>,
  ): Promise<TokenRecord>;
  delete(sceneId: string, tokenId: string): Promise<void>;
}

export interface RpcHandlerCtx {
  userId: string;
  role: UserRole | null;
  isGM: boolean;
}

export type RpcHandler<TInput = unknown, TResult = unknown> = (
  input: TInput,
  ctx: RpcHandlerCtx,
) => Promise<TResult> | TResult;

export interface ServerRpcAPI {
  register<TInput = unknown, TResult = unknown>(
    method: string,
    handler: RpcHandler<TInput, TResult>,
  ): void;
}

export interface ServerWorldSettingsAPI {
  get<T = unknown>(key: string): Promise<T | undefined>;
  set<T = unknown>(key: string, value: T): Promise<void>;
  getAll(): Promise<Record<string, unknown>>;
}

export interface ExtensionsRegistryAPI {
  expose<T extends object>(publicApi: T): void;
  get<T extends object = Record<string, unknown>>(extensionId: string): T | null;
}

export interface ExtensionHooksAPI {
  // These return void by design — the API does not expose unsub handles.
  // To stop receiving an event, call `api.hooks.off(event, handler)` with
  // the same handler reference. Keeping the return void prevents extensions
  // from accumulating unsub closures they forget to call.
  on<T = unknown>(event: HookName, handler: NotifyHandler<T>): void;
  filter<T = unknown>(event: HookName, handler: FilterHandler<T>, opts?: { priority?: number }): void;
  off(event: HookName, handler: NotifyHandler<any> | FilterHandler<any>): void;
}

export interface ServerExtensionContext {
  extensionId: string;
}

export interface ServerExtensionAPI {
  documents: DocumentsAPI;
  tokens: ServerTokensAPI;
  hooks: ExtensionHooksAPI;
  chat: ChatAPI;
  dice: DiceAPI;
  users: UsersAPI;
  migrations: MigrationsAPI;
  context: ServerExtensionContext;
  errors: {
    CommandRejection: typeof CommandRejection;
  };
  rpc?: ServerRpcAPI;
  worldSettings?: ServerWorldSettingsAPI;
  extensions?: ExtensionsRegistryAPI;
  templates?: ServerTemplatesAPI;
  events?: ServerEventsAPI;
  audio?: ServerAudioAPI;
  combat?: ServerCombatAPI;
}

export function deepFreeze<T>(obj: T, seen = new Set<unknown>()): T {
  if (obj === null || typeof obj !== "object") {
    if (typeof obj === "function" && !Object.isFrozen(obj)) {
      return Object.freeze(obj);
    }
    return obj;
  }
  if (seen.has(obj)) {
    return obj;
  }
  seen.add(obj);

  const propNames = Object.getOwnPropertyNames(obj);
  for (const name of propNames) {
    //  Accessors are skipped on purpose. Reading one would RUN it, and the
    //  result would then be frozen — for `api.canvas.viewport` that meant
    //  freezing Pixi's whole reachable object graph (breaking the renderer, not
    //  protecting anything). Skipping does not open an assignment path: the
    //  getter is an accessor with no setter, so writes already threw under the
    //  strict mode ESM always runs in.
    const desc = Object.getOwnPropertyDescriptor(obj, name);
    if (desc?.get) continue;
    const val = (obj as any)[name];
    if (val && typeof val === "object" && !Object.isFrozen(val)) {
      deepFreeze(val, seen);
    } else if (val && typeof val === "function" && !Object.isFrozen(val)) {
      Object.freeze(val);
    }
  }
  return Object.freeze(obj);
}

export const freezeServerAPI = deepFreeze;