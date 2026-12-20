import type { ClientExtensionAPI } from "@rollforge/extension-api";
import type { Document } from "@rollforge/protocol";
import { h } from "../../host";
import type { CprCharacterSystem } from "../../shared/datamodels";
import { CprIcon, WoundStateIcon } from "./CprIcon";
import type { LedgerField } from "./LedgerModal";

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

export interface LeftPaneProps {
  api: ClientExtensionAPI;
  actor: Document<CprCharacterSystem>;
  filterText: string;
  onFilterChange: (value: string) => void;
  onUpdateActor: (
    patch: Partial<Document<CprCharacterSystem>>,
    recalculateDerived?: boolean,
  ) => Promise<void>;
  onOpenLedger: (field: LedgerField) => void;
  onRecalcHp: () => void;
  onRecalcHumanity: () => void;
  onRollPreview: (title: string, formula: string) => void;
}

export function LeftPane({
  api,
  actor,
  filterText,
  onFilterChange,
  onUpdateActor,
  onOpenLedger,
  onRecalcHp,
  onRecalcHumanity,
  onRollPreview,
}: LeftPaneProps) {
  const sys = actor.system;
  const ImagePicker = api.ui.imagePicker;
  const currentBodySp = sys.externalData.currentArmorBody.value ?? 0;
  const currentHeadSp = sys.externalData.currentArmorHead.value ?? 0;
  const isHardened = currentBodySp >= 11 || currentHeadSp >= 11;

  const commitNumber = (
    current: number,
    raw: string,
    apply: (next: number) => Partial<CprCharacterSystem>,
    recalculate = true,
  ) => {
    const parsed = Number.parseInt(raw, 10);
    if (!Number.isFinite(parsed) || parsed === current) return;
    void onUpdateActor(
      { system: { ...sys, ...apply(parsed) } },
      recalculate,
    );
  };

  const handleRecalcHp = () => {
    onRecalcHp();
  };

  const handleRecalcHumanity = () => {
    onRecalcHumanity();
  };

  const handleDeathSavePenalty = (delta: number | "reset") => {
    const currentPenalty = sys.derivedStats.deathSave.penalty;
    const nextPenalty = delta === "reset" ? 0 : Math.max(0, currentPenalty + delta);
    const nextDeathSave = {
      ...sys.derivedStats.deathSave,
      penalty: nextPenalty,
      value: nextPenalty + sys.derivedStats.deathSave.basePenalty,
    };
    void onUpdateActor(
      { system: { ...sys, derivedStats: { ...sys.derivedStats, deathSave: nextDeathSave } } },
      true,
    );
  };

  return (
    <div class="left-pane">
      <div class="actor-details text-normal text-center">
        {/* Image */}
        <div class="actor-details-image">
          <ImagePicker
            value={actor.img ?? null}
            onChange={(dataUrl) => {
              void onUpdateActor(dataUrl ? { img: dataUrl } : { img: "" }, false);
            }}
            compact
            label={actor.name}
          />
          {isHardened ? (
            <span class="overlay" title="Armored (SP 11+)">
              <CprIcon name="shield" size={20} />
            </span>
          ) : null}
        </div>

        {/* Handle */}
        <div class="actor-details-handle text-hero text-large text-padding-sides-smallest">
          <input
            type="text"
            value={actor.name}
            placeholder="Handle"
            onChange={(e) => {
              const nextName = (e.currentTarget as HTMLInputElement).value.trim();
              if (nextName && nextName !== actor.name) {
                void onUpdateActor({ name: nextName }, false);
              }
            }}
          />
        </div>

        {/* Role */}
        <div class="actor-details-role text-semi text-padding-sides-smallest">
          <input
            type="text"
            value={sys.roleInfo.activeRole}
            placeholder="Role"
            onChange={(e) => {
              const nextRole = (e.currentTarget as HTMLInputElement).value;
              if (nextRole !== sys.roleInfo.activeRole) {
                void onUpdateActor(
                  { system: { ...sys, roleInfo: { ...sys.roleInfo, activeRole: nextRole } } },
                  false,
                );
              }
            }}
          />
        </div>

        {/* Hit Points */}
        <div class="actor-details-hp">
          <div class="actor-details-hp-title text-semi text-padding-sides-smallest">
            <a
              class="calculate-hp"
              title="Recalculate Max HP"
              onClick={handleRecalcHp}
            >
              Hit Points
            </a>
          </div>
          <div class="actor-details-hp-current text-right text-padding-left-smallest">
            <input
              class="text-center"
              type="text"
              value={String(sys.derivedStats.hp.value)}
              onChange={(e) =>
                commitNumber(
                  sys.derivedStats.hp.value,
                  (e.currentTarget as HTMLInputElement).value,
                  (val) => ({
                    derivedStats: {
                      ...sys.derivedStats,
                      hp: { ...sys.derivedStats.hp, value: val },
                    },
                  }),
                )
              }
            />
          </div>
          <div class="actor-details-hp-of">/</div>
          <div class="actor-details-hp-max text-left text-padding-left-smaller">
            <input
              class="text-center"
              type="text"
              value={String(sys.derivedStats.hp.max)}
              onChange={(e) =>
                commitNumber(
                  sys.derivedStats.hp.max,
                  (e.currentTarget as HTMLInputElement).value,
                  (val) => ({
                    derivedStats: {
                      ...sys.derivedStats,
                      hp: { ...sys.derivedStats.hp, max: val },
                    },
                  }),
                )
              }
            />
          </div>
        </div>

        {/* Humanity */}
        <div class="actor-details-humanity">
          <div class="actor-details-humanity-title text-semi text-padding-sides-smallest">
            <a
              class="calculate-humanity"
              title="Recalculate Max Humanity"
              onClick={handleRecalcHumanity}
            >
              Humanity
            </a>
          </div>
          <div class="actor-details-humanity-current text-right text-padding-left-smallest">
            <input
              class="width-full"
              type="text"
              value={String(sys.derivedStats.humanity.value)}
              onChange={(e) =>
                commitNumber(
                  sys.derivedStats.humanity.value,
                  (e.currentTarget as HTMLInputElement).value,
                  (val) => ({
                    derivedStats: {
                      ...sys.derivedStats,
                      humanity: { ...sys.derivedStats.humanity, value: val },
                    },
                  }),
                )
              }
            />
          </div>
          <div class="actor-details-humanity-of">/</div>
          <div class="actor-details-humanity-max text-left text-padding-left-smaller">
            <input
              class="width-full"
              type="text"
              value={String(sys.derivedStats.humanity.max)}
              onChange={(e) =>
                commitNumber(
                  sys.derivedStats.humanity.max,
                  (e.currentTarget as HTMLInputElement).value,
                  (val) => ({
                    derivedStats: {
                      ...sys.derivedStats,
                      humanity: { ...sys.derivedStats.humanity, max: val },
                    },
                  }),
                )
              }
            />
          </div>
        </div>

        {/* Wound State */}
        <div class="actor-details-wound-state">
          <div class="actor-details-wound-state-title text-semi text-padding-sides-smallest">
            Wound State
          </div>
          <div class="actor-details-wound-state-value">
            <WoundStateIcon state={sys.derivedStats.currentWoundState} />
          </div>
        </div>

        {/* Death Save */}
        <div class="actor-details-death-save">
          <div class="actor-details-death-save-title text-semi">
            <a
              class="rollable"
              title="Roll Death Save"
              onClick={() =>
                onRollPreview(
                  "Death Save",
                  `1d10 vs BODY (${sys.stats.body.value}) + Penalty (${sys.derivedStats.deathSave.value})`,
                )
              }
            >
              Death Save
            </a>
          </div>
          <div class="actor-details-death-save-reset">
            <a
              class="reset-deathsave-value"
              title="Reset Death Save Penalty"
              onClick={() => handleDeathSavePenalty("reset")}
            >
              <CprIcon name="rotate-left" size={11} />
            </a>
          </div>
          <div
            class="actor-details-death-save-value"
            title={`Penalty: ${sys.derivedStats.deathSave.penalty} | Critical Injury Penalty: ${sys.derivedStats.deathSave.basePenalty}`}
          >
            {sys.derivedStats.deathSave.value}
          </div>
          <div class="actor-details-death-save-actions">
            <a
              class="increase-deathsave-value"
              title="Increase Death Save Penalty"
              onClick={() => handleDeathSavePenalty(1)}
            >
              <CprIcon name="circle-up" size={12} />
            </a>
            <a
              class="decrease-deathsave-value"
              title="Decrease Death Save Penalty"
              onClick={() => handleDeathSavePenalty(-1)}
            >
              <CprIcon name="circle-down" size={12} />
            </a>
          </div>
        </div>

        {/* Improvement Points */}
        <div class="actor-details-improvement-points">
          <div class="actor-details-improvement-points-title text-semi text-padding-sides-smallest">
            I.P.
          </div>
          <div class="actor-details-improvement-points-value">
            {sys.improvementPoints.value.toLocaleString()}
          </div>
          <div class="actor-details-improvement-points-actions">
            <a
              class="improvement-points-open-ledger"
              title="Open Improvement Points Ledger"
              onClick={() => onOpenLedger("improvementPoints")}
            >
              <CprIcon name="note" size={12} />
            </a>
          </div>
          <div class="actor-details-wound-state-blank" />
        </div>

        {/* Reputation */}
        <div class="actor-details-reputation">
          <div class="actor-details-reputation-facedown text-padding-sides-smallest">
            <a
              class="rollable text-padding-left-smaller"
              title="Roll Facedown (COOL + Reputation + 1d10)"
              onClick={() =>
                onRollPreview(
                  "Facedown",
                  `1d10 + COOL (${sys.stats.cool.value}) + Rep (${sys.reputation.value})`,
                )
              }
            >
              <CprIcon name="facedown" size={12} />
            </a>
          </div>
          <div class="actor-details-reputation-title text-semi text-padding-sides-smallest">
            Rep
          </div>
          <div class="actor-details-reputation-value">{sys.reputation.value}</div>
          <div class="actor-details-reputation-actions">
            <a
              class="reputation-open-ledger"
              title="Open Reputation Ledger"
              onClick={() => onOpenLedger("reputation")}
            >
              <CprIcon name="note" size={12} />
            </a>
          </div>
          <div class="actor-details-reputation-blank" />
        </div>

        {/* Eurobucks */}
        <div class="actor-details-eurobucks">
          <div class="actor-details-eurobucks-title text-semi text-padding-sides-smallest">
            Eurobucks
          </div>
          <div class="actor-details-eurobucks-value">
            {sys.wealth.value.toLocaleString()} eb
          </div>
          <div class="actor-details-eurobucks-ledger">
            <a
              class="eurobucks-open-ledger"
              title="Open Eurobucks Ledger"
              onClick={() => onOpenLedger("wealth")}
            >
              <CprIcon name="note" size={12} />
            </a>
          </div>
        </div>

        {/* Filter */}
        <div class="actor-details-filter">
          <div class="actor-details-filter-box text-left">
            <input
              class="filter-contents"
              type="text"
              value={filterText}
              onInput={(e) => onFilterChange((e.currentTarget as HTMLInputElement).value)}
              placeholder="Filter..."
            />
          </div>
          <div class="actor-details-filter-actions">
            <a
              title="Clear filter"
              onClick={() => onFilterChange("")}
            >
              <CprIcon name="xmark" size={12} />
            </a>
          </div>
        </div>
      </div>

      {/* Stats column */}
      <div class="actor-stats">
        {STAT_ORDER.map((statKey) => {
          const stat = sys.stats[statKey];
          const hasMax = "max" in stat;
          return (
            <div key={statKey} class="actor-stats-stat text-normal text-center">
              <div class="actor-stats-title text-semi">
                <a
                  class="rollable"
                  title={`Roll ${STAT_LABELS[statKey]} (${stat.value})`}
                  onClick={() =>
                    onRollPreview(STAT_LABELS[statKey], `1d10 + ${stat.value}`)
                  }
                >
                  {STAT_LABELS[statKey]}
                </a>
              </div>
              {!hasMax ? (
                <div class="actor-stats-value">
                  <input
                    type="text"
                    value={String(stat.value)}
                    onChange={(e) =>
                      commitNumber(
                        stat.value,
                        (e.currentTarget as HTMLInputElement).value,
                        (val) => ({
                          stats: {
                            ...sys.stats,
                            [statKey]: { value: val },
                          },
                        }),
                      )
                    }
                  />
                </div>
              ) : (
                <div class="actor-stats-of flexrow">
                  <div class="actor-stats-of-min text-right">
                    <input
                      type="text"
                      value={String(stat.value)}
                      onChange={(e) =>
                        commitNumber(
                          stat.value,
                          (e.currentTarget as HTMLInputElement).value,
                          (val) => ({
                            stats: {
                              ...sys.stats,
                              [statKey]: { ...stat, value: val },
                            },
                          }),
                        )
                      }
                    />
                  </div>
                  <div class="actor-stats-of-sep">/</div>
                  <div class="actor-stats-of-max text-left">
                    <input
                      type="text"
                      value={String(stat.max)}
                      onChange={(e) =>
                        commitNumber(
                          stat.max,
                          (e.currentTarget as HTMLInputElement).value,
                          (val) => ({
                            stats: {
                              ...sys.stats,
                              [statKey]: { ...stat, max: val },
                            },
                          }),
                        )
                      }
                    />
                  </div>
                </div>
              )}
            </div>
          );
        })}
      </div>
    </div>
  );
}
