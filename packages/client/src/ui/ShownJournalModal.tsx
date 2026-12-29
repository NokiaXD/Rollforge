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
      class="fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-4 backdrop-blur-sm"
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) shownJournal.value = null;
      }}
    >
      <div class="rf-modal-surface flex max-h-[88vh] w-full max-w-2xl flex-col overflow-hidden text-xs text-[var(--rf-on-surface)]">
        <div class="rf-stripe-top" />
        <header class="flex items-center justify-between border-b border-[var(--rf-outline-variant)] bg-[var(--rf-surface-low)] px-5 py-3.5">
          <div>
            <h2 class="rf-display-title text-sm font-bold text-[var(--rf-on-surface)]">{j.name}</h2>
            <p class="text-[10.5px] text-[var(--rf-on-surface-variant)]">Mostrado por {j.shownBy}</p>
          </div>
          <button
            type="button"
            onClick={() => {
              shownJournal.value = null;
            }}
            class="rf-icon-btn grid h-7 w-7 place-items-center cursor-pointer"
            title="Cerrar (Esc)"
          >
            <LuX className="h-4 w-4" aria-hidden="true" />
          </button>
        </header>
        <div class="custom-scroll flex-1 overflow-y-auto p-6 space-y-4">
          {j.img && (
            <button
              type="button"
              onClick={() => setZoomed(!zoomed)}
              class="block w-full overflow-hidden rounded-[var(--rf-r-md)] bg-[var(--rf-surface-low)] border border-[var(--rf-outline-variant)] cursor-zoom-in"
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
              class="text-sm leading-relaxed text-[var(--rf-on-surface)]"
              dangerouslySetInnerHTML={{ __html: renderJournalContent(j.content) }}
            />
          )}
        </div>
      </div>
    </div>
  );
}
