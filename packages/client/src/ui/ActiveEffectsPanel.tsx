import { useEffect, useState } from "preact/hooks";
import type { ActiveEffect, ActiveEffectChangeMode } from "@rollforge/protocol";
import { LuPlus, LuTrash2 } from "react-icons/lu";
import { listDocumentChildren } from "../state/documents";
import {
  httpDeleteDocument,
  httpFetchChildren,
  httpPatchDocument,
  httpPostDocument,
} from "../extensions/documentTransport";
import { addToast } from "../state/toasts";

const MODES: Array<{ value: ActiveEffectChangeMode; label: string }> = [
  { value: "add", label: "Sumar (+)" },
  { value: "multiply", label: "Multiplicar (×)" },
  { value: "override", label: "Reemplazar (=)" },
  { value: "min", label: "Mínimo" },
  { value: "max", label: "Máximo" },
];

export function ActiveEffectsPanel({ parentId }: { parentId: string }) {
  const [name, setName] = useState("");
  const [keyPath, setKeyPath] = useState("hp.max");
  const [mode, setMode] = useState<ActiveEffectChangeMode>("add");
  const [value, setValue] = useState("0");
  const [rounds, setRounds] = useState("");
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    void httpFetchChildren(parentId, "ActiveEffect").catch(() => {});
  }, [parentId]);

  const effects = listDocumentChildren<ActiveEffect>(parentId, "ActiveEffect");

  const addEffect = async () => {
    const label = name.trim() || "Nuevo efecto";
    if (!keyPath.trim()) return;
    setBusy(true);
    try {
      const parsedVal = Number.isFinite(Number(value)) && value.trim() !== "" ? Number(value) : value;
      const roundsNum = rounds.trim() ? Number.parseInt(rounds, 10) : NaN;
      await httpPostDocument({
        id: `ae-${crypto.randomUUID().slice(0, 12)}`,
        type: "ActiveEffect",
        name: label,
        parentId,
        system: {
          label,
          disabled: false,
          changes: [{ key: keyPath.trim(), mode, value: parsedVal, priority: 0 }],
          ...(Number.isFinite(roundsNum) && roundsNum > 0
            ? { duration: { rounds: roundsNum, remainingRounds: roundsNum } }
            : {}),
        },
        flags: {},
        ownership: { default: "OWNER" },
      });
      setName("");
      setValue("0");
      setRounds("");
    } catch (err) {
      addToast({ text: err instanceof Error ? err.message : "Error al crear efecto", kind: "error" });
    } finally {
      setBusy(false);
    }
  };

  const toggleEffect = async (effect: ActiveEffect) => {
    try {
      await httpPatchDocument(effect.id, {
        system: {
          ...effect.system,
          disabled: !effect.system.disabled,
        },
      });
    } catch (err) {
      addToast({ text: err instanceof Error ? err.message : "Error al actualizar efecto", kind: "error" });
    }
  };

  const deleteEffect = async (id: string) => {
    try {
      await httpDeleteDocument(id);
    } catch (err) {
      addToast({ text: err instanceof Error ? err.message : "Error al eliminar efecto", kind: "error" });
    }
  };

  return (
    <div class="space-y-2 rounded border border-white/10 bg-black/25 p-2.5 text-xs">
      <div class="text-[11px] font-semibold uppercase tracking-wider text-muted">
        Efectos Activos ({effects.length})
      </div>

      {effects.length > 0 && (
        <div class="space-y-1">
          {effects.map((eff) => {
            const rem = eff.system.duration?.remainingRounds ?? eff.system.duration?.rounds;
            return (
              <div
                key={eff.id}
                class={`flex items-center justify-between gap-2 rounded border px-2 py-1 ${
                  eff.system.disabled
                    ? "border-white/5 bg-white/[0.02] text-muted line-through"
                    : "border-accent/30 bg-accent/10 text-white"
                }`}
              >
                <div class="min-w-0 flex-1">
                  <div class="truncate font-medium">{eff.name}</div>
                  <div class="truncate font-mono text-[10px] opacity-80">
                    {eff.system.changes.map((c) => `${c.key} ${c.mode} ${String(c.value)}`).join(", ")}
                    {typeof rem === "number" ? ` · ${rem} r.` : ""}
                  </div>
                </div>
                <div class="flex items-center gap-1">
                  <button
                    type="button"
                    onClick={() => void toggleEffect(eff)}
                    class="rounded border border-white/15 px-1.5 py-0.5 text-[10px] hover:bg-white/10"
                  >
                    {eff.system.disabled ? "Activar" : "Desactivar"}
                  </button>
                  <button
                    type="button"
                    onClick={() => void deleteEffect(eff.id)}
                    class="rounded p-1 text-red-400 hover:bg-red-500/15"
                    title="Eliminar efecto"
                  >
                    <LuTrash2 className="h-3 w-3" aria-hidden="true" />
                  </button>
                </div>
              </div>
            );
          })}
        </div>
      )}

      <div class="grid grid-cols-2 gap-1.5 pt-1">
        <input
          type="text"
          value={name}
          onInput={(e) => setName(e.currentTarget.value)}
          placeholder="Nombre (ej. Bendición)"
          class="rounded border border-white/10 bg-black/30 px-2 py-1 text-white"
        />
        <input
          type="text"
          value={keyPath}
          onInput={(e) => setKeyPath(e.currentTarget.value)}
          placeholder="Ruta (ej. stats.ref)"
          class="rounded border border-white/10 bg-black/30 px-2 py-1 font-mono text-white"
        />
        <select
          value={mode}
          onChange={(e) => setMode(e.currentTarget.value as ActiveEffectChangeMode)}
          class="rounded border border-white/10 bg-[#14171c] px-2 py-1 text-white"
        >
          {MODES.map((m) => (
            <option key={m.value} value={m.value}>
              {m.label}
            </option>
          ))}
        </select>
        <div class="flex gap-1">
          <input
            type="text"
            value={value}
            onInput={(e) => setValue(e.currentTarget.value)}
            placeholder="Valor"
            class="min-w-0 flex-1 rounded border border-white/10 bg-black/30 px-2 py-1 text-white"
          />
          <input
            type="number"
            min="0"
            value={rounds}
            onInput={(e) => setRounds(e.currentTarget.value)}
            placeholder="Rondas"
            title="Duración en rondas (opcional)"
            class="w-16 rounded border border-white/10 bg-black/30 px-1.5 py-1 text-white"
          />
        </div>
      </div>
      <button
        type="button"
        disabled={busy || !keyPath.trim()}
        onClick={() => void addEffect()}
        class="flex w-full items-center justify-center gap-1 rounded bg-accent px-2 py-1 font-semibold text-white hover:opacity-90 disabled:opacity-40"
      >
        <LuPlus className="h-3 w-3" aria-hidden="true" />
        Añadir efecto
      </button>
    </div>
  );
}
