import { describe, it, expect } from "vitest";
import { readdirSync, readFileSync, statSync } from "node:fs";
import { join, relative, resolve } from "node:path";

const CLIENT_SRC = resolve(__dirname, "..");

// Existing host files allowed to listen to window keydown directly
// (global dispatcher in App.tsx, modal Escape handlers, etc.).
// New shortcuts must register through clientKeybindings.ts instead.
const ALLOWED_KEYDOWN_FILES = new Set([
  "ui/App.tsx",
  "canvas/sceneRenderer.ts",
  "canvas/tilesRenderer.ts",
  "canvas/canvasTools.ts",
  "ui/CanvasToolbar.tsx",
  "ui/layout/TopBar.tsx",
  "ui/ContextMenu.tsx",
  "ui/FolderDeleteModal.tsx",
  "ui/FolderFormModal.tsx",
  "ui/JournalModal.tsx",
  "ui/JournalShareModal.tsx",
  "ui/MacroHotbar.tsx",
  "ui/RollTableModal.tsx",
  "ui/SceneFormModal.tsx",
  "ui/SettingsModal.tsx",
  "ui/ShownJournalModal.tsx",
]);

function walkFiles(dir: string): string[] {
  const out: string[] = [];
  for (const entry of readdirSync(dir)) {
    const full = join(dir, entry);
    if (statSync(full).isDirectory()) {
      out.push(...walkFiles(full));
    } else if (/\.(ts|tsx)$/.test(entry) && !/\.test\.(ts|tsx)$/.test(entry)) {
      out.push(full);
    }
  }
  return out;
}

describe("lint: centralized keybindings", () => {
  it("prevents new files from calling window.addEventListener('keydown') directly", () => {
    const offenders: string[] = [];
    for (const file of walkFiles(CLIENT_SRC)) {
      const rel = relative(CLIENT_SRC, file).replace(/\\/g, "/");
      if (ALLOWED_KEYDOWN_FILES.has(rel)) continue;
      const content = readFileSync(file, "utf8");
      if (content.includes('window.addEventListener("keydown"') || content.includes("window.addEventListener('keydown'")) {
        offenders.push(rel);
      }
    }
    expect(offenders).toEqual([]);
  });
});
