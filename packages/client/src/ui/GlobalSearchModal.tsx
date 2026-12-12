import { useEffect, useMemo, useRef, useState } from "preact/hooks";
import { globalSearchOpen } from "../state/campaign";
import { documents } from "../state/documents";
import { scenes } from "../state/scenes";
import { openDocument } from "../state/ui";
import { setGmCamera, setActiveSceneAsGM } from "../net/socket";
import { currentUser } from "../state/auth";

interface SearchEntry {
  id: string;
  name: string;
  type: string;
  kind: "scene" | "document";
}

export function GlobalSearchModal() {
  const open = globalSearchOpen.value;
  const [query, setQuery] = useState("");
  const [selectedIdx, setSelectedIdx] = useState(0);
  const inputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (open) {
      setQuery("");
      setSelectedIdx(0);
      setTimeout(() => inputRef.current?.focus(), 0);
    }
  }, [open]);

  const entries = useMemo<SearchEntry[]>(() => {
    const out: SearchEntry[] = [];
    for (const s of scenes.value.values()) {
      out.push({ id: s.id, name: s.name, type: "Escena", kind: "scene" });
    }
    for (const d of documents.value.values()) {
      if (d.type === "Scene" || d.type === "Folder" || d.type === "Token" || d.type === "Combat") continue;
      out.push({ id: d.id, name: d.name, type: d.type, kind: "document" });
    }
    const q = query.trim().toLowerCase();
    if (!q) return out.slice(0, 30);
    return out
      .filter((e) => e.name.toLowerCase().includes(q) || e.type.toLowerCase().includes(q))
      .slice(0, 30);
  }, [query, documents.value, scenes.value]);

  const activate = (entry: SearchEntry) => {
    globalSearchOpen.value = false;
    if (entry.kind === "scene") {
      if (currentUser.value?.role === "GM") {
        setGmCamera(entry.id);
      } else {
        setActiveSceneAsGM(entry.id);
      }
      return;
    }
    openDocument(entry.id);
  };

  if (!open) return null;

  return (
    <div
      class="fixed inset-0 z-50 flex items-start justify-center bg-black/70 pt-20 p-4 backdrop-blur-xs"
      onClick={(e) => {
        if (e.target === e.currentTarget) globalSearchOpen.value = false;
      }}
    >
      <div class="w-full max-w-md rounded-lg border border-white/15 bg-[#181a1f] shadow-2xl overflow-hidden text-xs text-[#e7e9ee]">
        <div class="border-b border-white/10 p-2.5 bg-[#14171c]">
          <input
            ref={inputRef}
            type="text"
            value={query}
            onInput={(e) => {
              setQuery(e.currentTarget.value);
              setSelectedIdx(0);
            }}
            onKeyDown={(e) => {
              if (e.key === "Escape") {
                e.preventDefault();
                globalSearchOpen.value = false;
              } else if (e.key === "ArrowDown") {
                e.preventDefault();
                setSelectedIdx((i) => Math.min(entries.length - 1, i + 1));
              } else if (e.key === "ArrowUp") {
                e.preventDefault();
                setSelectedIdx((i) => Math.max(0, i - 1));
              } else if (e.key === "Enter" && entries[selectedIdx]) {
                e.preventDefault();
                activate(entries[selectedIdx]!);
              }
            }}
            placeholder="Buscar escenas, actores, ítems, diarios, tablas... (Esc para cerrar)"
            class="w-full rounded border border-white/10 bg-black/30 px-3 py-2 text-xs text-white placeholder:text-muted focus:border-accent focus:outline-none"
          />
        </div>
        <div class="max-h-72 overflow-y-auto p-1.5 space-y-0.5">
          {entries.map((entry, idx) => (
            <button
              key={`${entry.kind}:${entry.id}`}
              type="button"
              onClick={() => activate(entry)}
              class={`flex w-full items-center justify-between rounded px-2.5 py-2 text-left transition-colors ${
                idx === selectedIdx ? "bg-accent/25 text-white" : "hover:bg-white/5 text-[#d7dbe4]"
              }`}
            >
              <span class="truncate font-medium">{entry.name}</span>
              <span class="ml-2 shrink-0 rounded bg-white/10 px-1.5 py-0.5 text-[10px] text-muted">
                {entry.type}
              </span>
            </button>
          ))}
          {entries.length === 0 && (
            <p class="py-6 text-center text-muted">Sin resultados para "{query}".</p>
          )}
        </div>
      </div>
    </div>
  );
}
