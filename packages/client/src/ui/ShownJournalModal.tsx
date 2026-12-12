import { useEffect } from "preact/hooks";
import { LuX } from "react-icons/lu";
import { shownJournal } from "../state/campaign";
import { sanitizeChatHtml } from "./views/sanitizeChatHtml";

export function ShownJournalModal() {
  const j = shownJournal.value;

  useEffect(() => {
    if (!j) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") shownJournal.value = null;
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [j]);

  if (!j) return null;

  return (
    <div class="fixed inset-0 z-50 flex items-center justify-center bg-black/75 p-4 backdrop-blur-xs">
      <div class="flex max-h-[85vh] w-full max-w-xl flex-col rounded-lg border border-white/15 bg-[#181a1f] shadow-2xl text-xs text-[#e7e9ee]">
        <header class="flex items-center justify-between border-b border-white/10 px-5 py-3 bg-[#14171c] rounded-t-lg">
          <div>
            <h2 class="text-sm font-semibold text-white">{j.name}</h2>
            <p class="text-[10px] text-muted">Mostrado por {j.shownBy}</p>
          </div>
          <button
            type="button"
            onClick={() => {
              shownJournal.value = null;
            }}
            class="rounded p-1 text-muted hover:bg-white/10 hover:text-white"
            title="Cerrar (Esc)"
          >
            <LuX className="h-4 w-4" aria-hidden="true" />
          </button>
        </header>
        <div class="flex-1 overflow-y-auto p-5 space-y-4">
          {j.img && (
            <img
              src={j.img}
              alt={j.name}
              class="max-h-80 w-full rounded object-contain bg-black/40"
            />
          )}
          {j.content && (
            <div
              class="text-sm leading-relaxed text-[#e7e9ee] whitespace-pre-wrap"
              dangerouslySetInnerHTML={{ __html: sanitizeChatHtml(j.content) }}
            />
          )}
        </div>
      </div>
    </div>
  );
}
