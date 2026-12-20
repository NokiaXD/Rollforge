import { useEffect, useState } from "preact/hooks";
import { LuX } from "react-icons/lu";
import { shownJournal } from "../state/campaign";
import { renderJournalContent } from "./views/journalContent";

export function ShownJournalModal() {
  const j = shownJournal.value;
  const [zoomed, setZoomed] = useState(false);

  useEffect(() => {
    setZoomed(false);
    if (!j) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        if (zoomed) setZoomed(false);
        else shownJournal.value = null;
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [j, zoomed]);

  if (!j) return null;

  return (
    <div
      class="fixed inset-0 z-50 flex items-center justify-center bg-black/75 p-4 backdrop-blur-xs"
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) shownJournal.value = null;
      }}
    >
      <div class="flex max-h-[88vh] w-full max-w-2xl flex-col rounded-xl border border-white/15 bg-[#181a1f] shadow-2xl text-xs text-[#e7e9ee]">
        <header class="flex items-center justify-between border-b border-white/10 px-5 py-3 bg-[#14171c] rounded-t-xl">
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
        <div class="custom-scroll flex-1 overflow-y-auto p-5 space-y-4">
          {j.img && (
            <button
              type="button"
              onClick={() => setZoomed(!zoomed)}
              class="block w-full overflow-hidden rounded-lg border border-white/10 bg-black/40 cursor-zoom-in"
              title={zoomed ? "Reducir imagen" : "Ampliar imagen"}
            >
              <img
                src={j.img}
                alt={j.name}
                class={`w-full object-contain transition-all ${zoomed ? "max-h-[75vh]" : "max-h-80"}`}
              />
            </button>
          )}
          {j.content && (
            <div
              class="text-sm leading-relaxed text-[#e7e9ee]"
              dangerouslySetInnerHTML={{ __html: renderJournalContent(j.content) }}
            />
          )}
        </div>
      </div>
    </div>
  );
}
