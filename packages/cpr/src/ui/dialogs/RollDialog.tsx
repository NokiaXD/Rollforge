import type { ClientModalProps } from "@rollforge/extension-api";
import { h, useState } from "../../host";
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
  weaponDamage?: string;
  onRolled?: () => void;
}

const FIRE_MODES: readonly CprFireMode[] = ["single", "aimed", "autofire", "suppressive"];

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
  weaponDamage,
  onRolled,
}: ClientModalProps & RollDialogProps) {
  const isDamage = kind === "damage";
  const isCritTable = kind === "criticalInjury";
  const isD10 = !isDamage && !isCritTable;
  const isAttack = kind === "attack";

  const [luckSpent, setLuckSpent] = useState(0);
  const [situationalMod, setSituationalMod] = useState(0);
  const [fireMode, setFireMode] = useState<CprFireMode>("single");
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const clampedLuck = Math.max(0, Math.min(maxLuck, luckSpent));
  const fireModeMod = isAttack ? getFireModeModifier(fireMode) : 0;
  const totalMod = baseMod + situationalMod + (isD10 ? clampedLuck : 0) + fireModeMod;

  const previewFormula = isD10
    ? totalMod === 0
      ? "1d10"
      : `1d10 ${totalMod >= 0 ? "+" : "-"} ${Math.abs(totalMod)}`
    : situationalMod === 0
      ? formula || "2d6"
      : `${formula || "2d6"} ${situationalMod >= 0 ? "+" : "-"} ${Math.abs(situationalMod)}`;

  const handleRoll = async (e: Event) => {
    e.preventDefault();
    if (!api.rpc) {
      setError("Server RPC is unavailable.");
      return;
    }
    setSubmitting(true);
    setError(null);
    try {
      await api.rpc.call("cpr:rollCheck", {
        actorId,
        title,
        kind,
        baseMod,
        ...(formula ? { formula } : {}),
        ...(isD10 ? { luckSpent: clampedLuck } : {}),
        situationalMod,
        ...(isAttack ? { fireMode } : {}),
        ...(targetNumber !== undefined ? { targetNumber } : {}),
        ...(weaponDamage ? { weaponDamage } : {}),
        sourceName: title,
      });
      onRolled?.();
      close();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to roll.");
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <form class="cpr-dialog cpr-roll-dialog" onSubmit={(e) => void handleRoll(e)}>
      <div class="cpr-roll-dialog-header">
        <div class="cpr-roll-dialog-actor">{actorName}</div>
        <div class="cpr-roll-dialog-title">{title}</div>
        <div class="cpr-roll-dialog-formula">Formula: {previewFormula}</div>
      </div>

      {isAttack ? (
        <div class="cpr-roll-dialog-row">
          <label class="cpr-roll-dialog-label" for="cpr-fire-mode">
            Fire Mode
          </label>
          <select
            id="cpr-fire-mode"
            class="cpr-panel-select"
            value={fireMode}
            onChange={(e) => setFireMode((e.currentTarget as HTMLSelectElement).value as CprFireMode)}
          >
            {FIRE_MODES.map((mode) => (
              <option key={mode} value={mode}>
                {getFireModeLabel(mode)}
              </option>
            ))}
          </select>
        </div>
      ) : null}

      {isD10 && kind !== "deathSave" ? (
        <div class="cpr-roll-dialog-row">
          <label class="cpr-roll-dialog-label" for="cpr-luck-input">
            Luck (Available: {maxLuck})
          </label>
          <input
            id="cpr-luck-input"
            type="number"
            class="cpr-panel-input"
            min={0}
            max={Math.max(0, maxLuck)}
            value={clampedLuck}
            onInput={(e) => {
              const next = Number.parseInt((e.currentTarget as HTMLInputElement).value, 10);
              setLuckSpent(Number.isFinite(next) ? Math.max(0, Math.min(maxLuck, next)) : 0);
            }}
          />
        </div>
      ) : null}

      <div class="cpr-roll-dialog-row">
        <label class="cpr-roll-dialog-label" for="cpr-sit-mod">
          Situational Modifier
        </label>
        <input
          id="cpr-sit-mod"
          type="number"
          class="cpr-panel-input"
          value={situationalMod}
          onInput={(e) => {
            const next = Number.parseInt((e.currentTarget as HTMLInputElement).value, 10);
            setSituationalMod(Number.isFinite(next) ? next : 0);
          }}
        />
      </div>

      {kind === "deathSave" && targetNumber !== undefined ? (
        <div class="cpr-roll-dialog-hint">
          Must roll strictly below BODY ({targetNumber}) to survive.
        </div>
      ) : null}

      {error ? <div class="cpr-panel-status">{error}</div> : null}

      <div class="cpr-roll-dialog-actions">
        <button type="button" class="cpr-panel-btn" onClick={close} disabled={submitting}>
          Cancel
        </button>
        <button type="submit" class="cpr-panel-btn cpr-roll-submit-btn" disabled={submitting}>
          {submitting ? "Rolling..." : "Roll"}
        </button>
      </div>
    </form>
  );
}
