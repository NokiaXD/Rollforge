import { useState } from "preact/hooks";
import type { RollActorRef, RollMode } from "@rollforge/protocol";
import { LuDices, LuMinus, LuPlus, LuRotateCcw } from "react-icons/lu";
import { DICE_FACES, buildDiceFormula, type DieFace } from "../canvas/canvasToolMath";
import { sendChatMessage } from "../net/socket";
import { listMyTokens } from "../state/canvasToolbar";
import { documents } from "../state/documents";
import {
  cleanMapMode,
  isMobileViewport,
  isRightSidebarEffectiveOpen,
  toggleRightSidebar,
} from "../state/layout";
import { selectedTokenIds, tokens } from "../state/scene";
import { addToast } from "../state/toasts";

const ROLL_MODES: ReadonlyArray<{ id: RollMode; label: string; title: string }> = [
  { id: "public", label: "Público", title: "Visible para toda la mesa" },
  { id: "gm", label: "GM", title: "Solo tú y el GM ven el resultado" },
  { id: "blind", label: "Ciego", title: "Solo el GM ve el resultado" },
  { id: "self", label: "Propio", title: "Solo tú ves el resultado" },
];

function resolveActiveRollActor(): { ref: RollActorRef | undefined; label: string | null } {
  const selId = selectedTokenIds.value.values().next().value;
  const candidate = (selId ? tokens.value.get(selId) : undefined) ?? listMyTokens()[0];
  if (!candidate?.actorId) return { ref: undefined, label: null };
  const doc = documents.value.get(candidate.actorId);
  if (!doc) return { ref: undefined, label: null };
  return {
    ref: { type: "character", characterId: doc.id },
    label: doc.name || candidate.name || doc.id,
  };
}

export function QuickDicePopover({ onClose }: { onClose: () => void }) {
  const [counts, setCounts] = useState<Partial<Record<DieFace, number>>>({});
  const [modifier, setModifier] = useState(0);
  const [rollMode, setRollMode] = useState<RollMode>("public");

  const formula = buildDiceFormula(counts, modifier);
  const { ref: actorRef, label: actorLabel } = resolveActiveRollActor();

  const adjustDie = (face: DieFace, delta: number) => {
    setCounts((prev) => {
      const nextVal = Math.max(0, Math.min(30, (prev[face] ?? 0) + delta));
      const copy = { ...prev };
      if (nextVal === 0) {
        delete copy[face];
      } else {
        copy[face] = nextVal;
      }
      return copy;
    });
  };

  const executeRoll = (expr: string) => {
    if (!expr) return;
    sendChatMessage(`/roll ${expr}`, actorRef, rollMode);
    if (isMobileViewport.value) {
      addToast({ text: `Tirando ${expr}…`, kind: "info" });
    } else if (!isRightSidebarEffectiveOpen.value || cleanMapMode.value) {
      cleanMapMode.value = false;
      if (!isRightSidebarEffectiveOpen.value) toggleRightSidebar();
    }
    onClose();
  };

  return (
    <div class="rf-island-strong pointer-events-auto w-72 rounded-[var(--rf-r-lg)] p-3 text-xs text-[var(--rf-on-surface)] space-y-2.5">
      <div class="flex items-center justify-between gap-2">
        <span class="rf-display-title flex items-center gap-1.5 font-bold text-[12px]">
          <LuDices className="h-4 w-4 text-[var(--rf-primary)]" aria-hidden="true" />
          <span>Dados rápidos</span>
        </span>
        {actorLabel && (
          <span
            title={`Tirando como ${actorLabel}`}
            class="max-w-[130px] truncate rounded-[var(--rf-r-pill)] bg-[var(--rf-secondary-container)] px-2 py-0.5 text-[10px] font-bold text-[var(--rf-on-secondary-container)]"
          >
            {actorLabel}
          </span>
        )}
      </div>

      {/* Dice grid: left-click +1, right-click -1 */}
      <div class="grid grid-cols-4 gap-1.5">
        {DICE_FACES.map((face) => {
          const count = counts[face] ?? 0;
          return (
            <button
              key={face}
              type="button"
              title={`Clic izq: +1d${face} · Clic der: -1d${face}`}
              onClick={() => adjustDie(face, 1)}
              onContextMenu={(e) => {
                e.preventDefault();
                adjustDie(face, -1);
              }}
              class={`relative flex h-9 items-center justify-center rounded-[var(--rf-r-md)] font-mono text-xs font-extrabold transition-all cursor-pointer select-none ${
                count > 0
                  ? "bg-[var(--rf-primary-container)] text-[var(--rf-on-primary-container)] ring-1 ring-[var(--rf-primary)]"
                  : "bg-[var(--rf-surface-low)] text-[var(--rf-on-surface)] hover:bg-[var(--rf-surface-high)]"
              }`}
            >
              <span>d{face}</span>
              {count > 0 && (
                <span class="absolute -right-1 -top-1 grid h-4 min-w-4 place-items-center rounded-[var(--rf-r-pill)] bg-[var(--rf-primary)] px-1 text-[9.5px] font-bold text-[var(--rf-on-primary)]">
                  {count}
                </span>
              )}
            </button>
          );
        })}
        <button
          type="button"
          title="Limpiar selección"
          onClick={() => {
            setCounts({});
            setModifier(0);
          }}
          disabled={!formula && modifier === 0}
          class="flex h-9 items-center justify-center rounded-[var(--rf-r-md)] bg-[var(--rf-surface-low)] text-[var(--rf-on-surface-variant)] hover:bg-[var(--rf-surface-high)] hover:text-[var(--rf-on-surface)] disabled:opacity-35 cursor-pointer"
        >
          <LuRotateCcw className="h-3.5 w-3.5" aria-hidden="true" />
        </button>
      </div>

      {/* Modifier stepper */}
      <div class="flex items-center justify-between rounded-[var(--rf-r-pill)] bg-[var(--rf-surface-low)] px-2.5 py-1">
        <span class="text-[11px] font-semibold text-[var(--rf-on-surface-variant)]">
          Modificador
        </span>
        <div class="flex items-center gap-1.5">
          <button
            type="button"
            onClick={() => setModifier((m) => m - 1)}
            class="grid h-6 w-6 place-items-center rounded-[var(--rf-r-pill)] bg-[var(--rf-surface-high)] hover:bg-[var(--rf-surface-highest)] cursor-pointer"
          >
            <LuMinus className="h-3 w-3" aria-hidden="true" />
          </button>
          <span class="w-9 text-center font-mono text-xs font-bold tabular-nums">
            {modifier > 0 ? `+${modifier}` : modifier}
          </span>
          <button
            type="button"
            onClick={() => setModifier((m) => m + 1)}
            class="grid h-6 w-6 place-items-center rounded-[var(--rf-r-pill)] bg-[var(--rf-surface-high)] hover:bg-[var(--rf-surface-highest)] cursor-pointer"
          >
            <LuPlus className="h-3 w-3" aria-hidden="true" />
          </button>
        </div>
      </div>

      {/* Roll mode selector */}
      <div class="grid grid-cols-4 gap-1 rounded-[var(--rf-r-pill)] bg-[var(--rf-surface-low)] p-0.5">
        {ROLL_MODES.map((m) => (
          <button
            key={m.id}
            type="button"
            title={m.title}
            onClick={() => setRollMode(m.id)}
            class={`rounded-[var(--rf-r-pill)] py-1 text-[10.5px] font-bold transition-colors cursor-pointer ${
              rollMode === m.id
                ? "bg-[var(--rf-secondary-container)] text-[var(--rf-on-secondary-container)]"
                : "text-[var(--rf-on-surface-variant)] hover:text-[var(--rf-on-surface)]"
            }`}
          >
            {m.label}
          </button>
        ))}
      </div>

      {/* Action buttons */}
      <div class="flex items-center gap-1.5">
        <button
          type="button"
          onClick={() =>
            executeRoll(
              formula ||
                (modifier > 0 ? `1d20 + ${modifier}` : modifier < 0 ? `1d20 - ${Math.abs(modifier)}` : "1d20"),
            )
          }
          class="flex h-9 flex-1 items-center justify-center gap-1.5 rounded-[var(--rf-r-pill)] bg-[var(--rf-primary)] px-3 text-xs font-bold text-[var(--rf-on-primary)] hover:brightness-105 cursor-pointer"
        >
          <LuDices className="h-4 w-4 shrink-0" aria-hidden="true" />
          <span class="truncate font-mono">
            {formula ? `Tirar ${formula}` : modifier !== 0 ? `1d20 ${modifier > 0 ? `+ ${modifier}` : `- ${Math.abs(modifier)}`}` : "Tirar 1d20"}
          </span>
        </button>
      </div>
    </div>
  );
}
