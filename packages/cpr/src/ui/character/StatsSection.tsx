import type { Document } from "@rollforge/protocol";
import { h, useState } from "../../host";
import type { CprCharacterSystem, CprRoleSystem } from "../../shared/datamodels";
import type { CprDerivedComputation } from "../../shared/derived";
import { CprIcon } from "./CprIcon";
import type { LedgerField } from "./LedgerModal";
import { RoleSection } from "./RoleSection";

const STAT_ORDER: Array<keyof CprCharacterSystem["stats"]> = [
  "int",
  "ref",
  "dex",
  "tech",
  "cool",
  "will",
  "luck",
  "move",
  "body",
  "emp",
];

const STAT_LABELS: Record<keyof CprCharacterSystem["stats"], string> = {
  int: "INT",
  ref: "REF",
  dex: "DEX",
  tech: "TECH",
  cool: "COOL",
  will: "WILL",
  luck: "LUCK",
  move: "MOVE",
  body: "BODY",
  emp: "EMP",
};

export interface StatsSectionProps {
  actor: Document<CprCharacterSystem>;
  derived: CprDerivedComputation;
  roles: readonly Document<CprRoleSystem>[];
  onUpdateActor: (
    patch: Partial<Document<CprCharacterSystem>>,
    recalculateDerived?: boolean,
  ) => Promise<void>;
  onOpenLedger: (field: LedgerField) => void;
  onRollPreview: (title: string, formula: string) => void;
  onCreateRole: () => Promise<void>;
  onDeleteItem: (itemId: string) => Promise<void>;
  onOpenItem: (itemId: string) => void;
  onRoleRoll: (role: Document<CprRoleSystem>, abilityIndex: number | null) => void;
}

export function StatsSection({
  actor,
  derived,
  roles,
  onUpdateActor,
  onOpenLedger,
  onRollPreview,
  onCreateRole,
  onDeleteItem,
  onOpenItem,
  onRoleRoll,
}: StatsSectionProps) {
  const [editingStats, setEditingStats] = useState(false);
  const sys = actor.system;

  const updateBaseStat = (key: keyof CprCharacterSystem["stats"], raw: string) => {
    const parsed = Number.parseInt(raw, 10);
    if (!Number.isFinite(parsed)) return;
    const clamped = Math.max(0, Math.min(20, parsed));

    if (key === "emp") {
      const currentEmp = sys.stats.emp;
      if (clamped === currentEmp.max) return;
      const wasFullHum =
        sys.derivedStats.humanity.value >= sys.derivedStats.humanity.max;
      const nextHumValue = wasFullHum
        ? clamped * 10
        : sys.derivedStats.humanity.value;
      void onUpdateActor(
        {
          system: {
            ...sys,
            stats: {
              ...sys.stats,
              emp: { ...currentEmp, max: clamped },
            },
            derivedStats: {
              ...sys.derivedStats,
              humanity: {
                ...sys.derivedStats.humanity,
                value: nextHumValue,
              },
            },
          },
        },
        true,
      );
      return;
    }

    if (key === "luck") {
      const currentLuck = sys.stats.luck;
      if (clamped === currentLuck.max) return;
      const wasFullLuck = currentLuck.value >= currentLuck.max;
      const nextLuckVal = wasFullLuck
        ? clamped
        : Math.min(currentLuck.value, clamped);
      void onUpdateActor(
        {
          system: {
            ...sys,
            stats: {
              ...sys.stats,
              luck: { value: nextLuckVal, max: clamped },
            },
          },
        },
        true,
      );
      return;
    }

    const current = sys.stats[key];
    if (clamped === current.value) return;
    void onUpdateActor(
      {
        system: {
          ...sys,
          stats: {
            ...sys.stats,
            [key]: { value: clamped },
          },
        },
      },
      true,
    );
  };

  const handleSetActiveRole = (roleName: string) => {
    void onUpdateActor(
      {
        system: {
          ...sys,
          roleInfo: {
            ...sys.roleInfo,
            activeRole: roleName,
          },
        },
      },
      false,
    );
  };

  return (
    <div class="cpr-m3-stack">
      <section class="cpr-m3-section">
        <div class="cpr-m3-section-head">
          <h3 class="cpr-m3-eyebrow">
            {editingStats
              ? "Atributos base (modo edición)"
              : "Atributos (toca para tirar 1d10 + STAT)"}
          </h3>
          <button
            type="button"
            class={
              editingStats
                ? "cpr-m3-filter-chip is-active"
                : "cpr-m3-filter-chip"
            }
            onClick={() => setEditingStats((v) => !v)}
          >
            <CprIcon name={editingStats ? "check" : "edit"} size={12} />
            <span>{editingStats ? "Listo" : "Editar atributos"}</span>
          </button>
        </div>

        <div class="cpr-m3-stats-grid">
          {STAT_ORDER.map((key) => {
            const label = STAT_LABELS[key];
            const isEmp = key === "emp";
            const isLuck = key === "luck";

            const baseInputVal = isEmp
              ? sys.stats.emp.max
              : isLuck
                ? sys.stats.luck.max
                : sys.stats[key].value;

            if (editingStats) {
              return (
                <div key={key} class="cpr-m3-stat-tile">
                  <span class="cpr-m3-stat-abbr">
                    {label}
                    {isEmp || isLuck ? " MÁX" : ""}
                  </span>
                  <input
                    type="number"
                    min={0}
                    max={20}
                    class="cpr-m3-num"
                    defaultValue={String(baseInputVal)}
                    key={`${key}-edit-${baseInputVal}`}
                    aria-label={`${label} base`}
                    onBlur={(e) =>
                      updateBaseStat(
                        key,
                        (e.currentTarget as HTMLInputElement).value,
                      )
                    }
                    onKeyDown={(e) => {
                      if (e.key === "Enter") {
                        (e.currentTarget as HTMLInputElement).blur();
                      }
                    }}
                  />
                  <span class="cpr-m3-stat-base">
                    {isEmp
                      ? `efec. ${derived.effectiveStats.emp}`
                      : isLuck
                        ? `actual ${sys.stats.luck.value}`
                        : `efec. ${derived.effectiveStats[key]}`}
                  </span>
                </div>
              );
            }

            const effVal = isLuck
              ? sys.stats.luck.value
              : derived.effectiveStats[key];
            const compareBase = isEmp
              ? derived.effectiveStats.empMax
              : isLuck
                ? derived.effectiveStats.luckMax
                : sys.stats[key].value;

            const numClass =
              !isLuck && effVal < compareBase
                ? "cpr-m3-stat-num cpr-m3-stat-num--penalized"
                : !isLuck && effVal > compareBase
                  ? "cpr-m3-stat-num cpr-m3-stat-num--buffed"
                  : "cpr-m3-stat-num";

            const subText = isLuck
              ? `máx ${derived.effectiveStats.luckMax}`
              : isEmp
                ? `máx ${derived.effectiveStats.empMax}`
                : effVal !== compareBase
                  ? `base ${compareBase}`
                  : `+${effVal}`;

            return (
              <button
                key={key}
                type="button"
                class="cpr-m3-stat-tile"
                title={`Tirar ${label} (1d10 + ${effVal})`}
                onClick={() => onRollPreview(label, `1d10 + ${effVal}`)}
              >
                <span class="cpr-m3-stat-abbr">{label}</span>
                <span class={numClass}>{effVal}</span>
                <span class="cpr-m3-stat-base">{subText}</span>
              </button>
            );
          })}
        </div>
      </section>

      <section class="cpr-m3-section">
        <h3 class="cpr-m3-eyebrow">Derivados y contabilidad</h3>
        <div class="cpr-m3-card cpr-m3-card--compact">
          <div class="cpr-m3-flex-between">
            <div class="cpr-m3-badges">
              <span class="cpr-m3-badge">Caminar: {derived.walk} m</span>
              <span class="cpr-m3-badge">Correr: {derived.run} m</span>
              <span class="cpr-m3-badge">
                Herida grave: {derived.seriouslyWounded} HP
              </span>
              {derived.woundStateMod !== 0 ? (
                <span class="cpr-m3-badge cpr-m3-badge--danger">
                  Herida: {derived.woundStateMod} acciones
                </span>
              ) : null}
              {derived.encumbrance.totalWeight > 0 ? (
                <span class="cpr-m3-badge">
                  Carga: {derived.encumbrance.totalWeight}
                </span>
              ) : null}
            </div>

            <div class="cpr-m3-flex-wrap">
              <button
                type="button"
                class="cpr-m3-btn cpr-m3-btn--secondary cpr-m3-btn--sm"
                onClick={() => onOpenLedger("wealth")}
              >
                <span>Eurobucks ({sys.wealth.value ?? 0} eb)</span>
              </button>
              <button
                type="button"
                class="cpr-m3-btn cpr-m3-btn--low cpr-m3-btn--sm"
                onClick={() => onOpenLedger("improvementPoints")}
              >
                <span>IP ({sys.improvementPoints.value ?? 0})</span>
              </button>
              <button
                type="button"
                class="cpr-m3-btn cpr-m3-btn--low cpr-m3-btn--sm"
                onClick={() => onOpenLedger("reputation")}
              >
                <span>Reputación ({sys.reputation.value ?? 0})</span>
              </button>
            </div>
          </div>
        </div>
      </section>

      <RoleSection
        roles={roles}
        activeRoleName={sys.roleInfo.activeRole}
        onSetActiveRole={handleSetActiveRole}
        onCreateRole={onCreateRole}
        onDeleteItem={onDeleteItem}
        onOpenItem={onOpenItem}
        onRoleRoll={onRoleRoll}
      />
    </div>
  );
}
