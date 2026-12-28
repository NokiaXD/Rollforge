import type { ClientExtensionAPI } from "@rollforge/extension-api";
import type { Document } from "@rollforge/protocol";
import { h } from "../../host";
import type { CprCharacterSystem } from "../../shared/datamodels";
import type { CprDerivedComputation } from "../../shared/derived";
import { CprIcon, WoundStateIcon } from "./CprIcon";
import type { LedgerField } from "./LedgerModal";

const WOUND_LABELS: Record<string, string> = {
  notWounded: "Sano",
  lightlyWounded: "Herido leve",
  seriouslyWounded: "Herido grave (−2)",
  mortallyWounded: "Mortal (−4)",
};

function pct(val: number, max: number): number {
  if (max <= 0) return 0;
  return Math.max(0, Math.min(100, Math.round((val / max) * 100)));
}

export interface SheetHeaderProps {
  api: ClientExtensionAPI;
  actor: Document<CprCharacterSystem>;
  derived: CprDerivedComputation;
  onUpdateActor: (
    patch: Partial<Document<CprCharacterSystem>>,
    recalculateDerived?: boolean,
  ) => Promise<void>;
  onOpenLedger: (field: LedgerField) => void;
  onAblateArmor: (
    location: "head" | "body" | "shield",
    delta?: number,
  ) => Promise<void>;
  onRecalcHp: () => void;
  onRecalcHumanity: () => void;
}

export function SheetHeader({
  api,
  actor,
  derived,
  onUpdateActor,
  onOpenLedger,
  onAblateArmor,
  onRecalcHp,
  onRecalcHumanity,
}: SheetHeaderProps) {
  const sys = actor.system;
  const ImagePicker = api.ui.imagePicker;

  const hp = sys.derivedStats.hp;
  const hpMax = derived.maxHp;
  const hum = sys.derivedStats.humanity;
  const humMax = derived.humanity.max;
  const luckVal = sys.stats.luck.value;
  const luckMax = derived.effectiveStats.luckMax;

  const woundState = derived.currentWoundState;
  const seriouslyWounded =
    woundState === "seriouslyWounded" || woundState === "mortallyWounded";

  const headSp = derived.armor.head?.value ?? sys.externalData.currentArmorHead.value ?? 0;
  const bodySp = derived.armor.body?.value ?? sys.externalData.currentArmorBody.value ?? 0;
  const shieldSummary = derived.armor.shield;

  const adjustHp = (delta: number) => {
    const nextVal = Math.max(0, Math.min(hpMax, hp.value + delta));
    if (nextVal === hp.value) return;
    void onUpdateActor(
      {
        system: {
          ...sys,
          derivedStats: {
            ...sys.derivedStats,
            hp: { ...hp, value: nextVal },
          },
        },
      },
      true,
    );
  };

  const adjustHum = (delta: number) => {
    const nextVal = Math.max(0, Math.min(humMax, hum.value + delta));
    if (nextVal === hum.value) return;
    void onUpdateActor(
      {
        system: {
          ...sys,
          derivedStats: {
            ...sys.derivedStats,
            humanity: { ...hum, value: nextVal },
          },
        },
      },
      true,
    );
  };

  const adjustLuck = (delta: number | "reset") => {
    const nextVal =
      delta === "reset"
        ? luckMax
        : Math.max(0, Math.min(luckMax, luckVal + delta));
    if (nextVal === luckVal) return;
    void onUpdateActor(
      {
        system: {
          ...sys,
          stats: {
            ...sys.stats,
            luck: { ...sys.stats.luck, value: nextVal },
          },
        },
      },
      false,
    );
  };

  const woundBadgeClass = seriouslyWounded
    ? "cpr-m3-badge cpr-m3-badge--danger"
    : woundState === "lightlyWounded"
      ? "cpr-m3-badge cpr-m3-badge--warning"
      : "cpr-m3-badge cpr-m3-badge--success";

  return (
    <header class="cpr-m3-hero">
      <div class="cpr-m3-hero-top">
        <div class="cpr-m3-avatar">
          <ImagePicker
            value={actor.img ?? null}
            onChange={(dataUrl) => {
              void onUpdateActor(dataUrl ? { img: dataUrl } : { img: "" }, false);
            }}
            compact
            label={actor.name}
          />
        </div>

        <div class="cpr-m3-identity">
          <input
            type="text"
            class="cpr-m3-name-input"
            defaultValue={actor.name}
            key={actor.name}
            aria-label="Nombre del personaje"
            onBlur={(e) => {
              const nextName = (e.currentTarget as HTMLInputElement).value.trim();
              if (nextName && nextName !== actor.name) {
                void onUpdateActor({ name: nextName }, false);
              }
            }}
            onKeyDown={(e) => {
              if (e.key === "Enter") {
                (e.currentTarget as HTMLInputElement).blur();
              }
            }}
          />
          <div class="cpr-m3-badges">
            <span class="cpr-m3-badge cpr-m3-badge--primary">
              {sys.roleInfo.activeRole || "Sin rol"}
            </span>
            {sys.information.alias ? (
              <span class="cpr-m3-badge">“{sys.information.alias}”</span>
            ) : null}
            <span class={woundBadgeClass}>
              <WoundStateIcon state={woundState} />
              <span>{WOUND_LABELS[woundState] ?? woundState}</span>
            </span>
            {derived.armor.totalPenalty > 0 ? (
              <span
                class="cpr-m3-badge cpr-m3-badge--warning"
                title="Penalizador de armadura equipada en REF, DEX y MOVE"
              >
                −{derived.armor.totalPenalty} REF/DEX/MOV
              </span>
            ) : null}
          </div>
        </div>

        <div class="cpr-m3-ledgers" aria-label="Recursos del personaje">
          <button
            type="button"
            class="cpr-m3-ledger-pill cpr-m3-ledger-pill--wealth"
            title="Eurobucks (abrir historial)"
            onClick={() => onOpenLedger("wealth")}
          >
            <span class="cpr-m3-ledger-pill-unit">eb</span>
            <span class="cpr-m3-ledger-pill-val">{sys.wealth.value ?? 0}</span>
          </button>
          <button
            type="button"
            class="cpr-m3-ledger-pill"
            title="Puntos de mejora IP (abrir historial)"
            onClick={() => onOpenLedger("improvementPoints")}
          >
            <span class="cpr-m3-ledger-pill-unit">IP</span>
            <span class="cpr-m3-ledger-pill-val">{sys.improvementPoints.value ?? 0}</span>
          </button>
          <button
            type="button"
            class="cpr-m3-ledger-pill"
            title="Reputación (abrir historial)"
            onClick={() => onOpenLedger("reputation")}
          >
            <span class="cpr-m3-ledger-pill-unit">Rep</span>
            <span class="cpr-m3-ledger-pill-val">{sys.reputation.value ?? 0}</span>
          </button>
        </div>
      </div>

      <div class="cpr-m3-vitals">
        {/* HP */}
        <div class="cpr-m3-vital">
          <div class="cpr-m3-vital-top">
            <span class="cpr-m3-vital-label">HP</span>
            <div class="cpr-m3-vital-controls">
              <button
                type="button"
                class="cpr-m3-icon-btn cpr-m3-icon-btn--xs cpr-m3-icon-btn--tonal"
                title="Restar 1 HP"
                aria-label="Restar 1 HP"
                disabled={hp.value <= 0}
                onClick={() => adjustHp(-1)}
              >
                <CprIcon name="minus" size={12} />
              </button>
              <span class="cpr-m3-vital-num">
                {hp.value}
                <span class="cpr-m3-vital-max">/{hpMax}</span>
              </span>
              <button
                type="button"
                class="cpr-m3-icon-btn cpr-m3-icon-btn--xs cpr-m3-icon-btn--tonal"
                title="Sumar 1 HP"
                aria-label="Sumar 1 HP"
                disabled={hp.value >= hpMax}
                onClick={() => adjustHp(1)}
              >
                <CprIcon name="plus" size={12} />
              </button>
              <button
                type="button"
                class="cpr-m3-icon-btn cpr-m3-icon-btn--xs"
                title="Recalcular HP máximo"
                aria-label="Recalcular HP máximo"
                onClick={onRecalcHp}
              >
                <CprIcon name="rotate-left" size={12} />
              </button>
            </div>
          </div>
          <div class="cpr-m3-track">
            <div
              class={
                seriouslyWounded
                  ? "cpr-m3-track-fill cpr-m3-track-fill--danger"
                  : "cpr-m3-track-fill cpr-m3-track-fill--hp"
              }
              style={{ width: `${pct(hp.value, hpMax)}%` }}
            />
          </div>
        </div>

        {/* Humanity */}
        <div class="cpr-m3-vital">
          <div class="cpr-m3-vital-top">
            <span class="cpr-m3-vital-label" title={`Empatía efectiva: ${derived.effectiveStats.emp}`}>
              HUM · E{derived.effectiveStats.emp}
            </span>
            <div class="cpr-m3-vital-controls">
              <button
                type="button"
                class="cpr-m3-icon-btn cpr-m3-icon-btn--xs cpr-m3-icon-btn--tonal"
                title="Restar 1 Humanidad"
                aria-label="Restar 1 Humanidad"
                disabled={hum.value <= 0}
                onClick={() => adjustHum(-1)}
              >
                <CprIcon name="minus" size={12} />
              </button>
              <span class="cpr-m3-vital-num">
                {hum.value}
                <span class="cpr-m3-vital-max">/{humMax}</span>
              </span>
              <button
                type="button"
                class="cpr-m3-icon-btn cpr-m3-icon-btn--xs cpr-m3-icon-btn--tonal"
                title="Sumar 1 Humanidad"
                aria-label="Sumar 1 Humanidad"
                disabled={hum.value >= humMax}
                onClick={() => adjustHum(1)}
              >
                <CprIcon name="plus" size={12} />
              </button>
              <button
                type="button"
                class="cpr-m3-icon-btn cpr-m3-icon-btn--xs"
                title="Recalcular Humanidad máxima"
                aria-label="Recalcular Humanidad máxima"
                onClick={onRecalcHumanity}
              >
                <CprIcon name="rotate-left" size={12} />
              </button>
            </div>
          </div>
          <div class="cpr-m3-track">
            <div
              class="cpr-m3-track-fill cpr-m3-track-fill--hum"
              style={{ width: `${pct(hum.value, humMax)}%` }}
            />
          </div>
        </div>

        {/* Luck Pool */}
        <div class="cpr-m3-vital">
          <div class="cpr-m3-vital-top">
            <span class="cpr-m3-vital-label">Suerte</span>
            <div class="cpr-m3-vital-controls">
              <button
                type="button"
                class="cpr-m3-icon-btn cpr-m3-icon-btn--xs cpr-m3-icon-btn--tonal"
                title="Gastar 1 punto de Suerte"
                aria-label="Gastar 1 punto de Suerte"
                disabled={luckVal <= 0}
                onClick={() => adjustLuck(-1)}
              >
                <CprIcon name="minus" size={12} />
              </button>
              <span class="cpr-m3-vital-num">
                {luckVal}
                <span class="cpr-m3-vital-max">/{luckMax}</span>
              </span>
              <button
                type="button"
                class="cpr-m3-icon-btn cpr-m3-icon-btn--xs cpr-m3-icon-btn--tonal"
                title="Recuperar 1 punto de Suerte"
                aria-label="Recuperar 1 punto de Suerte"
                disabled={luckVal >= luckMax}
                onClick={() => adjustLuck(1)}
              >
                <CprIcon name="plus" size={12} />
              </button>
              <button
                type="button"
                class="cpr-m3-icon-btn cpr-m3-icon-btn--xs"
                title="Restaurar Suerte al máximo"
                aria-label="Restaurar Suerte al máximo"
                disabled={luckVal >= luckMax}
                onClick={() => adjustLuck("reset")}
              >
                <CprIcon name="rotate-left" size={12} />
              </button>
            </div>
          </div>
          <div class="cpr-m3-track">
            <div
              class="cpr-m3-track-fill cpr-m3-track-fill--luck"
              style={{ width: `${pct(luckVal, luckMax)}%` }}
            />
          </div>
        </div>

        {/* Armor SP */}
        <div class="cpr-m3-vital" aria-label="Blindaje activo">
          <div class="cpr-m3-vital-top">
            <span class="cpr-m3-vital-label">Blindaje SP</span>
            {shieldSummary && shieldSummary.max > 0 ? (
              <span
                class="cpr-m3-badge cpr-m3-badge--secondary"
                title={`${shieldSummary.name} (${shieldSummary.value}/${shieldSummary.max} HP)`}
              >
                Esc {shieldSummary.value}
              </span>
            ) : null}
          </div>
          <div class="cpr-m3-sp-row">
            <div
              class="cpr-m3-sp-slot"
              title={derived.armor.head ? `${derived.armor.head.name} (${headSp}/${derived.armor.head.max} SP)` : "Cabeza sin blindaje"}
            >
              <span class="cpr-m3-sp-slot-lbl">Cab</span>
              <span class="cpr-m3-sp-slot-val">{headSp}</span>
              {derived.armor.head ? (
                <button
                  type="button"
                  class="cpr-m3-icon-btn cpr-m3-icon-btn--xs"
                  title="Ablacionar Cabeza (−1 SP)"
                  aria-label="Ablacionar Cabeza"
                  disabled={headSp <= 0}
                  onClick={() => void onAblateArmor("head", 1)}
                >
                  <CprIcon name="minus" size={11} />
                </button>
              ) : null}
            </div>
            <div
              class="cpr-m3-sp-slot"
              title={derived.armor.body ? `${derived.armor.body.name} (${bodySp}/${derived.armor.body.max} SP)` : "Cuerpo sin blindaje"}
            >
              <span class="cpr-m3-sp-slot-lbl">Cue</span>
              <span class="cpr-m3-sp-slot-val">{bodySp}</span>
              {derived.armor.body ? (
                <button
                  type="button"
                  class="cpr-m3-icon-btn cpr-m3-icon-btn--xs"
                  title="Ablacionar Cuerpo (−1 SP)"
                  aria-label="Ablacionar Cuerpo"
                  disabled={bodySp <= 0}
                  onClick={() => void onAblateArmor("body", 1)}
                >
                  <CprIcon name="minus" size={11} />
                </button>
              ) : null}
            </div>
          </div>
        </div>
      </div>
    </header>
  );
}
