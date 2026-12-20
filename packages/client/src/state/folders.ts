import { signal } from "@preact/signals";
import type { Document, Folder } from "@rollforge/protocol";
import { createFolderRequest } from "../net/socket";

export const folders = signal<Map<string, Folder>>(new Map());

//  "Nueva carpeta (n)" con el primer n libre; renombrar después desde el menú contextual.
export function createFolder(scope = "Scene", parent: string | null = null): void {
  const taken = new Set([...folders.value.values()].map((f) => f.name));
  for (let i = 1; ; i++) {
    const name = `Nueva carpeta (${i})`;
    if (!taken.has(name)) {
      createFolderRequest(crypto.randomUUID(), name, scope, parent);
      return;
    }
  }
}

export function upsertFolder(folder: Folder): void {
  const next = new Map(folders.value);
  next.set(folder.id, folder);
  folders.value = next;
}

export function removeFolder(folderId: string): void {
  if (!folders.value.has(folderId)) return;
  const next = new Map(folders.value);
  next.delete(folderId);
  folders.value = next;
}

export interface FolderTreeNode<T extends Document = Document> {
  folder: Folder;
  children: FolderTreeNode<T>[];
  docs: T[];
  totalCount: number;
}

/**
 * Organizes documents into a nested tree of folders for a given scope.
 * Documents without a valid folder in that scope are returned in `unfiled`.
 */
export function buildFolderTree<T extends Document>(
  allFolders: Iterable<Folder>,
  docs: readonly T[],
  scope: string,
): { roots: FolderTreeNode<T>[]; unfiled: T[] } {
  const scopedFolders = [...allFolders]
    .filter((f) => f.system?.scope === scope)
    .sort((a, b) => a.name.localeCompare(b.name));

  const nodeMap = new Map<string, FolderTreeNode<T>>();
  for (const folder of scopedFolders) {
    nodeMap.set(folder.id, { folder, children: [], docs: [], totalCount: 0 });
  }

  const unfiled: T[] = [];
  for (const doc of docs) {
    const sys = doc.system as { folder?: unknown } | undefined;
    const folderId = typeof sys?.folder === "string" ? sys.folder : null;
    const node = folderId ? nodeMap.get(folderId) : undefined;
    if (node) node.docs.push(doc);
    else unfiled.push(doc);
  }

  const roots: FolderTreeNode<T>[] = [];
  for (const node of nodeMap.values()) {
    const parentId = node.folder.system?.parent ?? null;
    const parentNode = parentId && parentId !== node.folder.id ? nodeMap.get(parentId) : undefined;
    if (parentNode) parentNode.children.push(node);
    else roots.push(node);
  }

  const countSubtree = (node: FolderTreeNode<T>, visiting: Set<string>): number => {
    if (visiting.has(node.folder.id)) return node.docs.length;
    visiting.add(node.folder.id);
    let total = node.docs.length;
    for (const child of node.children) {
      total += countSubtree(child, visiting);
    }
    visiting.delete(node.folder.id);
    node.totalCount = total;
    return total;
  };

  for (const root of roots) countSubtree(root, new Set());
  return { roots, unfiled };
}