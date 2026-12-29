import { signal, effect } from "@preact/signals";
import type { Document } from "@rollforge/protocol";
import { documentTypes } from "./extensionSources";

export const documents = signal<Map<string, Document>>(new Map());

export function upsertDocument(doc: Document): void {
  const next = new Map(documents.value);
  next.set(doc.id, doc);
  documents.value = next;
}

export function upsertDocumentFromEvent(doc: Document): void {
  const current = documents.value.get(doc.id);
  if (current && doc._rev <= current._rev) return;
  upsertDocument(doc);
}

export function removeDocument(id: string): void {
  const next = new Map(documents.value);
  next.delete(id);
  documents.value = next;
}

export function getDocument<T extends Document = Document>(id: string): T | null {
  return (documents.value.get(id) as T | undefined) ?? null;
}

export function listDocumentsByType(type: string): Document[] {
  return [...documents.value.values()].filter((d) => d.type === type);
}

export function listDocumentChildren(parentId: string, type?: string): Document[] {
  return [...documents.value.values()].filter(
    (d) => d.parentId === parentId && (type === undefined || d.type === type),
  );
}

//  generic type lookup by base ("Actor" | "Item" | "Scene") and scope.
//  For campaign Actors, the built-in "Actor" type is always included.
export function documentTypesFor(
  base: "Actor" | "Item" | "Scene",
  scope: "campaign" | "compendium",
): string[] {
  const contributed = documentTypes.value
    .filter((t) => {
      const entryScope = t.scope ?? "campaign";
      return t.base === base && entryScope === scope;
    })
    .map((t) => t.id);
  if (scope === "campaign" && base === "Actor") {
    return [...new Set(["Actor", ...contributed])];
  }
  return [...new Set(contributed)];
}

export function compendiumTypes(): string[] {
  const contributed = documentTypes.value
    .filter((t) => t.scope === "compendium")
    .map((t) => t.id);
  return [...new Set(contributed)];
}

//  document types the Actores view should list: the built-in "Actor" plus
// every extension-contributed type with base Actor and campaign scope.
// scope:"compendium" types are pack wrappers (read-only pack entries), not
// actors — an imported monster is a compendium-monster, a pack entry is not.
export function actorTypes(): string[] {
  return documentTypesFor("Actor", "campaign");
}

//  tiny path getter/setter; client-side mirror of server's setInPath.
export function getInPath(obj: unknown, path: string): unknown {
  const parts = path.split(".");
  let cur: unknown = obj;
  for (const k of parts) {
    if (cur === null || cur === undefined || typeof cur !== "object") return undefined;
    cur = (cur as Record<string, unknown>)[k];
  }
  return cur;
}

const FORBIDDEN_KEYS = new Set(["__proto__", "constructor", "prototype"]);

export function setInPath(obj: unknown, path: string, value: unknown): unknown {
  const parts = path.split(".");
  if (parts.some((k) => FORBIDDEN_KEYS.has(k))) {
    return obj && typeof obj === "object" ? structuredClone(obj) : {};
  }
  const root = obj && typeof obj === "object" ? structuredClone(obj) : {};
  let cur: Record<string, unknown> | unknown[] = root as Record<string, unknown>;
  for (let i = 0; i < parts.length - 1; i++) {
    const key = parts[i]!;
    const nextKey = parts[i + 1]!;
    const child = (cur as any)[key];
    if (child === null || child === undefined || typeof child !== "object") {
      const fresh = /^\d+$/.test(nextKey) ? [] : {};
      (cur as any)[key] = fresh;
    }
    cur = (cur as any)[key];
  }
  (cur as Record<string, unknown>)[parts[parts.length - 1]!] = value;
  return root;
}

export async function fetchDocuments(type: string): Promise<Document[]> {
  const res = await fetch(`/api/documents?type=${encodeURIComponent(type)}`, {
    credentials: "include",
  });
  if (!res.ok) return [];
  const list = (await res.json()) as Document[];
  const next = new Map(documents.value);
  for (const doc of list) next.set(doc.id, doc);
  documents.value = next;
  return list;
}

export async function fetchDocument(id: string): Promise<Document | null> {
  const res = await fetch(`/api/documents/${encodeURIComponent(id)}`, {
    credentials: "include",
  });
  if (res.status === 404) return null;
  if (!res.ok) return null;
  const doc = (await res.json()) as Document;
  upsertDocument(doc);
  return doc;
}

export async function deleteDocument(id: string): Promise<boolean> {
  const res = await fetch(`/api/documents/${encodeURIComponent(id)}`, {
    method: "DELETE",
    credentials: "include",
  });
  if (!res.ok) return false;
  removeDocument(id);
  return true;
}

export interface PatchDocumentOptions {
  //  patch is a record of dot-path → new leaf value.
  patch: Record<string, unknown>;
  // If true, broadcast locally too (default). False to suppress local echo when
  // the originating request already broadcast from the server.
  localEcho?: boolean;
}

export async function patchDocument(id: string, opts: PatchDocumentOptions): Promise<Document | null> {
  const res = await fetch(`/api/documents/${encodeURIComponent(id)}`, {
    method: "PATCH",
    credentials: "include",
    headers: { "content-type": "application/json" },
    body: JSON.stringify(opts.patch),
  });
  if (!res.ok) return null;
  const doc = (await res.json()) as Document;
  if (opts.localEcho !== false) upsertDocument(doc);
  return doc;
}

// Subscribe to the current value of a document. Calls fn whenever the doc changes
// (or the id changes). Returns an unsubscribe function.  signals only,
// no react state — the consumer re-reads signal.value.
export function subscribeDocument<T extends Document = Document>(
  id: string,
  fn: (doc: T | null) => void,
): () => void {
  let last: T | null = null;
  return effect(() => {
    const doc = (documents.value.get(id) as T | undefined) ?? null;
    if (doc === last) return;
    last = doc;
    fn(doc);
  });
}