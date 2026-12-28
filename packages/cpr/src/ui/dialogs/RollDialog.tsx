import type { ClientModalProps } from "@rollforge/extension-api";
import { Fragment, h, useMemo, useState } from "../../host";
import { computeAttack } from "../../shared/combat";
import { collectSituationalEffects } from "../../shared/derived";
import {
  getFireModeLabel,
  getFireModeModifier,
  type CprFireMode,
  type CprRollKind,
} from "../../shared/rolls";

export interface RollDialogProps {
  actorId: string;
  actorName: string;
  title: string;
  kind: CprRollKind;
  baseMod: number;
  maxLuck: number;
  formula?: string;
  targetNumber?: number;
  weaponId?: string;
  weaponDamage?: string;
  initialFireMode?: CprFireMode;
  allowedFireModes?: readonly CprFireMode[];
  onRolled?: () => void;
}

interface SituationalPreset {
  id: string;
  label: string;
  value: number;
  attackOnly?: boolean;
}

const FIRE_MODES: readonly CprFireMode[] = ["single", "aimed", "autofire", "suppressive"];

const CPR_SITUATIONAL_PRESETS: readonly SituationalPreset[] = [
  { id: "stressed", label: "Estresado / Fatiga / Sin dormir", value: -2 },
  { id: "complimentary", label: "Habilidad complementaria", value: 1 },
  { id: "extraTime", label: "Tomarse tiempo extra (×4)", value: 1 },
  { id: "favorable", label: "Condiciones favorables", value: 2 },
  { id: "badVisibility", label: "Poca luz / Humo / Visibilidad reducida", value: -4 },
  { id: "wrongTools", label: "Sin herramientas / Improvisado", value: -2 },
  { id: "coverOrMoving", label: "Objetivo en cobertura / En movimiento", value: -2, attackOnly: true },
];

function formatSigned(n: number): string {
  return n >= 0 ? `+${n}` : `${n}`;
}

export function RollDialog({
  api,
  close,
  actorId,
  actorName,
  title,
  kind,
  baseMod,
  maxLuck,
  formula,
  targetNumber,
  weaponId,
  weaponDamage,
  initialFireMode,
  allowedFireModes,
  onRolled,
}: ClientModalProps & RollDialogProps) {
  const isDamage = kind === "damage";
  const isCritTable = kind === "criticalInjury";
  const isD10 = !isDamage && !isCritTable;
  const canSpendLuck = isD10 && kind !== "deathSave";
  const showConditionals = kind !== "deathSave" && !isCritTable;
  const isAttack = kind === "attack";
  const fireModeChoices = allowedFireModes && allowedFireModes.length > 0 ? allowedFireModes : FIRE_MODES;

  const actor = useMemo(() => api.documents.get(actorId), [api, actorId]);
  const ownedItems = useMemo(() => api.documents.listChildren(actorId), [api, actorId]);
  const weapon = useMemo(
    () => (weaponId ? ownedItems.find((d) => d.id === weaponId) : undefined),
    [ownedItems, weaponId],
  );

  const actorSituationalEffects = useMemo(
    () => (actor && showConditionals ? collectSituationalEffects(actor, ownedItems) : []),
    [actor, ownedItems, showConditionals],
  );

  const [luckSpent, setLuckSpent] = useState(0);
  const [manualMod, setManualMod] = useState(0);
  const [selectedPresets, setSelectedPresets] = useState<Record<string, boolean>>({});
  const [selectedEffects, setSelectedEffects] = useState<Record<string, boolean>>(() => {
    const initial: Record<string, boolean> = {};
    for (const ef of actorSituationalEffects) {
      if (ef.onByDefault) initial[ef.id] = true;
    }
    return initial;
  });
  const [fireMode, setFireMode] = useState<CprFireMode>(initialFireMode ?? "single");
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const liveAttack = useMemo(() => {
    if (!isAttack || !actor || !weapon) return null;
    return computeAttack(actor, weapon, ownedItems, fireMode);
  }, [isAttack, actor, weapon, ownedItems, fireMode]);

  const effectiveBaseMod = liveAttack ? liveAttack.baseMod : baseMod;
  const effectiveWeaponDamage = liveAttack ? liveAttack.damageFormula : weaponDamage;

  const presetsSum = useMemo(() => {
    if (!showConditionals) return 0;
    return CPR_SITUATIONAL_PRESETS.reduce(
      (sum, p) => (selectedPresets[p.id] ? sum + p.value : sum),
      0,
    );
  }, [selectedPresets, showConditionals]);

  const effectsSum = useMemo(() => {
    if (!showConditionals) return 0;
    return actorSituationalEffects.reduce(
      (sum, ef) => (selectedEffects[ef.id] ? sum + ef.value : sum),
      0,
    );
  }, [actorSituationalEffects, selectedEffects, showConditionals]);

  const totalSituationalMod = manualMod + presetsSum + effectsSum;
  const clampedLuck = Math.max(0, Math.min(maxLuck, luckSpent));
  const fireModeMod = isAttack ? getFireModeModifier(fireMode) : 0;
  const totalMod = effectiveBaseMod + totalSituationalMod + (canSpendLuck ? clampedLuck : 0) + fireModeMod;

  const previewFormula = isD10
    ? totalMod === 0
      ? "1d10"
      : `1d10 ${totalMod >= 0 ? "+" : "-"} ${Math.abs(totalMod)}`
    : totalSituationalMod === 0
      ? formula || "2d6"
      : `${formula || "2d6"} ${totalSituationalMod >= 0 ? "+" : "-"} ${Math.abs(totalSituationalMod)}`;

  const visiblePresets = CPR_SITUATIONAL_PRESETS.filter(
    (p) => !p.attackOnly || isAttack,
  );

  const togglePreset = (id: string) => {
    setSelectedPresets((prev) => ({ ...prev, [id]: !prev[id] }));
  };

  const toggleEffect = (id: string) => {
    setSelectedEffects((prev) => ({ ...prev, [id]: !prev[id] }));
  };

  const handleRoll = async (e: Event) => {
    e.preventDefault();
    if (!api.rpc) {
      setError("RPC del servidor no disponible.");
      return;
    }
    setSubmitting(true);
    setError(null);
    try {
      await api.rpc.call("cpr:rollCheck", {
        actorId,
        title,
        kind,
        baseMod: effectiveBaseMod,
        ...(formula ? { formula } : {}),
        ...(canSpendLuck ? { luckSpent: clampedLuck } : {}),
        situationalMod: totalSituationalMod,
        ...(isAttack ? { fireMode } : {}),
        ...(targetNumber !== undefined ? { targetNumber } : {}),
        ...(weaponId ? { weaponId } : {}),
        ...(effectiveWeaponDamage ? { weaponDamage: effectiveWeaponDamage } : {}),
        sourceName: title,
      });
      onRolled?.();
      close();
    } catch (err) {
      setError(err instanceof Error ? err.message : "No se pudo realizar la tirada.");
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <form class="cpr-m3-dialog" onSubmit={(e) => void handleRoll(e)}>
      <div class="cpr-m3-dialog-header">
        <div class="cpr-m3-dialog-kicker">{actorName}</div>
        <div class="cpr-m3-dialog-title">{title}</div>
        <div class="cpr-m3-dialog-formula">Fórmula: {previewFormula}</div>
        {isD10 ? (
          <div class="cpr-m3-breakdown">
            <span class="cpr-m3-breakdown-pill">
              Base {formatSigned(effectiveBaseMod)}
              {liveAttack?.skillName ? ` (${liveAttack.skillName})` : ""}
            </span>
            {fireModeMod !== 0 ? (
              <span class="cpr-m3-breakdown-pill">Modo {formatSigned(fireModeMod)}</span>
            ) : null}
            {totalSituationalMod !== 0 ? (
              <span class="cpr-m3-breakdown-pill">
                Situacional {formatSigned(totalSituationalMod)}
              </span>
            ) : null}
            {canSpendLuck && clampedLuck > 0 ? (
              <span class="cpr-m3-breakdown-pill">Suerte {formatSigned(clampedLuck)}</span>
            ) : null}
            <span class="cpr-m3-breakdown-pill is-total">Total {formatSigned(totalMod)}</span>
          </div>
        ) : null}
      </div>

      <div class="cpr-m3-dialog-scroll">
        {isAttack ? (
          <div class="cpr-m3-dialog-section">
            <label class="cpr-m3-dialog-field">
              <span class="cpr-m3-dialog-label">Modo de disparo</span>
              <select
                id="cpr-fire-mode"
                class="cpr-m3-select"
                value={fireMode}
                onChange={(e) =>
                  setFireMode((e.currentTarget as HTMLSelectElement).value as CprFireMode)
                }
              >
                {fireModeChoices.map((mode) => (
                  <option key={mode} value={mode}>
                    {getFireModeLabel(mode)}
                  </option>
                ))}
              </select>
            </label>
          </div>
        ) : null}

        {canSpendLuck ? (
          <div class="cpr-m3-dialog-section">
            <div class="cpr-m3-dialog-row">
              <label class="cpr-m3-dialog-label" for="cpr-luck-input">
                Gastar Suerte (Disponible: {maxLuck})
              </label>
              <input
                id="cpr-luck-input"
                type="number"
                class="cpr-m3-input"
                style={{ width: "5.25rem", textAlign: "center" }}
                min={0}
                max={Math.max(0, maxLuck)}
                value={clampedLuck}
                onInput={(e) => {
                  const next = Number.parseInt((e.currentTarget as HTMLInputElement).value, 10);
                  setLuckSpent(Number.isFinite(next) ? Math.max(0, Math.min(maxLuck, next)) : 0);
                }}
              />
            </div>
          </div>
        ) : null}

        {showConditionals ? (
          <>
            {actorSituationalEffects.length > 0 ? (
              <div class="cpr-m3-dialog-section">
                <div class="cpr-m3-dialog-section-title">
                  Efectos situacionales del personaje
                </div>
                <div class="cpr-m3-cond-list">
                  {actorSituationalEffects.map((ef) => {
                    const active = Boolean(selectedEffects[ef.id]);
                    return (
                      <label
                        key={ef.id}
                        class={`cpr-m3-cond-chip${active ? " is-active" : ""}`}
                      >
                        <span class="cpr-m3-cond-chip-left">
                          <input
                            type="checkbox"
                            checked={active}
                            onChange={() => toggleEffect(ef.id)}
                          />
                          <span>
                            {ef.name}{" "}
                            <span class="cpr-m3-cond-chip-source">({ef.sourceName})</span>
                          </span>
                        </span>
                        <span
                          class={`cpr-m3-cond-badge ${ef.value >= 0 ? "is-pos" : "is-neg"}`}
                        >
                          {formatSigned(ef.value)}
                        </span>
                      </label>
                    );
                  })}
                </div>
              </div>
            ) : null}

            <div class="cpr-m3-dialog-section">
              <div class="cpr-m3-dialog-section-title">Condiciones situacionales</div>
              <div class="cpr-m3-cond-list">
                {visiblePresets.map((preset) => {
                  const active = Boolean(selectedPresets[preset.id]);
                  return (
                    <label
                      key={preset.id}
                      class={`cpr-m3-cond-chip${active ? " is-active" : ""}`}
                    >
                      <span class="cpr-m3-cond-chip-left">
                        <input
                          type="checkbox"
                          checked={active}
                          onChange={() => togglePreset(preset.id)}
                        />
                        <span>{preset.label}</span>
                      </span>
                      <span
                        class={`cpr-m3-cond-badge ${preset.value >= 0 ? "is-pos" : "is-neg"}`}
                      >
                        {formatSigned(preset.value)}
                      </span>
                    </label>
                  );
                })}
              </div>

              <div class="cpr-m3-dialog-row" style={{ marginTop: "0.25rem" }}>
                <label class="cpr-m3-dialog-label" for="cpr-sit-mod">
                  Ajuste manual adicional
                </label>
                <input
                  id="cpr-sit-mod"
                  type="number"
                  class="cpr-m3-input"
                  style={{ width: "5.25rem", textAlign: "center" }}
                  value={manualMod}
                  onInput={(e) => {
                    const next = Number.parseInt((e.currentTarget as HTMLInputElement).value, 10);
                    setManualMod(Number.isFinite(next) ? next : 0);
                  }}
                />
              </div>
            </div>
          </>
        ) : null}

        {kind === "deathSave" && targetNumber !== undefined ? (
          <div class="cpr-m3-dialog-section">
            <div class="cpr-m3-dialog-hint">
              Debes sacar estrictamente menos que TCO ({targetNumber}) para sobrevivir.
            </div>
          </div>
        ) : null}
      </div>

      {error ? <div class="cpr-m3-banner cpr-m3-banner--error">{error}</div> : null}

      <div class="cpr-m3-dialog-footer" style={{ justifyContent: "flex-end" }}>
        <button
          type="button"
          class="cpr-m3-btn cpr-m3-btn--low"
          onClick={close}
          disabled={submitting}
        >
          Cancelar
        </button>
        <button
          type="submit"
          class="cpr-m3-btn cpr-m3-btn--primary"
          disabled={submitting}
        >
          {submitting ? "Tirando..." : "Tirar"}
        </button>
      </div>
    </form>
  );
}
