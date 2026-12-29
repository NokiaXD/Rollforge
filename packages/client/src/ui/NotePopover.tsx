import { useEffect, useRef, useState } from "preact/hooks";
import { isGmRole, type Journal, type SceneNote } from "@rollforge/protocol";
import { LuBookOpen, LuTrash2, LuX } from "react-icons/lu";
import { hexToColorNum } from "../canvas/canvasToolMath";
import { sendIntent } from "../net/socket";
import { currentUser } from "../state/auth";
import {
  DRAWING_PALETTE,
  NOTE_ICONS,
  activeCanvasTextDraft,
  activeNotePopover,
  drawColor,
  drawGmOnly,
  drawStrokeWidth,
  effectiveIsGM,
  noteDefaultColor,
  noteDefaultGmOnly,
  noteDefaultIcon,
} from "../state/canvasToolbar";
import { listDocumentsByType } from "../state/documents";
import { currentSceneId } from "../state/scene";
import { journalModal } from "../state/ui";

function uid(prefix: string): string {
  return `${prefix}-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 7)}`;
}

export function NotePopover() {
  const noteState = activeNotePopover.value;
  const textDraftState = activeCanvasTextDraft.value;

  return (
    <>
      {noteState && <NotePopoverCard state={noteState} />}
      {textDraftState && <CanvasTextDraftInput state={textDraftState} />}
    </>
  );
}

function NotePopoverCard({
  state,
}: {
  state: NonNullable<typeof activeNotePopover.value>;
}) {
  const isGM = isGmRole(currentUser.value?.role) && effectiveIsGM.value;
  const existing = state.mode === "edit" ? state.note : null;

  const [text, setText] = useState(existing?.text ?? "");
  const [journalId, setJournalId] = useState(existing?.journalId ?? "");
  const [icon, setIcon] = useState(existing?.icon ?? noteDefaultIcon.value);
  const [color, setColor] = useState(existing?.color ?? noteDefaultColor.value);
  const [hidden, setHidden] = useState(existing?.hidden ?? (isGM && noteDefaultGmOnly.value));
  const cardRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    setText(existing?.text ?? "");
    setJournalId(existing?.journalId ?? "");
    setIcon(existing?.icon ?? noteDefaultIcon.value);
    setColor(existing?.color ?? noteDefaultColor.value);
    setHidden(existing?.hidden ?? (isGM && noteDefaultGmOnly.value));
    window.setTimeout(() => inputRef.current?.focus(), 10);
  }, [state]);

  useEffect(() => {
    const onDown = (e: MouseEvent) => {
      if (cardRef.current && !cardRef.current.contains(e.target as Node)) {
        activeNotePopover.value = null;
      }
    };
    window.addEventListener("mousedown", onDown, true);
    return () => window.removeEventListener("mousedown", onDown, true);
  }, []);

  const journals = listDocumentsByType<Journal>("Journal");
  const vw = typeof window !== "undefined" ? window.innerWidth : 1200;
  const vh = typeof window !== "undefined" ? window.innerHeight : 800;
  const left = Math.max(12, Math.min(vw - 292, Math.round(state.screenX - 140)));
  const top = Math.max(64, Math.min(vh - 300, Math.round(state.screenY + 14)));

  const handleSave = () => {
    const cleanText = text.trim();
    const matchedJournal = journalId ? journals.find((j) => j.id === journalId) : undefined;
    if (!cleanText && !matchedJournal) {
      activeNotePopover.value = null;
      return;
    }

    const item: SceneNote = {
      id: existing ? existing.id : uid("note"),
      x: existing ? existing.x : state.mode === "create" ? state.worldX : 0,
      y: existing ? existing.y : state.mode === "create" ? state.worldY : 0,
      text: cleanText || matchedJournal?.name || "",
      ...(matchedJournal ? { journalId: matchedJournal.id } : {}),
      icon: icon || (matchedJournal ? "J" : "N"),
      color,
      ...(isGM && hidden ? { hidden: true } : {}),
    };

    sendIntent({
      type: existing ? "UpdateSceneAnnotation" : "AddSceneAnnotation",
      sceneId: currentSceneId.value,
      target: "notes",
      item,
    });
    activeNotePopover.value = null;
  };

  const handleDelete = () => {
    if (!existing) return;
    sendIntent({
      type: "RemoveSceneAnnotation",
      sceneId: currentSceneId.value,
      target: "notes",
      itemId: existing.id,
    });
    activeNotePopover.value = null;
  };

  return (
    <div
      ref={cardRef}
      style={{ left: `${left}px`, top: `${top}px` }}
      class="rf-island-strong pointer-events-auto fixed z-40 w-[280px] rounded-[var(--rf-r-lg)] p-3 text-xs text-[var(--rf-on-surface)] space-y-2.5"
    >
      <div class="flex items-center justify-between">
        <span class="rf-display-title font-bold text-[12px]">
          {existing ? "Editar pin de mapa" : "Nuevo pin de mapa"}
        </span>
        <button
          type="button"
          onClick={() => (activeNotePopover.value = null)}
          class="rf-icon-btn grid h-6 w-6 place-items-center cursor-pointer"
        >
          <LuX className="h-3.5 w-3.5" aria-hidden="true" />
        </button>
      </div>

      <input
        ref={inputRef}
        type="text"
        value={text}
        placeholder="Etiqueta o nota rápida…"
        onInput={(e) => setText(e.currentTarget.value)}
        onKeyDown={(e) => {
          if (e.key === "Enter") {
            e.preventDefault();
            handleSave();
          } else if (e.key === "Escape") {
            e.preventDefault();
            activeNotePopover.value = null;
          }
        }}
        class="w-full rounded-[var(--rf-r-md)] border border-[var(--rf-outline-variant)] bg-[var(--rf-surface-low)] px-2.5 py-1.5 text-xs text-[var(--rf-on-surface)] outline-none focus:border-[var(--rf-primary)]"
      />

      {journals.length > 0 && (
        <label class="flex flex-col gap-1">
          <span class="text-[10px] font-bold uppercase tracking-wide text-[var(--rf-on-surface-variant)]">
            Diario vinculado (opcional)
          </span>
          <select
            value={journalId}
            onChange={(e) => {
              const nextId = e.currentTarget.value;
              setJournalId(nextId);
              if (nextId && icon === "N") setIcon("J");
            }}
            class="custom-select w-full rounded-[var(--rf-r-md)] border border-[var(--rf-outline-variant)] bg-[var(--rf-surface-low)] px-2 py-1.5 text-xs text-[var(--rf-on-surface)] outline-none focus:border-[var(--rf-primary)]"
          >
            <option value="">— Sin diario vinculado —</option>
            {journals.map((j) => (
              <option key={j.id} value={j.id}>
                {j.name || j.id}
              </option>
            ))}
          </select>
        </label>
      )}

      {/* Icon & color pickers */}
      <div class="flex items-center justify-between gap-2">
        <div class="flex items-center gap-1">
          {NOTE_ICONS.map((ic) => (
            <button
              key={ic}
              type="button"
              onClick={() => setIcon(ic)}
              class={`grid h-6 w-6 place-items-center rounded-[var(--rf-r-sm)] text-[11px] font-bold cursor-pointer ${
                icon === ic
                  ? "bg-[var(--rf-primary-container)] text-[var(--rf-on-primary-container)] ring-1 ring-[var(--rf-primary)]"
                  : "bg-[var(--rf-surface-low)] text-[var(--rf-on-surface-variant)] hover:text-[var(--rf-on-surface)]"
              }`}
            >
              {ic}
            </button>
          ))}
        </div>
      </div>

      <div class="flex items-center justify-between gap-2">
        <div class="flex items-center gap-1.5">
          {DRAWING_PALETTE.slice(0, 6).map((sw) => (
            <button
              key={sw.value}
              type="button"
              title={sw.label}
              onClick={() => setColor(sw.value)}
              style={{ backgroundColor: sw.value }}
              class={`h-5 w-5 rounded-full border-2 transition-transform cursor-pointer ${
                color.toLowerCase() === sw.value.toLowerCase()
                  ? "scale-110 border-white"
                  : "border-black/40"
              }`}
            />
          ))}
        </div>
        {isGM && (
          <label class="flex items-center gap-1.5 text-[11px] font-semibold text-[var(--rf-on-surface-variant)] cursor-pointer">
            <input
              type="checkbox"
              checked={hidden}
              onChange={(e) => setHidden(e.currentTarget.checked)}
              class="accent-[var(--rf-primary)]"
            />
            <span>Solo GM</span>
          </label>
        )}
      </div>

      <div class="flex items-center justify-between gap-1.5 pt-1">
        <div class="flex items-center gap-1">
          {existing && (
            <button
              type="button"
              title="Eliminar pin"
              onClick={handleDelete}
              class="grid h-7 w-7 place-items-center rounded-[var(--rf-r-pill)] text-[var(--rf-error)] hover:bg-[var(--rf-error-container)]/40 cursor-pointer"
            >
              <LuTrash2 className="h-3.5 w-3.5" aria-hidden="true" />
            </button>
          )}
          {existing?.journalId && (
            <button
              type="button"
              title="Abrir diario"
              onClick={() => {
                journalModal.value = { mode: "view", journalId: existing.journalId! };
                activeNotePopover.value = null;
              }}
              class="flex h-7 items-center gap-1 rounded-[var(--rf-r-pill)] bg-[var(--rf-surface-low)] px-2.5 text-[11px] font-bold hover:bg-[var(--rf-surface-high)] cursor-pointer"
            >
              <LuBookOpen className="h-3.5 w-3.5" aria-hidden="true" />
              <span>Abrir</span>
            </button>
          )}
        </div>

        <div class="flex items-center gap-1.5">
          <button
            type="button"
            onClick={() => (activeNotePopover.value = null)}
            class="h-7 rounded-[var(--rf-r-pill)] bg-[var(--rf-surface-low)] px-3 text-[11px] font-semibold hover:bg-[var(--rf-surface-high)] cursor-pointer"
          >
            Cancelar
          </button>
          <button
            type="button"
            onClick={handleSave}
            class="h-7 rounded-[var(--rf-r-pill)] bg-[var(--rf-primary)] px-3 text-[11px] font-bold text-[var(--rf-on-primary)] hover:brightness-105 cursor-pointer"
          >
            Guardar
          </button>
        </div>
      </div>
    </div>
  );
}

function CanvasTextDraftInput({
  state,
}: {
  state: NonNullable<typeof activeCanvasTextDraft.value>;
}) {
  const [draft, setDraft] = useState("");
  const inputRef = useRef<HTMLInputElement>(null);
  const committedRef = useRef(false);

  useEffect(() => {
    committedRef.current = false;
    setDraft("");
    window.setTimeout(() => inputRef.current?.focus(), 10);
  }, [state]);

  const commit = (text: string) => {
    if (committedRef.current) return;
    committedRef.current = true;
    activeCanvasTextDraft.value = null;
    const clean = text.trim();
    if (!clean) return;
    const isGM = effectiveIsGM.value;
    sendIntent({
      type: "AddSceneAnnotation",
      sceneId: currentSceneId.value,
      target: "drawings",
      item: {
        id: uid("draw-txt"),
        kind: "text",
        x: state.worldX,
        y: state.worldY,
        text: clean.slice(0, 120),
        color: hexToColorNum(drawColor.value, 0xf59e0b),
        fontSize: Math.max(14, drawStrokeWidth.value * 5),
        ...(isGM && drawGmOnly.value ? { hidden: true } : {}),
      },
    });
  };

  const vw = typeof window !== "undefined" ? window.innerWidth : 1200;
  const vh = typeof window !== "undefined" ? window.innerHeight : 800;
  const left = Math.max(8, Math.min(vw - 220, Math.round(state.screenX)));
  const top = Math.max(58, Math.min(vh - 60, Math.round(state.screenY - 12)));

  return (
    <input
      ref={inputRef}
      type="text"
      maxLength={120}
      value={draft}
      placeholder="Escribe texto y pulsa Enter…"
      onInput={(e) => setDraft(e.currentTarget.value)}
      onKeyDown={(e) => {
        if (e.key === "Enter") {
          e.preventDefault();
          commit(e.currentTarget.value);
        } else if (e.key === "Escape") {
          e.preventDefault();
          committedRef.current = true;
          activeCanvasTextDraft.value = null;
        }
      }}
      onBlur={(e) => commit(e.currentTarget.value)}
      style={{
        left: `${left}px`,
        top: `${top}px`,
        color: drawColor.value,
      }}
      class="rf-island-strong pointer-events-auto fixed z-40 min-w-[180px] rounded-[var(--rf-r-md)] border border-dashed border-[var(--rf-primary)] px-2.5 py-1 text-sm font-bold outline-none"
    />
  );
}
