import { useEffect, useState } from "preact/hooks";
import type { Journal } from "@rollforge/protocol";
import { LuEye, LuUsers, LuX } from "react-icons/lu";
import { journalShareModal } from "../state/ui";
import { documents } from "../state/documents";
import { currentUser, users as usersSignal } from "../state/auth";
import { listUsers } from "../net/auth";
import { showJournalRequest } from "../net/socket";
import { addToast } from "../state/toasts";

export function JournalShareModal() {
  const ctx = journalShareModal.value;
  if (!ctx) return null;

  const journal = (documents.value.get(ctx.journalId) as Journal | undefined) ?? null;

  return (
    <div
      class="fixed inset-0 z-50 flex items-center justify-center bg-black/70 p-4 backdrop-blur-xs"
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) journalShareModal.value = null;
      }}
    >
      <JournalShareInner journalId={ctx.journalId} journalName={journal?.name ?? "Diario"} />
    </div>
  );
}

function JournalShareInner({
  journalId,
  journalName,
}: {
  journalId: string;
  journalName: string;
}) {
  const [mode, setMode] = useState<"all" | "selected">("all");
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [loading, setLoading] = useState(true);

  const close = () => {
    journalShareModal.value = null;
  };

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") close();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);

  useEffect(() => {
    let cancelled = false;
    void listUsers().finally(() => {
      if (!cancelled) setLoading(false);
    });
    return () => {
      cancelled = true;
    };
  }, []);

  const me = currentUser.value?.username;
  const players = usersSignal.value.filter((u) => u.username !== me);

  const toggleUser = (username: string) => {
    setSelected((prev) => {
      const next = new Set(prev);
      if (next.has(username)) next.delete(username);
      else next.add(username);
      return next;
    });
  };

  const handleSend = () => {
    if (mode === "all") {
      showJournalRequest(journalId);
      addToast({ text: `"${journalName}" mostrado a todos los jugadores`, kind: "info" });
      close();
      return;
    }
    const targetIds = [...selected];
    if (targetIds.length === 0) return;
    showJournalRequest(journalId, targetIds);
    addToast({
      text: `"${journalName}" mostrado a ${targetIds.length} jugador${targetIds.length === 1 ? "" : "es"}`,
      kind: "info",
    });
    close();
  };

  return (
    <div class="flex w-full max-w-sm flex-col rounded-xl border border-white/15 bg-[#181a1f] text-xs text-[#e7e9ee] shadow-2xl">
      <header class="flex items-center justify-between gap-2 rounded-t-xl border-b border-white/10 bg-[#14171c] px-4 py-3">
        <div class="min-w-0">
          <h2 class="flex items-center gap-1.5 text-sm font-semibold text-white">
            <LuEye className="h-4 w-4 text-accent" aria-hidden="true" />
            Mostrar diario
          </h2>
          <p class="truncate text-[11px] text-muted">{journalName}</p>
        </div>
        <button
          type="button"
          onClick={close}
          class="rounded p-1 text-muted hover:bg-white/10 hover:text-white"
          title="Cerrar (Esc)"
        >
          <LuX className="h-4 w-4" aria-hidden="true" />
        </button>
      </header>

      <div class="space-y-3 p-4">
        <div class="grid grid-cols-2 gap-1.5 rounded-lg border border-white/10 bg-black/30 p-1">
          <button
            type="button"
            onClick={() => setMode("all")}
            class={`flex items-center justify-center gap-1 rounded px-2 py-1.5 text-[11px] font-medium transition-colors ${
              mode === "all" ? "bg-accent text-white" : "text-muted hover:text-white"
            }`}
          >
            <LuUsers className="h-3.5 w-3.5" aria-hidden="true" />
            Todos
          </button>
          <button
            type="button"
            onClick={() => setMode("selected")}
            class={`rounded px-2 py-1.5 text-[11px] font-medium transition-colors ${
              mode === "selected" ? "bg-accent text-white" : "text-muted hover:text-white"
            }`}
          >
            Específicos
          </button>
        </div>

        {mode === "selected" && (
          <div class="max-h-48 space-y-1 overflow-y-auto rounded-lg border border-white/10 bg-black/25 p-2">
            {loading ? (
              <p class="py-3 text-center text-[11px] text-muted">Cargando jugadores…</p>
            ) : players.length === 0 ? (
              <p class="py-3 text-center text-[11px] text-muted">No hay otros jugadores registrados.</p>
            ) : (
              players.map((u) => {
                const checked = selected.has(u.username);
                return (
                  <label
                    key={u.username}
                    class={`flex cursor-pointer items-center justify-between gap-2 rounded px-2 py-1.5 transition-colors ${
                      checked ? "bg-accent/15 text-white" : "hover:bg-white/5"
                    }`}
                  >
                    <span class="flex items-center gap-2 truncate">
                      <input
                        type="checkbox"
                        checked={checked}
                        onChange={() => toggleUser(u.username)}
                        class="accent-accent"
                      />
                      <span class="truncate font-medium">{u.username}</span>
                    </span>
                    <span class="text-[10px] text-muted">{u.role}</span>
                  </label>
                );
              })
            )}
          </div>
        )}
      </div>

      <footer class="flex justify-end gap-2 rounded-b-xl border-t border-white/10 bg-[#14171c] px-4 py-2.5">
        <button
          type="button"
          onClick={close}
          class="rounded border border-white/15 px-3 py-1.5 text-xs hover:bg-white/10"
        >
          Cancelar
        </button>
        <button
          type="button"
          disabled={mode === "selected" && selected.size === 0}
          onClick={handleSend}
          class="inline-flex items-center gap-1 rounded bg-accent px-3.5 py-1.5 text-xs font-semibold text-white hover:opacity-90 disabled:opacity-50"
        >
          <LuEye className="h-3.5 w-3.5" aria-hidden="true" />
          Mostrar
        </button>
      </footer>
    </div>
  );
}
