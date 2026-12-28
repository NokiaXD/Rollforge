import type { ClientModalProps } from "@rollforge/extension-api";
import { h, useState } from "../../host";
import type { CprActiveEffect, CprEffectChange, CprEffectMode } from "../../shared/derived";
import { CprIcon } from "../character/CprIcon";

export interface EffectsEditorModalProps extends ClientModalProps {
  effect?: CprActiveEffect;
  onSave: (effect: CprActiveEffect) => Promise<void>;
}

const EFFECT_MODES: CprEffectMode[] = [
  "ADD",
  "MULTIPLY",
  "OVERRIDE",
  "UPGRADE",
  "DOWNGRADE",
];

function makeEffectId(): string {
  return `eff-${Math.random().toString(36).slice(2, 10)}`;
}

export function EffectsEditorModal({
  close,
  effect,
  onSave,
}: EffectsEditorModalProps) {
  const [name, setName] = useState(effect?.name ?? "New Effect");
  const [disabled, setDisabled] = useState(Boolean(effect?.disabled));
  const [changes, setChanges] = useState<CprEffectChange[]>(
    effect?.changes ? effect.changes.map((c) => ({ ...c })) : [],
  );
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const handleAddChange = () => {
    setChanges((prev) => [
      ...prev,
      { key: "bonuses.universalAttack", mode: "ADD", value: 1 },
    ]);
  };

  const handleRemoveChange = (index: number) => {
    setChanges((prev) => prev.filter((_, idx) => idx !== index));
  };

  const handleUpdateChange = (
    index: number,
    patch: Partial<CprEffectChange>,
  ) => {
    setChanges((prev) =>
      prev.map((ch, idx) => (idx === index ? { ...ch, ...patch } : ch)),
    );
  };

  const handleSubmit = async () => {
    const trimmedName = name.trim();
    if (!trimmedName) {
      setError("Effect name is required.");
      return;
    }
    const cleanChanges: CprEffectChange[] = changes
      .map((ch) => {
        const trimmedKey = ch.key.trim();
        const rawVal = ch.value;
        const parsedVal =
          typeof rawVal === "string" && rawVal.trim() !== "" && !Number.isNaN(Number(rawVal))
            ? Number(rawVal)
            : rawVal;
        return {
          key: trimmedKey,
          mode: ch.mode,
          value: parsedVal,
          ...(ch.isSituational ? { isSituational: true, onByDefault: Boolean(ch.onByDefault) } : {}),
        };
      })
      .filter((ch) => ch.key.length > 0);

    setSaving(true);
    setError(null);
    try {
      await onSave({
        id: effect?.id ?? makeEffectId(),
        name: trimmedName,
        disabled,
        changes: cleanChanges,
        ...(effect?.sourceItemId ? { sourceItemId: effect.sourceItemId } : {}),
      });
      close();
    } catch (err) {
      setError(err instanceof Error ? err.message : "No se pudo guardar el efecto");
      setSaving(false);
    }
  };

  return (
    <div class="cpr-m3-dialog">
      <div class="cpr-m3-dialog-section">
        <label class="cpr-m3-dialog-field">
          <span class="cpr-m3-dialog-label">Nombre del efecto</span>
          <input
            type="text"
            class="cpr-m3-input"
            value={name}
            onInput={(e) => setName((e.currentTarget as HTMLInputElement).value)}
          />
        </label>

        <label class="cpr-m3-cond-chip" style={{ marginTop: "0.25rem" }}>
          <span class="cpr-m3-cond-chip-left">
            <input
              type="checkbox"
              checked={!disabled}
              onChange={() => setDisabled((prev) => !prev)}
            />
            <span>Efecto activo</span>
          </span>
        </label>
      </div>

      <div class="cpr-m3-dialog-section">
        <div class="cpr-m3-dialog-row">
          <span class="cpr-m3-dialog-section-title">Cambios ({changes.length})</span>
          <button type="button" class="cpr-m3-btn cpr-m3-btn--tonal cpr-m3-btn--sm" onClick={handleAddChange}>
            <CprIcon name="plus" size={11} />
            <span>Añadir cambio</span>
          </button>
        </div>

        {changes.length === 0 ? (
          <div class="cpr-m3-dialog-hint">
            Sin cambios configurados. Ejemplos: <code>bonuses.initiative</code>,{" "}
            <code>system.stats.ref.value</code>, <code>skills.Handgun</code>,{" "}
            <code>system.derivedStats.maxHp</code>.
          </div>
        ) : (
          <div class="cpr-m3-cond-list">
            {changes.map((ch, idx) => (
              <div
                key={idx}
                style={{
                  display: "flex",
                  flexDirection: "column",
                  gap: "0.35rem",
                  padding: "0.45rem",
                  borderRadius: "8px",
                  background: "var(--rf-surface-container)",
                  border: "1px solid var(--rf-outline-variant)",
                }}
              >
                <div style={{ display: "flex", gap: "0.35rem", alignItems: "center" }}>
                  <input
                    type="text"
                    class="cpr-m3-input"
                    style={{ flex: 2 }}
                    placeholder="Clave (ej. bonuses.perception)"
                    value={ch.key}
                    onInput={(e) =>
                      handleUpdateChange(idx, {
                        key: (e.currentTarget as HTMLInputElement).value,
                      })
                    }
                  />
                  <select
                    class="cpr-m3-select"
                    style={{ flex: 1 }}
                    value={ch.mode}
                    onChange={(e) =>
                      handleUpdateChange(idx, {
                        mode: (e.currentTarget as HTMLSelectElement).value as CprEffectMode,
                      })
                    }
                  >
                    {EFFECT_MODES.map((m) => (
                      <option key={m} value={m}>
                        {m}
                      </option>
                    ))}
                  </select>
                  <input
                    type="text"
                    class="cpr-m3-input"
                    style={{ width: "4.5rem" }}
                    placeholder="Valor"
                    value={String(ch.value)}
                    onInput={(e) =>
                      handleUpdateChange(idx, {
                        value: (e.currentTarget as HTMLInputElement).value,
                      })
                    }
                  />
                  <button
                    type="button"
                    class="cpr-m3-icon-btn cpr-m3-icon-btn--xs"
                    title="Eliminar cambio"
                    onClick={() => handleRemoveChange(idx)}
                  >
                    <CprIcon name="trash" size={11} />
                  </button>
                </div>
                <div style={{ display: "flex", gap: "0.75rem", alignItems: "center", fontSize: "0.7rem" }}>
                  <label style={{ display: "inline-flex", alignItems: "center", gap: "0.3rem", cursor: "pointer" }}>
                    <input
                      type="checkbox"
                      checked={Boolean(ch.isSituational)}
                      onChange={() =>
                        handleUpdateChange(idx, {
                          isSituational: !ch.isSituational,
                          onByDefault: ch.isSituational ? false : Boolean(ch.onByDefault),
                        })
                      }
                    />
                    <span>Situacional</span>
                  </label>
                  {ch.isSituational ? (
                    <label style={{ display: "inline-flex", alignItems: "center", gap: "0.3rem", cursor: "pointer" }}>
                      <input
                        type="checkbox"
                        checked={Boolean(ch.onByDefault)}
                        onChange={() =>
                          handleUpdateChange(idx, { onByDefault: !ch.onByDefault })
                        }
                      />
                      <span>Activo por defecto</span>
                    </label>
                  ) : null}
                </div>
              </div>
            ))}
          </div>
        )}
      </div>

      {error ? <div class="cpr-m3-banner cpr-m3-banner--error">{error}</div> : null}

      <div class="cpr-m3-dialog-footer" style={{ justifyContent: "flex-end" }}>
        <button type="button" class="cpr-m3-btn cpr-m3-btn--low" onClick={close} disabled={saving}>
          Cancelar
        </button>
        <button
          type="button"
          class="cpr-m3-btn cpr-m3-btn--primary"
          onClick={() => void handleSubmit()}
          disabled={saving}
        >
          {saving ? "Guardando..." : "Guardar efecto"}
        </button>
      </div>
    </div>
  );
}
