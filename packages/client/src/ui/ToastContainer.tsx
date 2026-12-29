import { useEffect, useRef, useState } from "preact/hooks";
import { FaComments, FaDiceD20, FaTriangleExclamation } from "react-icons/fa6";
import { LuX } from "react-icons/lu";
import { toasts, removeToast, type ToastItem } from "../state/toasts";

export function ToastContainer() {
  const list = toasts.value;
  if (list.length === 0) return null;

  return (
    <div
      class="pointer-events-none fixed left-1/2 top-[68px] z-[55] flex w-full max-w-md -translate-x-1/2 flex-col items-center gap-1.5 px-3"
      aria-live="polite"
    >
      {list.map((t) => (
        <ToastCard key={t.id} toast={t} />
      ))}
    </div>
  );
}

function ToastCard({ toast }: { toast: ToastItem }) {
  const [isPaused, setIsPaused] = useState(false);
  const timerRef = useRef<number | null>(null);

  useEffect(() => {
    if (isPaused || toast.persistent) return;

    timerRef.current = window.setTimeout(() => {
      removeToast(toast.id);
    }, 3600);

    return () => {
      if (timerRef.current !== null) {
        clearTimeout(timerRef.current);
        timerRef.current = null;
      }
    };
  }, [toast.id, isPaused, toast.persistent]);

  return (
    <div
      onPointerEnter={() => setIsPaused(true)}
      onPointerLeave={() => setIsPaused(false)}
      onClick={() => removeToast(toast.id)}
      class="pointer-events-auto flex max-w-full cursor-pointer select-none items-center gap-2 rounded-[var(--rf-r-pill)] bg-[var(--rf-on-surface)] px-4 py-2 text-xs font-bold text-[var(--rf-surface)] shadow-[var(--rf-elev-island)] transition-transform hover:scale-[1.02]"
    >
      <span class="flex shrink-0 items-center">
        {toast.kind === "chat" ? (
          <FaDiceD20 className="h-3.5 w-3.5 opacity-85" aria-hidden="true" />
        ) : toast.kind === "warn" ? (
          <FaTriangleExclamation className="h-3.5 w-3.5 text-[var(--rf-warning)]" aria-hidden="true" />
        ) : (
          <FaComments className="h-3.5 w-3.5 opacity-85" aria-hidden="true" />
        )}
      </span>
      <span class="truncate">{toast.text}</span>
      <button
        type="button"
        onClick={(e) => {
          e.stopPropagation();
          removeToast(toast.id);
        }}
        class="ml-1 opacity-65 hover:opacity-100 transition-opacity cursor-pointer"
        title="Cerrar"
      >
        <LuX className="h-3.5 w-3.5" aria-hidden="true" />
      </button>
    </div>
  );
}
