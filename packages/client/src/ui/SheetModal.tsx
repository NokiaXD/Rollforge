import { useEffect, useRef } from "preact/hooks";
import {
  openDocuments,
  closeDocument,
  focusDocument,
  openOwnershipModal,
  windowFocusOrder,
} from "../state/ui";
import { currentUser } from "../state/auth";
import { myUserId } from "../state/scene";
import { documents, fetchDocument } from "../state/documents";
import { defaultSheetFor, sheetsFor } from "../extensions/clientSheets";
import { WindowFrame } from "./WindowFrame";
import {
  calculateCascadePosition,
  calculateWindowZIndex,
  getWindowDistanceFromTop,
  nextCascadeStep,
} from "./windowFrameUtils";

export function SheetModal() {
  const ids = openDocuments.value;
  if (ids.length === 0) return null;

  return (
    <>
      {ids.map((id) => (
        <DocumentWindow key={id} id={id} />
      ))}
    </>
  );
}

function DocumentWindow({ id }: { id: string }) {
  const initialPos = useRef(calculateCascadePosition(nextCascadeStep()));
  const distanceFromTop = getWindowDistanceFromTop(windowFocusOrder.value, `doc:${id}`);
  const zIndex = calculateWindowZIndex(distanceFromTop);

  useEffect(() => {
    if (id && !documents.value.has(id)) {
      void fetchDocument(id);
    }
  }, [id]);

  const doc = documents.value.get(id);

  const bringToFront = () => {
    focusDocument(id);
  };

  const handleClose = () => {
    closeDocument(id);
  };

  if (!doc) {
    return (
      <WindowFrame
        title="Cargando documento…"
        subtitle="Documento"
        backdrop="none"
        initialX={initialPos.current.x}
        initialY={initialPos.current.y}
        initialWidth={440}
        zIndex={zIndex}
        closeOnEscape={true}
        onFocus={bringToFront}
        onClose={handleClose}
      >
        <div class="p-6 text-sm text-muted">Cargando documento…</div>
      </WindowFrame>
    );
  }

  const sheet = defaultSheetFor(doc.type) ?? sheetsFor(doc.type)[0] ?? null;
  const Sheet = sheet?.component ?? null;
  const isGM = currentUser.value?.role === "GM";
  const userId = currentUser.value?.id ?? myUserId.value ?? "";
  const parentDoc = doc.parentId ? documents.value.get(doc.parentId) ?? null : null;
  const level = isGM
    ? "OWNER"
    : doc.ownership[userId] ??
      doc.ownership.default ??
      (parentDoc ? parentDoc.ownership[userId] ?? parentDoc.ownership.default : undefined) ??
      "NONE";

  return (
    <WindowFrame
      title={doc.name}
      subtitle={doc.type}
      backdrop="none"
      initialX={initialPos.current.x}
      initialY={initialPos.current.y}
      initialWidth={sheet?.initialWidth ?? 440}
      zIndex={zIndex}
      closeOnEscape={true}
      onFocus={bringToFront}
      onClose={handleClose}
    >
      {isGM && (
        <div class="flex items-center justify-end border-b border-[var(--rf-outline-variant)] bg-[var(--rf-surface-low)] px-3 py-1.5">
          <button
            type="button"
            onClick={() => openOwnershipModal({ kind: "document", documentId: doc.id })}
            class="rounded-[var(--rf-r-pill)] bg-[var(--rf-surface-high)] px-3 py-1 text-[11px] font-semibold text-[var(--rf-on-surface-variant)] hover:bg-[var(--rf-surface-highest)] hover:text-[var(--rf-on-surface)] transition-colors cursor-pointer"
          >
            Permisos
          </button>
        </div>
      )}
      {level === "LIMITED" ? (
        <div class="space-y-2 p-4 text-xs">
          {doc.img && (
            <img src={doc.img} alt={doc.name} class="h-24 w-24 rounded-[var(--rf-r-md)] object-cover" />
          )}
          <p class="font-bold text-[var(--rf-on-surface)]">{doc.name}</p>
          <p class="text-[var(--rf-on-surface-variant)]">
            Vista limitada: no tienes permiso para ver la ficha completa de este documento.
          </p>
        </div>
      ) : (
        <>
          {level === "OBSERVER" && (
            <div class="border-b border-amber-500/30 bg-amber-500/10 px-3 py-1 text-[11px] text-amber-200">
              Modo solo lectura (Observer)
            </div>
          )}
          {Sheet ? (
            <Sheet documentId={id} />
          ) : (
            <div class="p-4 text-xs text-muted">
              Sin ficha registrada para el tipo <span class="font-mono">{doc.type}</span>.
              <ul class="mt-2 list-disc pl-4 text-[11px] text-muted/70">
                <li>
                  id: <span class="font-mono">{doc.id}</span>
                </li>
                <li>
                  _rev: <span class="font-mono">{doc._rev}</span>
                </li>
              </ul>
              <pre class="mt-3 max-h-40 overflow-auto rounded bg-black/30 p-2 text-[10px] font-mono text-muted">
                {JSON.stringify(doc.system, null, 2)}
              </pre>
            </div>
          )}
        </>
      )}
    </WindowFrame>
  );
}