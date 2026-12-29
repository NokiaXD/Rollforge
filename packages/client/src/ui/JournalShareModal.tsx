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
      class="fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-4 backdrop-blur-sm"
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
    <div class="rf-modal-surface flex w-full max-w-sm flex-col overflow-hidden text-xs text-[var(--rf-on-surface)]">
      <div class="rf-stripe-top" />
      <header class="flex items-center justify-between gap-2 border-b border-[var(--rf-outline-variant)] bg-[var(--rf-surface-low)] px-5 py-3.5">
        <div class="min-w-0">
          <h2 class="rf-display-title flex items-center gap-2 text-sm font-bold text-[var(--rf-on-surface)]">
            <LuEye className="h-4 w-4 text-[var(--rf-primary)]" aria-hidden="true" />
            Mostrar diario
          </h2>
          <p class="truncate text-[11px] text-[var(--rf-on-surface-variant)]">{journalName}</p>
        </div>
        <button
          type="button"
          onClick={close}
          class="rf-icon-btn grid h-7 w-7 place-items-center cursor-pointer"
          title="Cerrar (Esc)"
        >
          <LuX className="h-4 w-4" aria-hidden="true" />
        </button>
      </header>

      <div class="space-y-3 p-5">
        <div class="grid grid-cols-2 gap-1 rounded-[var(--rf-r-pill)] bg-[var(--rf-surface-low)] p-1">
          <button
            type="button"
            onClick={() => setMode("all")}
            class={`flex items-center justify-center gap-1.5 rounded-[var(--rf-r-pill)] px-3 py-1.5 text-[11px] font-bold transition-colors cursor-pointer ${
              mode === "all"
                ? "bg-[var(--rf-primary-container)] text-[var(--rf-on-primary-container)]"
                : "text-[var(--rf-on-surface-variant)] hover:text-[var(--rf-on-surface)]"
            }`}
          >
            <LuUsers className="h-3.5 w-3.5" aria-hidden="true" />
            Todos
          </button>
          <button
            type="button"
            onClick={() => setMode("selected")}
            class={`rounded-[var(--rf-r-pill)] px-3 py-1.5 text-[11px] font-bold transition-colors cursor-pointer ${
              mode === "selected"
                ? "bg-[var(--rf-primary-container)] text-[var(--rf-on-primary-container)]"
                : "text-[var(--rf-on-surface-variant)] hover:text-[var(--rf-on-surface)]"
            }`}
          >
            Específicos
          </button>
        </div>

        {mode === "selected" && (
          <div class="custom-scroll max-h-48 space-y-1 overflow-y-auto rounded-[var(--rf-r-md)] border border-[var(--rf-outline-variant)] bg-[var(--rf-surface-low)] p-2">
            {loading ? (
              <p class="py-3 text-center text-[11px] text-[var(--rf-on-surface-variant)]">
                Cargando jugadores…
              </p>
            ) : players.length === 0 ? (
              <p class="py-3 text-center text-[11px] text-[var(--rf-on-surface-variant)]">
                No hay otros jugadores registrados.
              </p>
            ) : (
              players.map((u) => {
                const checked = selected.has(u.username);
                return (
                  <label
                    key={u.username}
                    class={`flex cursor-pointer items-center justify-between gap-2 rounded-[var(--rf-r-sm)] px-2.5 py-1.5 transition-colors ${
                      checked
                        ? "bg-[var(--rf-primary-container)] text-[var(--rf-on-primary-container)]"
                        : "hover:bg-[var(--rf-surface-high)]"
                    }`}
                  >
                    <span class="flex items-center gap-2 truncate">
                      <input
                        type="checkbox"
                        checked={checked}
                        onChange={() => toggleUser(u.username)}
                        class="accent-[var(--rf-primary)]"
                      />
                      <span class="truncate font-semibold">{u.username}</span>
                    </span>
                    <span class="text-[10px] opacity-75">{u.role}</span>
                  </label>
                );
              })
            )}
          </div>
        )}
      </div>

      <footer class="flex justify-end gap-2 border-t border-[var(--rf-outline-variant)] bg-[var(--rf-surface-low)] px-5 py-3">
        <button
          type="button"
          onClick={close}
          class="rounded-[var(--rf-r-pill)] bg-[var(--rf-surface-high)] px-4 py-1.5 text-xs font-semibold text-[var(--rf-on-surface)] transition-colors hover:bg-[var(--rf-surface-highest)] cursor-pointer"
        >
          Cancelar
        </button>
        <button
          type="button"
          disabled={mode === "selected" && selected.size === 0}
          onClick={handleSend}
          class="inline-flex items-center gap-1.5 rounded-[var(--rf-r-pill)] bg-[var(--rf-primary)] px-4 py-1.5 text-xs font-bold text-[var(--rf-on-primary)] transition-all hover:brightness-105 cursor-pointer disabled:opacity-50"
        >
          <LuEye className="h-3.5 w-3.5" aria-hidden="true" />
          Mostrar
        </button>
      </footer>
    </div>
  );
}
