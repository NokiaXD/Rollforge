import { DocumentUpdateRejection, deepFreeze, freezeClientAPI, type ClientCanvasToolRegistration, type ClientChatAccessoryRegistration, type ClientChatCardRegistration, type ClientExtensionAPI, type ClientHudOverlayRegistration, type ClientKeybindingRegistration, type ClientPanelRegistration, type ClientSceneToken, type ClientSettingsTabRegistration, type ClientTokenHudRegistration, type ClientViewportLike } from "@rollforge/extension-api";
import { effect } from "@preact/signals";
import { Fragment, createContext, h } from "preact";
import { useCallback, useContext, useEffect, useMemo, useRef, useState } from "preact/hooks";
import { Container, Graphics, Point, Polygon, Text } from "pixi.js";
import type { Viewport } from "pixi-viewport";
import type { Document } from "@rollforge/protocol";
import { registerSheet, setOwnerMap } from "./clientSheets";
import { registerPanel, registerCorePanel } from "./clientPanels";
import { registerChatAccessory } from "./clientChatAccessories";
import { registerChatCardRenderer } from "./clientChatCards";
import { registerTokenHudButton } from "./clientTokenHud";
import { registerCanvasTool } from "./clientCanvasTools";
import { registerHudOverlay } from "./clientHudOverlays";
import { subscribeExtensionEvent, unsubscribeExtensionEvent } from "./clientEvents";
import { registerKeybinding } from "./clientKeybindings";
import { initThemeSystem, registerTheme } from "./clientThemes";
import { registerSettingsTab } from "./clientSettings";
import { clientHooks } from "./clientHooks";
import { openModal as hostOpenModal, closeModal as hostCloseModal } from "./clientModals";
import { CustomActorSheet } from "./builtins/customActorSheet";
import { ImagePicker } from "../ui/ImagePicker";
import { Icon } from "../ui/Icon";
import { ScenesView } from "../ui/views/ScenesView";
import { TokensView } from "../ui/views/TokensView";
import { DocumentDirectoryView } from "../ui/views/DocumentDirectoryView";
import { ChatView } from "../ui/views/ChatView";
import { CombatView } from "../ui/views/CombatView";
import { JournalsView } from "../ui/views/JournalsView";
import { RollTablesView } from "../ui/views/RollTablesView";
import { AudioView } from "../ui/views/AudioView";
import { documents, listDocumentChildren, listDocumentsByType, removeDocument, upsertDocument } from "../state/documents";
import { activeCanvasTool, myUserId, currentSceneId, cellSize, hoveredTokenId, selectedTokenIds, targetedTokenIds, tokens, type Token } from "../state/scene";
import { playSfx } from "../state/campaign";
import {
  activeCombat,
  addTokenToCombat,
  endCombat,
  nextRound,
  nextTurn,
  prevTurn,
  removeCombatant,
  rollInitiative,
  setInitiative,
  startCombat,
} from "../state/combat";
import { viewedScene } from "../state/scenes";
import { getLayers, getViewport, onViewportReady } from "../canvas/currentViewport";
import { httpDeleteDocument, httpFetchChildren, httpPatchDocument, httpPostDocument } from "./documentTransport";
import { fetchDocumentTypes } from "../state/extensionSources";
import { currentUser, fetchMe, authStatus } from "../state/auth";
import { openContextMenu, openDocument } from "../state/ui";
import { makeDocumentDraggable, makeDocumentDropZone, readDocumentDrop } from "../state/dragDrop";
import { loadClientExtensions } from "./extensionLoader";
import { addToast } from "../state/toasts";
import { chatDraft } from "../state/chat";
import { sendChatMessage } from "../net/socket";

import {
  getWorldSettingsCache,
  setWorldSettingsCache,
} from "./worldSettingsCache";

const exposedClientApis = new Map<string, unknown>();

function toClientSceneToken(t: Token): ClientSceneToken {
  return {
    id: t.id,
    sceneId: t.sceneId,
    x: t.x,
    y: t.y,
    w: t.w,
    h: t.h,
    ...(t.actorId !== undefined ? { actorId: t.actorId } : {}),
    ...(t.name !== undefined ? { name: t.name } : {}),
    ...(t.bars !== undefined ? { bars: t.bars } : {}),
    ...(t.hidden !== undefined ? { hidden: t.hidden } : {}),
    ...(t.conditions !== undefined ? { conditions: t.conditions } : {}),
    ...(t.rotation !== undefined ? { rotation: t.rotation } : {}),
    ...(t.elevation !== undefined ? { elevation: t.elevation } : {}),
    ...(t.disposition !== undefined ? { disposition: t.disposition } : {}),
    ...(t.ownership !== undefined ? { ownership: t.ownership } : {}),
    ...(t.flags !== undefined ? { flags: t.flags } : {}),
  };
}

//  the client-side "extension host" seed. Builds the frozen ClientExtensionAPI
// from the host's transport (signal store + httpPatchDocument), then hands it
// to the bootstrap sheet or dynamically loaded client extensions.
export function buildClientAPI(extensionId: string = "client-extension"): ClientExtensionAPI {
  const api: ClientExtensionAPI = {
    documents: {
      get: <T extends Document = Document>(id: string): T | null => {
        return (documents.value.get(id) as T | undefined) ?? null;
      },
      subscribe: <T extends Document = Document, TSlice = T>(
        id: string,
        fn: (value: TSlice) => void,
        opts?: {
          select?: (doc: T) => TSlice;
          equals?: (a: TSlice, b: TSlice) => boolean;
        },
      ): (() => void) => {
        let lastDoc: T | null = null;
        let hasSlice = false;
        let lastSlice: TSlice | undefined = undefined;
        const eq = opts?.equals ?? Object.is;
        // closure over `documents` signal via @preact/signals
        // `effect`. Effect dedupes by identity (or selected slice equality)
        // before calling `fn`, and returns its own dispose for unmount cleanup.
        return effect(() => {
          const doc = (documents.value.get(id) as T | undefined) ?? null;
          if (doc === lastDoc) return;
          lastDoc = doc;
          if (!doc) return;
          if (opts?.select) {
            const nextSlice = opts.select(doc);
            if (hasSlice && eq(lastSlice as TSlice, nextSlice)) return;
            hasSlice = true;
            lastSlice = nextSlice;
            fn(nextSlice);
            return;
          }
          fn(doc as unknown as TSlice);
        });
      },
      update: async <T extends Document = Document>(
        id: string,
        patch: Partial<T>,
        opts?: { unlockCompendium?: boolean; expectedRev?: number },
      ): Promise<T> => {
        const { body } = await httpPatchDocument(
          id,
          patch as Record<string, unknown>,
          fetch,
          opts,
        );
        if (body && typeof body === "object") upsertDocument(body as Document);
        const next = documents.value.get(id);
        if (!next) throw new DocumentUpdateRejection("not-found");
        return next as T;
      },
      list: <T extends Document = Document>(type: string): readonly T[] =>
        listDocumentsByType(type) as unknown as readonly T[],
      create: async <T extends Document = Document>(
        input: Omit<T, "_rev" | "schemaVersion">,
      ): Promise<T> => {
        // `schemaVersion` is stripped here as well as by the server: the
        // typed input does not carry it, but a JS extension can still pass it,
        // and the host is the only thing that may name a version.
        const { schemaVersion: _ignored, ...fields } = input as Record<string, unknown>;
        const { body } = await httpPostDocument(fields);
        const doc = (body ?? null) as Document | null;
        if (!doc || typeof doc.id !== "string") throw new DocumentUpdateRejection("network-error");
        upsertDocument(doc);
        return doc as T;
      },
      listChildren: <T extends Document = Document>(
        parentId: string,
        opts?: { type?: string },
      ): readonly T[] =>
        listDocumentChildren(parentId, opts?.type) as unknown as readonly T[],
      fetchChildren: async <T extends Document = Document>(
        parentId: string,
        opts?: { type?: string },
      ): Promise<readonly T[]> => {
        const list = (await httpFetchChildren(parentId, opts?.type)) as Document[];
        for (const doc of list) {
          if (doc && typeof doc.id === "string") upsertDocument(doc);
        }
        return list as unknown as readonly T[];
      },
      delete: async (id: string): Promise<void> => {
        await httpDeleteDocument(id);
        removeDocument(id);
      },
    },
    hooks: clientHooks,
    ui: {
      registerSheet: (opts) => {
        // host-side closure registers the sheet against the
        // internal clientSheets store. Real client extensions in Fase 2 will
        // call this with their own captured `api`.
        const entry: Parameters<typeof registerSheet>[0] = {
          documentType: opts.documentType,
          component: opts.component as never,
          extensionId,
        };
        if (opts.default !== undefined) entry.default = opts.default;
        if (opts.initialWidth !== undefined) entry.initialWidth = opts.initialWidth;
        registerSheet(entry);
      },
      registerPanel: (opts) => {
        // Paso 18: forward to the internal panel registry. registerPanel
        // prefetches the declared documentTypes, so a panel's data is in the
        // signal store by the time the tab is opened.
        registerPanel({
          panel: opts as ClientPanelRegistration,
          api,
          extensionId,
        });
      },
      registerChatAccessory: (opts) => {
        registerChatAccessory({
          accessory: opts as ClientChatAccessoryRegistration,
          api,
          extensionId,
        });
      },
      registerChatCardRenderer: (opts: ClientChatCardRegistration) => {
        registerChatCardRenderer({
          extensionId,
          kind: opts.kind,
          component: opts.component,
          api,
        });
      },
      registerTokenHudButton: (opts: ClientTokenHudRegistration) =>
        registerTokenHudButton(extensionId, opts),
      registerCanvasTool: (opts: ClientCanvasToolRegistration) =>
        registerCanvasTool(extensionId, opts, api),
      getActiveCanvasTool: () => activeCanvasTool.value,
      setActiveCanvasTool: (toolId: string) => {
        activeCanvasTool.value = toolId;
      },
      registerHudOverlay: (opts: ClientHudOverlayRegistration) =>
        registerHudOverlay(extensionId, opts, api),
      registerKeybinding: (opts: ClientKeybindingRegistration) =>
        registerKeybinding(opts),
      registerTheme: (opts) => registerTheme(extensionId, opts),
      registerSettingsTab: (opts: ClientSettingsTabRegistration) =>
        registerSettingsTab(extensionId, opts, api),
      notify: (msg) => {
        addToast({ text: msg, kind: "info" });
      },
      //  Paso 25: the same signal the core Actores view writes, so an extension
      //  list can hand a row off to the registered sheet. SheetModal reads it
      //  and fetches the document itself if the store does not have it.
      openDocument: (id: string) => {
        openDocument(id);
      },
      //  Floating window in the host's WindowFrame shell; ExtensionModal owns it.
      openModal: (opts) => {
        hostOpenModal({ id: opts.id, modal: opts, api });
      },
      closeModal: (id: string) => {
        hostCloseModal(id);
      },
      //  Shared by every extension: read a File into a token-shaped data URL.
      //  Bound here because the picker opens the cropper through the host's
      //  modal registry, which needs the api of the extension asking for it.
      imagePicker: (props) => <ImagePicker {...props} api={api} />,
      icon: (props) => <Icon {...props} />,
      //  The core's ContextMenu, same renderer the Actores view uses. The item
      //  shape is ClientContextMenuItem, a copy of the core's, so it needs no
      //  adapter here.
      openContextMenu: (pos, items) => {
        openContextMenu({ clientX: pos.x, clientY: pos.y }, [...items]);
      },
      makeDocumentDraggable,
      makeDocumentDropZone,
      readDocumentDrop,
      //  The host's preact, so a raw-served extension file never has to import
      //  it (see ClientPreactAPI: the import map gives it a second instance).
      preact: { h, Fragment, createContext, useState, useRef, useEffect, useMemo, useCallback, useContext },
    },
    context: {
      get userId() {
        return myUserId.value ?? "";
      },
      get sceneId() {
        return currentSceneId.value;
      },
      get role() {
        return currentUser.value?.role ?? null;
      },
    },
    //  Paso 24: the drawing surface. A getter, because extensions activate
    //  before ui/App.tsx creates Pixi — a captured value would be forever null.
    //  deepFreeze skips accessors, so the Viewport is never frozen.
    canvas: {
      get viewport() {
        return getViewport() as ClientViewportLike | null;
      },
      get layers() {
        return getLayers() as any;
      },
      //  The classes are handed over, not imported by the extension: a raw-served
      //  client file can only resolve what index.html's import map covers, and
      //  that map only exists under the Vite dev server.
      pixi: { Container, Graphics, Text, Polygon, Point },
      onReady: (cb) => {
        onViewportReady(cb as (vp: Viewport) => void);
      },
    },
    scene: {
      cellSize: () => cellSize.value,
      //  SceneSystem keeps these optional (base type, no migration chain), so
      //  the fallback lives here — the single read point.
      cellLength: () => viewedScene.value?.system.cellLength ?? 5,
      units: () => viewedScene.value?.system.units ?? "ft",
      tokens: () => [...tokens.value.values()].map(toClientSceneToken),
      tokenById: (id: string) => {
        const t = tokens.value.get(id);
        return t ? toClientSceneToken(t) : null;
      },
      hoveredTokenId: () => hoveredTokenId.value,
      selectedTokenIds: () => [...selectedTokenIds.value],
      targetedTokenIds: () => [...targetedTokenIds.value],
      templates: () => viewedScene.value?.system.templates ?? [],
      walls: () => viewedScene.value?.system.walls ?? [],
      viewedScene: () => {
        const s = viewedScene.value;
        if (!s) return null;
        return {
          id: s.id,
          name: s.name,
          width: s.system.width,
          height: s.system.height,
          grid: s.system.grid,
          ...(s.system.diagonalRule !== undefined ? { diagonalRule: s.system.diagonalRule } : {}),
          cellLength: s.system.cellLength ?? 5,
          units: s.system.units ?? "ft",
        };
      },
    },
    combat: {
      getActive: () => activeCombat.value,
      startCombat: (sceneId?: string) => startCombat(sceneId),
      endCombat: (combatId: string) => endCombat(combatId),
      addCombatant: (combatId: string, tokenId: string) => addTokenToCombat(combatId, tokenId),
      removeCombatant: (combatId: string, combatantId: string) => removeCombatant(combatId, combatantId),
      rollInitiative: (combatId: string, combatantIds: string[], formula?: string) =>
        rollInitiative(combatId, combatantIds, formula),
      setInitiative: (combatId: string, combatantId: string, initiative: number | null) =>
        setInitiative(combatId, combatantId, initiative),
      nextTurn: (combatId: string) => nextTurn(combatId),
      prevTurn: (combatId: string) => prevTurn(combatId),
      nextRound: (combatId: string) => nextRound(combatId),
    },
    chat: {
      send: (text: string, opts) => {
        sendChatMessage(text, opts?.actor, opts?.rollMode);
      },
      getDraft: () => chatDraft.value,
      setDraft: (text: string) => {
        chatDraft.value = text;
      },
      scrollToMessage: (messageId: string) => {
        if (typeof document === "undefined") return false;
        const safeId =
          typeof CSS !== "undefined" && typeof CSS.escape === "function"
            ? CSS.escape(messageId)
            : messageId.replace(/["\\]/g, "\\$&");
        const el = document.querySelector(`[data-chat-message-id="${safeId}"]`) as HTMLElement | null;
        if (!el) return false;
        el.scrollIntoView({ behavior: "smooth", block: "center" });
        el.classList.add("ring-2", "ring-amber-400/70");
        window.setTimeout(() => {
          el.classList.remove("ring-2", "ring-amber-400/70");
        }, 1600);
        return true;
      },
    },
    events: {
      on: (event, handler) => subscribeExtensionEvent(extensionId, event, handler),
      off: (event, handler) => unsubscribeExtensionEvent(extensionId, event, handler),
    },
    audio: {
      play: (url, opts) => {
        playSfx(url, opts?.volume ?? 1);
      },
    },
    assets: {
      url: (relativePath: string) => {
        const clean = String(relativePath).replace(/^\/+/, "");
        return `/api/extension-assets/${encodeURIComponent(extensionId)}/${clean}`;
      },
    },
    storage: createClientStorage(extensionId),
    rpc: {
      call: async <TResult = unknown, TInput = unknown>(
        method: string,
        input?: TInput,
      ): Promise<TResult> => {
        const res = await fetch(
          `/api/extensions/${encodeURIComponent(extensionId)}/rpc/${encodeURIComponent(method)}`,
          {
            method: "POST",
            credentials: "include",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify(input ?? {}),
          },
        );
        const body = (await res.json().catch(() => ({}))) as {
          result?: TResult;
          error?: string;
          message?: string;
        };
        if (!res.ok) {
          throw new Error(body.message || body.error || `RPC failed (${res.status})`);
        }
        return body.result as TResult;
      },
    },
    worldSettings: createWorldSettingsClient(extensionId),
    extensions: {
      expose: (publicApi) => {
        exposedClientApis.set(extensionId, deepFreeze(publicApi));
      },
      get: <T extends object = Record<string, unknown>>(targetId: string): T | null => {
        return (exposedClientApis.get(targetId) as T | undefined) ?? null;
      },
    },
  };
  return freezeClientAPI(api);
}

function createWorldSettingsClient(extensionId: string) {
  const encodedExt = encodeURIComponent(extensionId);
  let inflightAll: Promise<Record<string, unknown>> | null = null;

  const loadAll = async (): Promise<Record<string, unknown>> => {
    const cached = getWorldSettingsCache(extensionId);
    if (cached) return cached;
    if (inflightAll) return inflightAll;
    inflightAll = (async () => {
      try {
        const res = await fetch(`/api/world-settings/${encodedExt}`, {
          credentials: "include",
        });
        if (!res.ok) {
          const empty: Record<string, unknown> = {};
          setWorldSettingsCache(extensionId, empty);
          return empty;
        }
        const body = (await res.json()) as { settings?: Record<string, unknown> };
        const loaded =
          body.settings && typeof body.settings === "object" ? { ...body.settings } : {};
        setWorldSettingsCache(extensionId, loaded);
        return loaded;
      } catch {
        const empty: Record<string, unknown> = {};
        setWorldSettingsCache(extensionId, empty);
        return empty;
      } finally {
        inflightAll = null;
      }
    })();
    return inflightAll;
  };

  return {
    async get<T = unknown>(key: string): Promise<T | undefined> {
      const all = await loadAll();
      return all[key] as T | undefined;
    },
    async set<T = unknown>(key: string, value: T): Promise<void> {
      const res = await fetch(`/api/world-settings/${encodedExt}/${encodeURIComponent(key)}`, {
        method: "PUT",
        credentials: "include",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ value }),
      });
      if (!res.ok) {
        throw new Error(`Failed to save world setting "${key}" (${res.status})`);
      }
      const all = await loadAll();
      all[key] = value;
    },
    async getAll(): Promise<Record<string, unknown>> {
      const all = await loadAll();
      return { ...all };
    },
  };
}

function createClientStorage(extensionId: string) {
  let cache: Record<string, unknown> | null = null;
  let inflightAll: Promise<Record<string, unknown>> | null = null;
  const encodedExt = encodeURIComponent(extensionId);

  const loadAll = async (): Promise<Record<string, unknown>> => {
    if (cache) return cache;
    if (inflightAll) return inflightAll;
    inflightAll = (async () => {
      try {
        const res = await fetch(`/api/extension-settings/${encodedExt}`, {
          credentials: "include",
        });
        if (!res.ok) {
          cache = {};
          return cache;
        }
        const body = (await res.json()) as { settings?: Record<string, unknown> };
        cache = body.settings && typeof body.settings === "object" ? { ...body.settings } : {};
        return cache;
      } catch {
        cache = {};
        return cache;
      } finally {
        inflightAll = null;
      }
    })();
    return inflightAll;
  };

  return {
    async get<T = unknown>(key: string): Promise<T | undefined> {
      const all = await loadAll();
      return all[key] as T | undefined;
    },
    async set<T = unknown>(key: string, value: T): Promise<void> {
      const all = await loadAll();
      all[key] = value;
      try {
        await fetch(`/api/extension-settings/${encodedExt}/${encodeURIComponent(key)}`, {
          method: "PUT",
          credentials: "include",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ value }),
        });
      } catch {
        // Keep in-memory cache updated even if network is temporarily unavailable
      }
    },
    async getAll(): Promise<Record<string, unknown>> {
      const all = await loadAll();
      return { ...all };
    },
  };
}

//  Static core registrations. BASE_TYPE_OWNERS pre-seeds Actor/Item/Scene
// ownership in clientSheets, so these calls succeed even before the server's
// /api/document-types response lands — the order no longer matters.
registerSheet({
  documentType: "Actor",
  component: ({ documentId }) => <CustomActorSheet documentId={documentId} api={api} />,
  default: true,
  extensionId: "core:custom-actor-sheet",
});

const api = buildClientAPI();

registerCorePanel({
  panel: {
    id: "scenes",
    title: "Gestor de Escenas",
    icon: "nf-cod-map",
    requiresGm: true,
    component: () => <ScenesView />,
  },
  api,
  extensionId: "core",
});

registerCorePanel({
  panel: {
    id: "tokens",
    title: "Tokens en Escena",
    icon: "nf-fa-user_group",
    component: () => <TokensView />,
  },
  api,
  extensionId: "core",
});

registerCorePanel({
  panel: {
    id: "actors",
    title: "Actores",
    icon: "nf-fa-user",
    component: () => (
      <DocumentDirectoryView mode="campaign" base="Actor" title="Actores" />
    ),
  },
  api,
  extensionId: "core",
});

registerCorePanel({
  panel: {
    id: "items",
    title: "Ítems",
    icon: "nf-fa-cube",
    component: () => (
      <DocumentDirectoryView mode="campaign" base="Item" title="Ítems" />
    ),
  },
  api,
  extensionId: "core",
});

registerCorePanel({
  panel: {
    id: "compendiums",
    title: "Compendios",
    icon: "nf-fa-box_archive",
    component: () => (
      <DocumentDirectoryView mode="compendium" title="Compendios" />
    ),
  },
  api,
  extensionId: "core",
});

registerCorePanel({
  panel: {
    id: "chat",
    title: "Chat & Dados",
    icon: "nf-fa-comments",
    component: () => <ChatView />,
  },
  api,
  extensionId: "core",
});

registerCorePanel({
  panel: {
    id: "combat",
    title: "Combate",
    icon: "nf-fa-swords",
    component: () => <CombatView />,
  },
  api,
  extensionId: "core",
});

registerCorePanel({
  panel: {
    id: "journals",
    title: "Diarios",
    icon: "nf-fa-book",
    component: () => <JournalsView />,
  },
  api,
  extensionId: "core",
});

registerCorePanel({
  panel: {
    id: "tables",
    title: "Tablas",
    icon: "nf-fa-list",
    component: () => <RollTablesView />,
  },
  api,
  extensionId: "core",
});

registerCorePanel({
  panel: {
    id: "audio",
    title: "Audio & Assets",
    icon: "nf-fa-music",
    component: () => <AudioView />,
  },
  api,
  extensionId: "core",
});

//  fetchDocumentTypes → setOwnerMap → loadClientExtensions bridges the
// server's declarative registries into the client. Failure is non-fatal: an
// anon / network blip leaves BASE_TYPE_OWNERS intact and lets the core Actor
// sheet still mount.

// Every fetch in the bootstrap swallows network errors and degrades to "empty",
// so a client that boots before the API is listening stays permanently
// degraded: no owner map and no client extension sheets. Probe /api/auth/me
// until the API answers (any HTTP status, including 401 — a throw means the
// connection is still refused) and only then run the sequence.
// ponytail: fixed 250ms x 60 budget instead of a health endpoint or an
// event-driven signal; a long-lived client needs no retry at all.
export async function waitForApi(
  fetchImpl: typeof fetch = fetch,
  sleep: (ms: number) => Promise<void> = (ms) => new Promise((r) => setTimeout(r, ms)),
): Promise<boolean> {
  for (let attempt = 0; attempt < 60; attempt++) {
    try {
      await fetchImpl("/api/auth/me", { credentials: "include" });
      return true;
    } catch {
      await sleep(250);
    }
  }
  return false;
}

let extensionHost: Promise<void> | null = null;

function loadExtensionHost(): Promise<void> {
  extensionHost ??= (async () => {
    const types = await fetchDocumentTypes();
    const map: Record<string, string | undefined> = {};
    for (const t of types) map[t.id] = t.extensionId;
    setOwnerMap(map);
    await loadClientExtensions((id) => buildClientAPI(id));
  })();
  return extensionHost;
}

export async function bootstrapClient(): Promise<void> {
  initThemeSystem();
  await waitForApi();
  await fetchMe();
  // /api/document-types and /api/extension-sources are behind requireAuth, so
  // a client that boots anon gets 401s and registers no extension ever — not
  // until a page reload with the new cookie. Watch authStatus instead: the
  // effect runs immediately when the session cookie already authenticated us,
  // and again the moment the login form flips the status.
  effect(() => {
    if (authStatus.value === "authenticated") void loadExtensionHost();
  });
  if (authStatus.value === "authenticated") await loadExtensionHost();
}

export { api };