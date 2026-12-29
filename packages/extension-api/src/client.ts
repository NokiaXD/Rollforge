import type { ComponentType, Fragment as PreactFragment, h as PreactH, createContext as PreactCreateContext } from "preact";
import type { useCallback, useContext, useEffect, useMemo, useRef, useState } from "preact/hooks";
import type {
  ChatMessageEvent,
  CombatDoc,
  DiagonalRule,
  Document,
  HooksAPI,
  OwnershipLevel,
  RollActorRef,
  RollMode,
  SceneSystem,
  SceneTemplate,
  TokenBar,
  TokenDisposition,
  WallSegment,
} from "@rollforge/protocol";
import type { DocumentUpdateRejection } from "./errors";
import { deepFreeze, type ExtensionsRegistryAPI } from "./server";

export interface ClientDocumentsAPI {
  get<T extends Document = Document>(id: string): T | null;
  subscribe<T extends Document = Document, TSlice = T>(
    id: string,
    fn: (value: TSlice) => void,
    opts?: {
      select?: (doc: T) => TSlice;
      equals?: (a: TSlice, b: TSlice) => boolean;
    },
  ): () => void;
  //  Paso 16 — typed write surface. Rejects with DocumentUpdateRejection;
  // `.reason` discriminates between forbidden / stale-rev / migration-blocked /
  // extension-not-ready / not-found / network-error. bootstrap.ts owns the
  // HTTP translation table (§4 of plan-paso-16.md).
  update<T extends Document = Document>(
    id: string,
    patch: Partial<T>,
    opts?: { unlockCompendium?: boolean; expectedRev?: number },
  ): Promise<T>;
  //  Paso 18 — list by type, from the same signal store `get` reads. The
  //  missing counterpart to the server's DocumentsAPI (which also had no
  //  list until a consumer needed one): an extension cannot show a browser
  //  over its own documents without it, because it has no HTTP client of
  //  its own. Read-through only; registering a panel with documentTypes
  //  makes the host prefetch, so this is a synchronous read once loaded.
  list<T extends Document = Document>(type: string): readonly T[];
  //  Paso 25 — the missing counterpart to the server's DocumentsAPI.create, and
  //  the reason a panel could not offer "make me a character" without hand
  //  writing `fetch("/api/documents")` and hoping the host never moves the
  //  route (which the compendium extension already does). GM-only server-side
  //  (`requireGm` on POST), so a player gets `forbidden` — see `role` below.
  //  `schemaVersion` is dropped by the host on purpose: a client never names
  //  the version of a document it creates.
  create<T extends Document = Document>(input: Omit<T, "_rev" | "schemaVersion">): Promise<T>;
  listChildren<T extends Document = Document>(
    parentId: string,
    opts?: { type?: string },
  ): readonly T[];
  fetchChildren<T extends Document = Document>(
    parentId: string,
    opts?: { type?: string },
  ): Promise<readonly T[]>;
  delete(id: string): Promise<void>;
}

//  A sidebar panel. `entries` is resolved by the HOST from the
//  documentTypes the panel declared, so the component stays a pure renderer
//  and never has to know about fetch or the signal store.
export interface ClientChatAccessoryProps {
  api: ClientExtensionAPI;
}

export interface ClientChatAccessoryRegistration {
  id: string;
  component: ComponentType<ClientChatAccessoryProps>;
}

export interface ClientChatCardProps {
  api: ClientExtensionAPI;
  message: ChatMessageEvent;
}

export interface ClientChatCardRegistration {
  kind: string;
  component: ComponentType<ClientChatCardProps>;
}

export interface ClientPanelProps {
  api: ClientExtensionAPI;
  entries: readonly Document[];
}

export interface ClientPanelRegistration {
  //  becomes a SidebarTab id, so it must be unique across extensions.
  id: string;
  title: string;
  //  Material Design PUA codepoint, same convention as the core ActivityBar.
  //  Optional: the host falls back to a neutral glyph.
  icon?: string;
  component: ComponentType<ClientPanelProps>;
  //  documentTypes whose documents the host should load before mounting the
  //  panel, and whose documents are then handed to it as `entries`.
  documentTypes?: string[];
}

/** What the host hands to a modal component: the extension's own api + a close. */
export interface ClientModalProps {
  api: ClientExtensionAPI;
  close: () => void;
}

export interface ClientModalRegistration<TProps = Record<string, unknown>> {
  //  One window per id: opening an id already on screen replaces it.
  id: string;
  title: string;
  //  The extension owns the window's BODY. The host owns the frame — header,
  //  drag, resize, maximize, Esc, ✕ and the focus/cascade stack — exactly like
  //  a document sheet. An extension rendering its own `fixed` overlay inside a
  //  sidebar gets the sidebar as containing block and clips.
  component: ComponentType<ClientModalProps & TProps>;
  props?: TProps;
  initialWidth?: number;
}

//  The core's ContextMenu shape (state/ui.ts `ContextMenuItem`), verbatim: one
//  renderer, one z-index, one Esc/click-away. A row that needs an action no
//  longer has to paint a button per action next to every row.
export interface ClientContextMenuItem {
  label?: string;
  onClick?: () => void;
  //  Right-aligned key hint, or the reason an item is disabled.
  hint?: string;
  danger?: boolean;
  disabled?: boolean;
  divider?: boolean;
}

//  Upload an image and get it back shaped for a token: a square cover-crop, or
//  a circle clipped over a frame colour. Shared by every extension because the
//  work is identical and has no natural home in any one of them — a compendium
//  portrait, an item icon and a character sheet's photo all want the same
//  thing. The File is read in the browser and returned as a data URL: nothing is
//  uploaded, so the caller stores it wherever it keeps its document data and no
//  endpoint or static mount has to exist for it.
export type ClientImageShape = "square" | "circle";

export interface ClientImagePickerProps {
  // Current image as a data URL, or null.
  value: string | null;
  // Emits the shaped data URL, or null when the image is removed.
  onChange: (dataUrl: string | null) => void;
  shape?: ClientImageShape;
  // Frame colour behind a circular image. Ignored while square.
  color?: string;
  label?: string;
  // Compact mode fits 100% into an avatar container without external inputs or labels.
  compact?: boolean;
}

export interface DocumentDragPayload {
  documentId: string;
  type: string;
  scope: "campaign" | "compendium";
  importAs?: string;
}

export interface ClientThemePreview {
  bg: string;
  primary: string;
  secondary?: string;
}

export interface ClientThemeRegistration {
  id: string;
  label: string;
  description?: string;
  colorScheme: "dark" | "light";
  preview?: ClientThemePreview;
  /** CSS custom properties applied on `:root` while this theme is active (e.g. `--rf-primary`). */
  tokens?: Readonly<Record<string, string>>;
  /** Optional external stylesheet URL injected while this theme is active. */
  stylesheetUrl?: string;
  /** Optional raw CSS injected while this theme is active (scoped to `html[data-rf-theme="<id>"]` recommended). */
  cssText?: string;
  /** Mark as preferred default for this world when the user hasn't picked a theme explicitly. */
  defaultForSystem?: boolean;
}

export type ClientSettingsCategory = "user" | "modules" | "world";
export type ClientSettingScope = "user" | "world";

export interface ClientSettingFieldBase<TValue> {
  key: string;
  label: string;
  description?: string;
  /** Optional sub-header grouping related fields inside the tab. */
  group?: string;
  /** "user" persists via api.storage (default); "world" persists via api.worldSettings (GM-writable). */
  scope?: ClientSettingScope;
  /** Hide completely from non-GM users. */
  gmOnly?: boolean;
  defaultValue: TValue;
  onChange?: (value: TValue, api: ClientExtensionAPI) => void;
}

export interface ClientBooleanSettingField extends ClientSettingFieldBase<boolean> {
  type: "boolean";
}

export interface ClientSelectSettingField extends ClientSettingFieldBase<string> {
  type: "select";
  options: readonly { value: string; label: string }[];
}

export interface ClientRangeSettingField extends ClientSettingFieldBase<number> {
  type: "range";
  min: number;
  max: number;
  step?: number;
  unit?: string;
}

export interface ClientNumberSettingField extends ClientSettingFieldBase<number> {
  type: "number";
  min?: number;
  max?: number;
  step?: number;
}

export interface ClientTextSettingField extends ClientSettingFieldBase<string> {
  type: "text";
  placeholder?: string;
}

export interface ClientColorSettingField extends ClientSettingFieldBase<string> {
  type: "color";
}

export type ClientSettingField =
  | ClientBooleanSettingField
  | ClientSelectSettingField
  | ClientRangeSettingField
  | ClientNumberSettingField
  | ClientTextSettingField
  | ClientColorSettingField;

export interface ClientSettingsTabProps {
  api: ClientExtensionAPI;
}

export interface ClientSettingsTabRegistration {
  /** Unique tab id (cannot collide with core tab ids). */
  id: string;
  /** Label shown in the settings sidebar and header. */
  title: string;
  /** Optional subtitle shown at the top of the tab content pane. */
  description?: string;
  /** Icon key (nf-* / Icon map) or glyph/emoji. */
  icon?: string;
  /** Sidebar group; defaults to "modules". */
  category?: ClientSettingsCategory;
  /** Restrict visibility to GMs only. */
  requiresGm?: boolean;
  /** Sort priority within its category (lower first, defaults to 100). */
  order?: number;
  /** Declarative fields auto-rendered and persisted in storage / worldSettings. */
  fields?: readonly ClientSettingField[];
  /** Custom Preact component for rich settings UIs (can be used alone or alongside fields). */
  component?: ComponentType<ClientSettingsTabProps>;
}

export interface ClientUIAPI {
  registerSheet(opts: {
    documentType: string;
    component: ComponentType<{ documentId: string }>;
    default?: boolean;
    initialWidth?: number;
  }): void;
  //  Paso 18 — the first extension-owned surface that is not a modal sheet.
  //  Before this, an extension could only contribute something the user had
  //  to already have a document id for, so "a browser over a collection"
  //  (compendia, Paso 19's macro list, Paso 20's item list) had no home and
  //  would have forced either a core-specific tab or a sheet abused as a
  //  panel. Semver: additive, and it opens the door for the later steps.
  registerPanel(opts: ClientPanelRegistration): void;
  registerChatAccessory?(opts: ClientChatAccessoryRegistration): void;
  registerChatCardRenderer?(opts: ClientChatCardRegistration): void;
  registerTokenHudButton?(opts: ClientTokenHudRegistration): () => void;
  registerCanvasTool?(opts: ClientCanvasToolRegistration): () => void;
  getActiveCanvasTool?(): string;
  setActiveCanvasTool?(toolId: string): void;
  registerHudOverlay?(opts: ClientHudOverlayRegistration): () => void;
  registerKeybinding?(opts: ClientKeybindingRegistration): () => void;
  /** Register an application-wide visual theme (colors, typography, shape hooks, optional CSS). */
  registerTheme?(opts: ClientThemeRegistration): () => void;
  /** Register a tab in the full-screen Settings modal (declarative fields, custom component, or both). */
  registerSettingsTab?(opts: ClientSettingsTabRegistration): () => void;
  notify(message: string): void;
  //  Paso 25 — open a document in the host's sheet modal, the same signal the
  //  core Actores view writes. Without it a panel could list a collection but
  //  had no way into the sheets the collection is made of, so every row would
  //  have been decoration.
  openDocument(id: string): void;
  //  A window in the host's floating-window shell, the same one a document
  //  sheet and a popped-out panel use (WindowFrame: drag, resize, maximize,
  //  Esc, ✕, cascade and focus stack). Without it an extension renders
  //  `fixed inset-0` from inside a sidebar, where the sidebar is the containing
  //  block and the panel clips it.
  openModal<TProps = Record<string, unknown>>(opts: ClientModalRegistration<TProps>): void;
  closeModal(id: string): void;
  //  The host's image picker: a file input plus the token-shaped cut (square or
  //  circle with a frame colour). Owned by the core so a raw-served extension
  //  file can offer an upload without a `<input type=file>`, a canvas and a
  //  data URL of its own in every extension that needs one.
  imagePicker: ComponentType<ClientImagePickerProps>;
  icon: ComponentType<{ icon: string; class?: string }>;
  //  The host's own right-click menu. `pos` is in client coordinates, so both
  //  `e.clientX/clientY` and a `getBoundingClientRect()` corner work.
  openContextMenu(
    pos: { x: number; y: number },
    items: readonly ClientContextMenuItem[],
  ): void;
  makeDocumentDraggable(payload: DocumentDragPayload): {
    draggable: true;
    onDragStart: (e: DragEvent) => void;
  };
  makeDocumentDropZone(
    onDrop: (payload: DocumentDragPayload, e: DragEvent) => void,
  ): {
    onDragOver: (e: DragEvent) => void;
    onDrop: (e: DragEvent) => void;
  };
  readDocumentDrop(e: DragEvent): DocumentDragPayload | null;
  //  The host's OWN preact, handed over for the same reason as
  //  `api.canvas.pixi`: a raw-served extension file must not `import "preact"`.
  //  The import map only exists under the Vite dev server, and even there
  //  "preact" resolves to the optimizer's UNVERSIONED url while the app imports
  //  the same file as `preact.js?v=<hash>` — two module instances, so the
  //  extension's hooks are wired to a preact that never renders and every
  //  useState() throws "Cannot read properties of undefined (reading '__H')".
  //  With no import map at all (client built, served by Express) the import
  //  does not resolve. One preact, the host's.
  preact: ClientPreactAPI;
}

export interface ClientPreactAPI {
  h: typeof PreactH;
  Fragment: typeof PreactFragment;
  createContext: typeof PreactCreateContext;
  useState: typeof useState;
  useRef: typeof useRef;
  useEffect: typeof useEffect;
  useMemo: typeof useMemo;
  useCallback: typeof useCallback;
  useContext: typeof useContext;
}

export interface ClientExtensionContext {
  userId: string;
  sceneId: string | null;
  //  Paso 25. `null` until authenticated. Needed because the host never asks
  //  an extension to guess a role — but without it an extension cannot hide a
  //  GM-only control (documents.create is requireGm server-side), it can only
  //  render the button and surface the 403 afterwards.
  role: "GM" | "Player" | null;
}

//  Paso 24 — the drawing surface. This is the ONE documented exception to
//  "extensions never touch core internals" (sistema.md §4): a client extension
//  that draws on the map is coupled to whatever renderer the core uses. It is
//  typed structurally (no pixi dependency here) and the classes are handed over
//  rather than imported, because the raw-served client file can only resolve
//  what the import map covers — and that map only exists under the Vite dev
//  server, so `import "pixi.js"` from an extension breaks on a build served by
//  Express. Revisit when a second extension actually draws something.
export interface ClientViewportEvent {
  //  screen px; use `toWorld` to get world coordinates.
  global: { x: number; y: number };
  //  0 left, 1 middle, 2 right.
  button: number;
}

export interface ClientViewportLike {
  toWorld(p: { x: number; y: number }): { x: number; y: number };
  toScreen?(p: { x: number; y: number }): { x: number; y: number };
  addChild(child: unknown): unknown;
  //  `off` and `removeChild` are here because teardown is the extension's
  //  responsibility: nothing in the core knows what an extension attached, and
  //  onReady can hand it a new viewport while the old one is being destroyed.
  off(event: string, fn: (e: ClientViewportEvent) => void): void;
  removeChild(child: unknown): unknown;
  on(event: string, fn: (e: ClientViewportEvent) => void): void;
}

export interface ClientCanvasLayers {
  readonly background: ClientViewportLike;
  readonly tiles: ClientViewportLike;
  readonly drawings: ClientViewportLike;
  readonly tokens: ClientViewportLike;
  readonly templates: ClientViewportLike;
  readonly fog: ClientViewportLike;
  readonly pings: ClientViewportLike;
}

export interface ClientCanvasAPI {
  //  Live viewport, or null before the canvas mounts. It is a getter on purpose:
  //  extensions activate before ui/App.tsx creates Pixi, so a captured value
  //  would be permanently null. Read-only by construction (accessor with no
  //  setter) — deepFreeze skips accessors, see server.ts.
  readonly viewport: ClientViewportLike | null;
  readonly layers?: ClientCanvasLayers | null;
  readonly pixi: {
    Container: unknown;
    Graphics: unknown;
    Text: unknown;
    Polygon?: unknown;
    Point?: unknown;
  };
  //  Fires for EVERY viewport, not once: ui/App.tsx is HMR'd in development, and
  //  that recreates Pixi from scratch, orphaning anything attached to the old
  //  viewport. Extensions must tear down their previous attachment first.
  onReady(cb: (viewport: ClientViewportLike) => void): void;
}

export interface ClientSceneToken {
  id: string;
  sceneId?: string;
  x: number;
  y: number;
  w: number;
  h: number;
  actorId?: string;
  name?: string;
  bars?: TokenBar[];
  hidden?: boolean;
  conditions?: string[];
  rotation?: number;
  elevation?: number;
  disposition?: TokenDisposition;
  ownership?: Record<string, OwnershipLevel> & { default?: OwnershipLevel };
  flags?: Record<string, Record<string, unknown>>;
}

export interface ClientViewedSceneSummary {
  id: string;
  name: string;
  width: number;
  height: number;
  grid: SceneSystem["grid"];
  diagonalRule?: DiagonalRule;
  cellLength: number;
  units: "ft" | "m";
}

//  Plain getters, not signals: the raw-served extension file cannot import
//  @preact/signals either. Always fresh on call, so an overlay that redraws on
//  its own events (which is when the scale actually matters) never reads stale.
export interface ClientSceneAPI {
  cellSize(): number;
  //  Real length of one grid cell, in `units`. Falls back to 5.
  cellLength(): number;
  units(): "ft" | "m";
  //  Token centers in world px, so a tool can anchor to the token's middle
  //  rather than to the pixel that was grabbed.
  tokens(): readonly ClientSceneToken[];
  tokenById?(id: string): ClientSceneToken | null;
  hoveredTokenId?(): string | null;
  selectedTokenIds?(): readonly string[];
  targetedTokenIds?(): readonly string[];
  templates?(): readonly SceneTemplate[];
  walls?(): readonly WallSegment[];
  viewedScene?(): ClientViewedSceneSummary | null;
}

export interface ClientChatAPI {
  send(text: string, opts?: { actor?: RollActorRef; rollMode?: RollMode }): void;
  getDraft?(): string;
  setDraft?(text: string): void;
  scrollToMessage?(messageId: string): boolean;
}

export type ClientHudOverlaySlot =
  | "top-center"
  | "top-right"
  | "left"
  | "right"
  | "bottom-left"
  | "bottom-right"
  | "center-overlay"
  | "viewport";

export interface ClientHudOverlayRegistration {
  id: string;
  slot: ClientHudOverlaySlot;
  order?: number;
  component: ComponentType<{ api: ClientExtensionAPI }>;
}

export interface ClientEventsAPI {
  on<T = unknown>(event: string, handler: (payload: T) => void): () => void;
  off(event: string, handler: (payload: any) => void): void;
}

export interface ClientAudioAPI {
  play(url: string, opts?: { volume?: number }): void;
}

export interface ClientAssetsAPI {
  /** Resolves an asset path inside the extension's `assets/` folder. */
  url(relativePath: string): string;
}

export interface ClientStorageAPI {
  /** Reads a persisted setting for the current user and extension. */
  get<T = unknown>(key: string): Promise<T | undefined>;
  /** Persists a setting for the current user and extension. */
  set<T = unknown>(key: string, value: T): Promise<void>;
  /** Reads all persisted settings for the current user and extension. */
  getAll(): Promise<Record<string, unknown>>;
}

export interface ClientRpcAPI {
  call<TResult = unknown, TInput = unknown>(method: string, input?: TInput): Promise<TResult>;
}

export interface ClientTokenHudRegistration {
  id: string;
  label: string;
  icon?: string;
  when?: (token: ClientSceneToken) => boolean;
  onClick?: (token: ClientSceneToken) => void;
  component?: ComponentType<{ token: ClientSceneToken }>;
}

export type ClientCanvasToolGroup = "interact" | "tactical" | "gm" | "utility";
export type ClientCanvasToolKind = "tool" | "toggle" | "action";

export interface ClientCanvasToolSubbarProps {
  api: ClientExtensionAPI;
  active: boolean;
}

export interface ClientCanvasToolRegistration {
  /** Unique id within the extension (e.g. "ruler"). For kind="tool", active tool id becomes `ext:<extensionId>:<id>`. */
  id: string;
  label: string;
  title?: string;
  /** Icon key (`nf-*` / Icon map) or short glyph. */
  icon: string;
  /** Island group; defaults to "interact". */
  group?: ClientCanvasToolGroup;
  /** Sort order within its group (lower first, defaults to 100). */
  order?: number;
  /** Defaults to "tool" (mutually exclusive canvas tool). */
  kind?: ClientCanvasToolKind;
  /** Display shortcut hint (e.g. "R") shown in the button tooltip. */
  shortcut?: string;
  /** Restrict visibility to GM role (also hidden during Player Preview). */
  gmOnly?: boolean;
  /** Whether to show in the mobile compact map strip (defaults to true for non-GM tools). */
  showOnMobile?: boolean;
  /** For kind="toggle", returns current pressed state. */
  isActive?: () => boolean;
  /** For kind="action" or "toggle", runs on click. For kind="tool", optional extra click hook. */
  onClick?: () => void;
  /** Called when this kind="tool" becomes the active canvas tool. */
  onActivate?: () => void;
  /** Called when another tool replaces this kind="tool". */
  onDeactivate?: () => void;
  /** Optional contextual sub-bar rendered directly above the bottom island while active. */
  subbar?: ComponentType<ClientCanvasToolSubbarProps>;
}

export interface ClientKeybindingRegistration {
  id?: string;
  label?: string;
  category?: "canvas" | "navigation" | "combat" | "extension";
  when?: () => boolean;
  key: string;
  ctrl?: boolean;
  shift?: boolean;
  alt?: boolean;
  meta?: boolean;
  /** Defaults to true: ignore when focus is in INPUT/TEXTAREA/SELECT/contentEditable. */
  ignoreInputs?: boolean;
  handler: (e: KeyboardEvent) => void;
}

export interface ClientCombatAPI {
  getActive(): CombatDoc | null;
  startCombat(sceneId?: string): void;
  endCombat(combatId: string): void;
  addCombatant(combatId: string, tokenId: string): void;
  removeCombatant(combatId: string, combatantId: string): void;
  rollInitiative(combatId: string, combatantIds: string[], formula?: string): void;
  setInitiative(combatId: string, combatantId: string, initiative: number | null): void;
  nextTurn(combatId: string): void;
  prevTurn(combatId: string): void;
  nextRound(combatId: string): void;
}

export interface ClientWorldSettingsAPI {
  get<T = unknown>(key: string): Promise<T | undefined>;
  set<T = unknown>(key: string, value: T): Promise<void>;
  getAll(): Promise<Record<string, unknown>>;
}

export interface ClientExtensionAPI {
  documents: ClientDocumentsAPI;
  hooks: HooksAPI;
  ui: ClientUIAPI;
  context: ClientExtensionContext;
  canvas: ClientCanvasAPI;
  scene: ClientSceneAPI;
  chat: ClientChatAPI;
  combat?: ClientCombatAPI;
  assets?: ClientAssetsAPI;
  storage?: ClientStorageAPI;
  rpc?: ClientRpcAPI;
  worldSettings?: ClientWorldSettingsAPI;
  extensions?: ExtensionsRegistryAPI;
  events?: ClientEventsAPI;
  audio?: ClientAudioAPI;
}

//  re-exported so clients don't need a second import line.
export { deepFreeze, type ExtensionsRegistryAPI } from "./server";

export function freezeClientAPI(api: ClientExtensionAPI): ClientExtensionAPI {
  return deepFreeze(api);
}

export type { DocumentUpdateRejection };
