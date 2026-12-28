import type { Document } from "@rollforge/protocol";
import { h, useMemo, useState } from "../../host";
import type { CprStatKey } from "../../shared/coreDefaults";
import type { CprCharacterSystem, CprSkillSystem } from "../../shared/datamodels";
import type { CprDerivedComputation } from "../../shared/derived";
import { CprIcon } from "./CprIcon";

const CATEGORY_LABELS: Record<string, string> = {
  awarenessSkills: "Percepción",
  bodySkills: "Cuerpo",
  controlSkills: "Control",
  educationSkills: "Educación",
  fightingSkills: "Combate",
  performanceSkills: "Interpretación",
  rangedweaponSkills: "Armas a distancia",
  socialSkills: "Social",
  techniqueSkills: "Técnica",
};

const VALID_STATS: ReadonlySet<string> = new Set([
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
]);

function formatD10Formula(mod: number): string {
  if (mod === 0) return "1d10";
  return mod > 0 ? `1d10 + ${mod}` : `1d10 - ${Math.abs(mod)}`;
}

export interface SkillsSectionProps {
  actor: Document<CprCharacterSystem>;
  derived: CprDerivedComputation;
  skills: readonly Document<CprSkillSystem>[];
  filterText: string;
  onFilterChange: (value: string) => void;
  onUpdateItem: (itemId: string, systemPatch: Record<string, unknown>) => Promise<void>;
  onDeleteItem: (itemId: string) => Promise<void>;
  onCreateSkill: (category: string) => Promise<void>;
  onOpenItem: (itemId: string) => void;
  onRollPreview: (title: string, formula: string) => void;
}

export function SkillsSection({
  derived,
  skills,
  filterText,
  onFilterChange,
  onUpdateItem,
  onDeleteItem,
  onCreateSkill,
  onOpenItem,
  onRollPreview,
}: SkillsSectionProps) {
  const [selectedCategory, setSelectedCategory] = useState<string>("all");
  const [onlyTrained, setOnlyTrained] = useState<boolean>(false);
  const [editingLevels, setEditingLevels] = useState<boolean>(false);

  const query = filterText.trim().toLowerCase();

  const categories = useMemo(() => {
    const counts = new Map<string, number>();
    for (const key of Object.keys(CATEGORY_LABELS)) {
      counts.set(key, 0);
    }
    for (const sk of skills) {
      const cat = sk.system.category || "educationSkills";
      counts.set(cat, (counts.get(cat) ?? 0) + 1);
    }
    return Array.from(counts.entries())
      .filter(([, count]) => count > 0)
      .sort((a, b) =>
        (CATEGORY_LABELS[a[0]] ?? a[0]).localeCompare(CATEGORY_LABELS[b[0]] ?? b[0]),
      );
  }, [skills]);

  const grouped = useMemo(() => {
    const map = new Map<string, Document<CprSkillSystem>[]>();
    for (const sk of skills) {
      const cat = sk.system.category || "educationSkills";
      if (selectedCategory !== "all" && cat !== selectedCategory) continue;
      const level = sk.system.level ?? 0;
      const bonus = derived.skillBonuses[sk.name] ?? 0;
      if (onlyTrained && level <= 0 && bonus === 0) continue;
      if (query && !sk.name.toLowerCase().includes(query)) continue;
      const list = map.get(cat) ?? [];
      list.push(sk);
      map.set(cat, list);
    }
    for (const list of map.values()) {
      list.sort((a, b) => a.name.localeCompare(b.name));
    }
    return Array.from(map.entries()).sort((a, b) =>
      (CATEGORY_LABELS[a[0]] ?? a[0]).localeCompare(CATEGORY_LABELS[b[0]] ?? b[0]),
    );
  }, [skills, selectedCategory, onlyTrained, query, derived.skillBonuses]);

  const updateLevel = (skill: Document<CprSkillSystem>, nextLevel: number) => {
    const clamped = Math.max(0, Math.min(10, nextLevel));
    if (clamped === (skill.system.level ?? 0)) return;
    void onUpdateItem(skill.id, { level: clamped });
  };

  return (
    <div class="cpr-m3-stack">
      <div class="cpr-m3-toolbar">
        <div class="cpr-m3-search">
          <input
            type="search"
            class="cpr-m3-input"
            placeholder="Buscar habilidad…"
            value={filterText}
            onInput={(e) => onFilterChange((e.currentTarget as HTMLInputElement).value)}
          />
          {filterText ? (
            <button
              type="button"
              class="cpr-m3-icon-btn cpr-m3-icon-btn--xs cpr-m3-search-clear"
              aria-label="Limpiar búsqueda"
              onClick={() => onFilterChange("")}
            >
              <CprIcon name="xmark" size={13} />
            </button>
          ) : null}
        </div>

        <button
          type="button"
          class={onlyTrained ? "cpr-m3-filter-chip is-active" : "cpr-m3-filter-chip"}
          onClick={() => setOnlyTrained((v) => !v)}
        >
          <span>Entrenadas</span>
        </button>

        <button
          type="button"
          class={editingLevels ? "cpr-m3-filter-chip is-active" : "cpr-m3-filter-chip"}
          onClick={() => setEditingLevels((v) => !v)}
        >
          <CprIcon name={editingLevels ? "check" : "edit"} size={12} />
          <span>{editingLevels ? "Listo" : "Niveles"}</span>
        </button>

        <button
          type="button"
          class="cpr-m3-btn cpr-m3-btn--tonal cpr-m3-btn--sm"
          onClick={() =>
            void onCreateSkill(
              selectedCategory === "all" ? "educationSkills" : selectedCategory,
            )
          }
        >
          <CprIcon name="plus" size={12} />
          <span>Habilidad</span>
        </button>
      </div>

      <div class="cpr-m3-chips-scroll" role="tablist" aria-label="Categorías de habilidades">
        <button
          type="button"
          class={selectedCategory === "all" ? "cpr-m3-filter-chip is-active" : "cpr-m3-filter-chip"}
          onClick={() => setSelectedCategory("all")}
        >
          Todas ({skills.length})
        </button>
        {categories.map(([cat, count]) => (
          <button
            key={cat}
            type="button"
            class={selectedCategory === cat ? "cpr-m3-filter-chip is-active" : "cpr-m3-filter-chip"}
            onClick={() => setSelectedCategory(cat)}
          >
            {CATEGORY_LABELS[cat] ?? cat} ({count})
          </button>
        ))}
      </div>

      {grouped.length === 0 ? (
        <div class="cpr-m3-empty">No hay habilidades que coincidan con el filtro.</div>
      ) : (
        grouped.map(([cat, list]) => (
          <section key={cat} class="cpr-m3-section">
            <h3 class="cpr-m3-eyebrow">
              {CATEGORY_LABELS[cat] ?? cat} ({list.length})
            </h3>
            <div class="cpr-m3-list-card">
              {list.map((sk) => {
                const rawStat = (sk.system.stat || "int").toLowerCase();
                const statKey: CprStatKey = VALID_STATS.has(rawStat)
                  ? (rawStat as CprStatKey)
                  : "int";
                const effStat = derived.effectiveStats[statKey];
                const level = sk.system.level ?? 0;
                const skillBonus =
                  (derived.skillBonuses[sk.name] ?? 0) + derived.bonuses.allActions;
                const woundMod = derived.woundStateMod;
                const total = effStat + level + skillBonus + woundMod;

                return (
                  <div key={sk.id} class="cpr-m3-list-row">
                    <div class="cpr-m3-row-main">
                      <div class="cpr-m3-row-info">
                        <div class="cpr-m3-flex-wrap" style={{ gap: "0.35rem" }}>
                          <button
                            type="button"
                            class="cpr-m3-title-btn"
                            onClick={() => onOpenItem(sk.id)}
                          >
                            {sk.name}
                          </button>
                          {sk.system.difficulty === "difficult" ? (
                            <span class="cpr-m3-badge cpr-m3-badge--secondary" title="Habilidad difícil (coste IP ×2)">
                              ×2
                            </span>
                          ) : null}
                          {skillBonus !== 0 ? (
                            <span
                              class={
                                skillBonus > 0
                                  ? "cpr-m3-badge cpr-m3-badge--success"
                                  : "cpr-m3-badge cpr-m3-badge--warning"
                              }
                            >
                              {skillBonus > 0 ? `+${skillBonus}` : skillBonus} mod
                            </span>
                          ) : null}
                        </div>
                        <span class="cpr-m3-sub">
                          {statKey.toUpperCase()} {effStat} · NV {level}
                          {woundMod !== 0 ? ` · Herida ${woundMod}` : ""}
                        </span>
                      </div>
                    </div>

                    <div class="cpr-m3-row-actions">
                      {editingLevels ? (
                        <div class="cpr-m3-stepper">
                          <button
                            type="button"
                            class="cpr-m3-icon-btn cpr-m3-icon-btn--xs"
                            title="Bajar nivel"
                            aria-label={`Bajar nivel de ${sk.name}`}
                            disabled={level <= 0}
                            onClick={() => updateLevel(sk, level - 1)}
                          >
                            <CprIcon name="minus" size={11} />
                          </button>
                          <input
                            type="number"
                            min={0}
                            max={10}
                            class="cpr-m3-stepper-input"
                            defaultValue={String(level)}
                            key={`${sk.id}-lv-${level}`}
                            aria-label={`Nivel de ${sk.name}`}
                            onBlur={(e) => {
                              const v = Number.parseInt(
                                (e.currentTarget as HTMLInputElement).value,
                                10,
                              );
                              if (Number.isFinite(v)) updateLevel(sk, v);
                            }}
                            onKeyDown={(e) => {
                              if (e.key === "Enter") {
                                (e.currentTarget as HTMLInputElement).blur();
                              }
                            }}
                          />
                          <button
                            type="button"
                            class="cpr-m3-icon-btn cpr-m3-icon-btn--xs"
                            title="Subir nivel"
                            aria-label={`Subir nivel de ${sk.name}`}
                            disabled={level >= 10}
                            onClick={() => updateLevel(sk, level + 1)}
                          >
                            <CprIcon name="plus" size={11} />
                          </button>
                        </div>
                      ) : null}

                      <button
                        type="button"
                        class="cpr-m3-roll-pill"
                        title={`Tirar ${sk.name} (${formatD10Formula(total)})`}
                        onClick={() =>
                          onRollPreview(sk.name, formatD10Formula(total))
                        }
                      >
                        <CprIcon name="dice" size={12} />
                        <span>{total >= 0 ? `+${total}` : total}</span>
                      </button>

                      {editingLevels && !sk.system.core ? (
                        <button
                          type="button"
                          class="cpr-m3-icon-btn cpr-m3-icon-btn--danger"
                          title={`Eliminar ${sk.name}`}
                          aria-label={`Eliminar ${sk.name}`}
                          onClick={() => void onDeleteItem(sk.id)}
                        >
                          <CprIcon name="trash" size={14} />
                        </button>
                      ) : null}
                    </div>
                  </div>
                );
              })}
            </div>
          </section>
        ))
      )}
    </div>
  );
}
