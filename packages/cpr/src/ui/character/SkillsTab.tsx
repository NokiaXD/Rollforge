import type { Document } from "@rollforge/protocol";
import { h, useState } from "../../host";
import type { CprCharacterSystem, CprSkillSystem } from "../../shared/datamodels";
import { CprIcon } from "./CprIcon";

const LEFT_CATEGORIES = [
  { key: "awarenessSkills", label: "Awareness" },
  { key: "bodySkills", label: "Body" },
  { key: "controlSkills", label: "Control" },
  { key: "educationSkills", label: "Education" },
] as const;

const RIGHT_CATEGORIES = [
  { key: "fightingSkills", label: "Fighting" },
  { key: "performanceSkills", label: "Performance" },
  { key: "rangedweaponSkills", label: "Ranged Weapon" },
  { key: "socialSkills", label: "Social" },
  { key: "techniqueSkills", label: "Technique" },
] as const;

const STAT_SHORT: Record<string, string> = {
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

export interface SkillsTabProps {
  actor: Document<CprCharacterSystem>;
  skills: readonly Document<CprSkillSystem>[];
  filterText: string;
  onUpdateItem: (itemId: string, systemPatch: Record<string, unknown>) => Promise<void>;
  onDeleteItem: (itemId: string) => Promise<void>;
  onCreateSkill: (category: string) => Promise<void>;
  onOpenItem: (itemId: string) => void;
  onRollPreview: (title: string, formula: string) => void;
}

export function SkillsTab({
  actor,
  skills,
  filterText,
  onUpdateItem,
  onDeleteItem,
  onCreateSkill,
  onOpenItem,
  onRollPreview,
}: SkillsTabProps) {
  const [collapsed, setCollapsed] = useState<Record<string, boolean>>({});
  const [showFavoritesOnly, setShowFavoritesOnly] = useState<Record<string, boolean>>({});

  const normalizedFilter = filterText.trim().toLowerCase();

  const toggleCollapse = (category: string) => {
    setCollapsed((prev) => ({ ...prev, [category]: !prev[category] }));
  };

  const toggleFavoritesMode = (category: string, e: Event) => {
    e.stopPropagation();
    setShowFavoritesOnly((prev) => ({ ...prev, [category]: !prev[category] }));
  };

  const renderCategory = (catKey: string, catLabel: string) => {
    const isCollapsed = Boolean(collapsed[catKey]);
    const favOnly = Boolean(showFavoritesOnly[catKey]);
    const shortKey = catKey.replace(/Skills$/, "");
    const categorySkills = skills
      .filter((s) => s.system.category === catKey || s.system.category === shortKey)
      .filter((s) => !normalizedFilter || s.name.toLowerCase().includes(normalizedFilter))
      .sort((a, b) => a.name.localeCompare(b.name));

    return (
      <div key={catKey} class="collapsible">
        <li class="items-header flexrow collapsible">
          <span
            class="item-name text-padding-left-smallest expand-button"
            title="Toggle category"
            onClick={() => toggleCollapse(catKey)}
          >
            {catLabel}{" "}
            <CprIcon name={isCollapsed ? "plus" : "minus"} size={10} />
          </span>
          <span class="item-detail skill-mod-value text-center">Mod</span>
          <span class="item-detail skill-level text-center">LVL</span>
          <span class="item-detail skill-base text-center">Base</span>
          <span
            class="item-detail skill-favorite text-nowrap text-center toggle-section-visibility"
            title={favOnly ? "Show all skills" : "Show favorites only"}
            onClick={(e) => toggleFavoritesMode(catKey, e)}
          >
            <CprIcon name={favOnly ? "eye-slash" : "eye"} size={12} />
          </span>
        </li>

        <ol class="items-list">
          {categorySkills.map((skill) => {
            const hiddenByCollapse = isCollapsed && !skill.system.favorite && !normalizedFilter;
            const hiddenByFav = favOnly && !skill.system.favorite && !normalizedFilter;
            if (hiddenByCollapse || hiddenByFav) return null;

            const statKey = skill.system.stat as keyof CprCharacterSystem["stats"];
            const statVal = actor.system.stats[statKey]?.value ?? 0;
            const modVal = skill.system.skillmod ?? 0;
            const baseVal = statVal + skill.system.level + modVal;

            return (
              <li
                key={skill.id}
                class={`item flexrow${skill.system.favorite ? " favorite" : ""}`}
                data-item-id={skill.id}
                data-skill-category={skill.system.category}
              >
                <div class="item-name text-nowrap flexrow">
                  <span class="text-pill text-semi text-smaller">
                    {STAT_SHORT[skill.system.stat] ?? skill.system.stat.toUpperCase()}
                  </span>
                  <a
                    class={`rollable${skill.system.basic ? " text-semi" : ""}`}
                    title={`Roll ${skill.name} (1d10 + ${baseVal})`}
                    onClick={() =>
                      onRollPreview(
                        skill.name,
                        `1d10 + ${baseVal} (${STAT_SHORT[skill.system.stat] ?? skill.system.stat} ${statVal} + LVL ${skill.system.level}${modVal ? ` + Mod ${modVal}` : ""})`,
                      )
                    }
                  >
                    {skill.name}
                    {skill.system.difficulty === "difficult" ? " (x2)" : ""}
                  </a>
                  {!skill.system.core ? (
                    <span class="cpr-inline-actions">
                      <a
                        class="item-edit skill-custom"
                        title="Edit custom skill"
                        onClick={() => onOpenItem(skill.id)}
                      >
                        <CprIcon name="edit" size={11} />
                      </a>
                      <a
                        class="item-action skill-custom"
                        title="Delete custom skill"
                        onClick={() => void onDeleteItem(skill.id)}
                      >
                        <CprIcon name="trash" size={11} />
                      </a>
                    </span>
                  ) : null}
                </div>

                <div
                  class={`item-detail skill-mod-value text-nowrap text-center${modVal === 0 ? " zero-not-visible" : ""}`}
                >
                  <span>{modVal >= 0 && modVal !== 0 ? `+${modVal}` : modVal}</span>
                </div>

                <div class="item-detail skill-level text-nowrap text-center">
                  <input
                    class="number skill-input"
                    type="text"
                    value={String(skill.system.level)}
                    onChange={(e) => {
                      const next = Number.parseInt(
                        (e.currentTarget as HTMLInputElement).value,
                        10,
                      );
                      if (Number.isFinite(next) && next !== skill.system.level) {
                        void onUpdateItem(skill.id, { level: next });
                      }
                    }}
                  />
                </div>

                <div class="item-detail skill-base text-nowrap text-center">{baseVal}</div>

                <div class="item-detail skill-favorite text-nowrap text-center">
                  <a
                    class="item-action"
                    title="Toggle favorite"
                    onClick={() =>
                      void onUpdateItem(skill.id, { favorite: !skill.system.favorite })
                    }
                  >
                    <CprIcon
                      name={skill.system.favorite ? "circle-check" : "circle"}
                      size={12}
                    />
                  </a>
                </div>
              </li>
            );
          })}

          {!isCollapsed ? (
            <li class="item flexrow cpr-add-skill-row">
              <a
                class="cpr-add-link"
                onClick={() => void onCreateSkill(catKey)}
                title={`Add custom skill in ${catLabel}`}
              >
                <CprIcon name="circle-plus" size={11} /> Add Custom Skill
              </a>
            </li>
          ) : null}
        </ol>
      </div>
    );
  };

  return (
    <div class="skills-tab">
      <div class="skills-container">
        <ol class="left-pane-skills items-list">
          {LEFT_CATEGORIES.map((c) => renderCategory(c.key, c.label))}
        </ol>
        <ol class="right-pane-skills items-list">
          {RIGHT_CATEGORIES.map((c) => renderCategory(c.key, c.label))}
        </ol>
      </div>
    </div>
  );
}
