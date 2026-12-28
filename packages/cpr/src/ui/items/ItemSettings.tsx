import { Fragment, h } from "../../host";
import { CPR_CYBERWARE_TYPES } from "../../shared/coreDefaults";
import type { CprItemType } from "../../shared/datamodels";
import { CheckboxToggle, ItemMixinFields, SettingRow } from "./ItemMixinFields";

interface ItemSettingsProps {
  name: string;
  type: CprItemType;
  system: Record<string, any>;
  onRename: (name: string) => void;
  onPatch: (patch: Record<string, unknown>) => void;
}

const STAT_OPTIONS = [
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

const ROLE_STAT_OPTIONS = ["--", ...STAT_OPTIONS];

const UPGRADE_MODIFIER_KEYS: ReadonlyArray<{ key: string; label: string }> = [
  { key: "attackmod", label: "Attack Mod" },
  { key: "damage", label: "Damage" },
  { key: "rof", label: "ROF" },
  { key: "magazine", label: "Magazine" },
  { key: "slots", label: "Install Slots" },
  { key: "bodySp", label: "Body SP" },
  { key: "headSp", label: "Head SP" },
  { key: "shieldHp", label: "Shield HP" },
  { key: "sdp", label: "Vehicle SDP" },
  { key: "seats", label: "Vehicle Seats" },
  { key: "speedCombat", label: "Combat Speed" },
];

const SKILL_CATEGORIES = [
  "awarenessSkills",
  "bodySkills",
  "controlSkills",
  "educationSkills",
  "fightingSkills",
  "performanceSkills",
  "rangedweaponSkills",
  "socialSkills",
  "techniqueSkills",
];

function TypeSpecificSettings({
  type,
  system,
  onPatch,
}: {
  type: CprItemType;
  system: Record<string, any>;
  onPatch: (patch: Record<string, unknown>) => void;
}) {
  switch (type) {
    case "cpr-weapon":
      return (
        <>
          <SettingRow label="Autofire">
            <input
              type="number"
              min={0}
              value={Number(system.fireModes?.autoFire ?? 0)}
              onChange={(e) =>
                onPatch({
                  fireModes: {
                    ...(system.fireModes ?? {}),
                    autoFire: Number((e.currentTarget as HTMLInputElement).value) || 0,
                  },
                })
              }
            />
          </SettingRow>
          <SettingRow label="Suppressive Fire">
            <CheckboxToggle
              checked={Boolean(system.fireModes?.suppressiveFire)}
              onToggle={() =>
                onPatch({
                  fireModes: {
                    ...(system.fireModes ?? {}),
                    suppressiveFire: !system.fireModes?.suppressiveFire,
                  },
                })
              }
            />
          </SettingRow>
          <SettingRow label="DV Table">
            <input
              type="text"
              value={system.dvTable ?? ""}
              onChange={(e) =>
                onPatch({ dvTable: (e.currentTarget as HTMLInputElement).value })
              }
            />
          </SettingRow>
          <SettingRow label="Crit Fail Effect">
            <input
              type="text"
              value={system.critFailEffect ?? ""}
              onChange={(e) =>
                onPatch({
                  critFailEffect: (e.currentTarget as HTMLInputElement).value,
                })
              }
            />
          </SettingRow>
        </>
      );

    case "cpr-armor":
      return (
        <>
          <SettingRow label="Head Location">
            <CheckboxToggle
              checked={Boolean(system.isHeadLocation)}
              onToggle={() =>
                onPatch({ isHeadLocation: !system.isHeadLocation })
              }
            />
          </SettingRow>
          {system.isHeadLocation ? (
            <>
              <SettingRow label="Head SP">
                <input
                  type="number"
                  min={0}
                  value={Number(system.headLocation?.sp ?? 0)}
                  onChange={(e) =>
                    onPatch({
                      headLocation: {
                        ...(system.headLocation ?? { ablation: 0 }),
                        sp: Number((e.currentTarget as HTMLInputElement).value) || 0,
                      },
                    })
                  }
                />
              </SettingRow>
              <SettingRow label="Head Ablation">
                <input
                  type="number"
                  min={0}
                  value={Number(system.headLocation?.ablation ?? 0)}
                  onChange={(e) =>
                    onPatch({
                      headLocation: {
                        ...(system.headLocation ?? { sp: 0 }),
                        ablation:
                          Number((e.currentTarget as HTMLInputElement).value) || 0,
                      },
                    })
                  }
                />
              </SettingRow>
            </>
          ) : null}

          <SettingRow label="Body Location">
            <CheckboxToggle
              checked={Boolean(system.isBodyLocation)}
              onToggle={() =>
                onPatch({ isBodyLocation: !system.isBodyLocation })
              }
            />
          </SettingRow>
          {system.isBodyLocation ? (
            <>
              <SettingRow label="Body SP">
                <input
                  type="number"
                  min={0}
                  value={Number(system.bodyLocation?.sp ?? 0)}
                  onChange={(e) =>
                    onPatch({
                      bodyLocation: {
                        ...(system.bodyLocation ?? { ablation: 0 }),
                        sp: Number((e.currentTarget as HTMLInputElement).value) || 0,
                      },
                    })
                  }
                />
              </SettingRow>
              <SettingRow label="Body Ablation">
                <input
                  type="number"
                  min={0}
                  value={Number(system.bodyLocation?.ablation ?? 0)}
                  onChange={(e) =>
                    onPatch({
                      bodyLocation: {
                        ...(system.bodyLocation ?? { sp: 0 }),
                        ablation:
                          Number((e.currentTarget as HTMLInputElement).value) || 0,
                      },
                    })
                  }
                />
              </SettingRow>
            </>
          ) : null}

          <SettingRow label="Shield">
            <CheckboxToggle
              checked={Boolean(system.isShield)}
              onToggle={() => onPatch({ isShield: !system.isShield })}
            />
          </SettingRow>
          {system.isShield ? (
            <SettingRow label="Shield HP">
              <div class="flexrow" style={{ gap: "4px", alignItems: "center" }}>
                <input
                  type="number"
                  min={0}
                  value={Number(system.shieldHitPoints?.value ?? 0)}
                  onChange={(e) =>
                    onPatch({
                      shieldHitPoints: {
                        ...(system.shieldHitPoints ?? { max: 0 }),
                        value:
                          Number((e.currentTarget as HTMLInputElement).value) || 0,
                      },
                    })
                  }
                />
                <span>/</span>
                <input
                  type="number"
                  min={0}
                  value={Number(system.shieldHitPoints?.max ?? 0)}
                  onChange={(e) =>
                    onPatch({
                      shieldHitPoints: {
                        ...(system.shieldHitPoints ?? { value: 0 }),
                        max: Number((e.currentTarget as HTMLInputElement).value) || 0,
                      },
                    })
                  }
                />
              </div>
            </SettingRow>
          ) : null}

          <SettingRow label="Armor Penalty">
            <input
              type="number"
              value={Number(system.penalty ?? 0)}
              onChange={(e) =>
                onPatch({
                  penalty: Number((e.currentTarget as HTMLInputElement).value) || 0,
                })
              }
            />
          </SettingRow>
        </>
      );

    case "cpr-ammo":
      return (
        <>
          <SettingRow label="Ammo Variety">
            <input
              type="text"
              value={system.variety ?? "medPistol"}
              onChange={(e) =>
                onPatch({ variety: (e.currentTarget as HTMLInputElement).value })
              }
            />
          </SettingRow>
          <SettingRow label="Ammo Type">
            <input
              type="text"
              value={system.type ?? "basic"}
              onChange={(e) =>
                onPatch({ type: (e.currentTarget as HTMLInputElement).value })
              }
            />
          </SettingRow>
          <SettingRow label="Override Damage">
            <input
              type="text"
              value={system.overrides?.damage?.value ?? ""}
              placeholder="none"
              onChange={(e) =>
                onPatch({
                  overrides: {
                    ...(system.overrides ?? {}),
                    damage: {
                      ...(system.overrides?.damage ?? {}),
                      mode: (e.currentTarget as HTMLInputElement).value
                        ? "set"
                        : "none",
                      value: (e.currentTarget as HTMLInputElement).value,
                    },
                  },
                })
              }
            />
          </SettingRow>
          <SettingRow label="Override Autofire">
            <input
              type="number"
              value={Number(system.overrides?.autofire?.value ?? -1)}
              onChange={(e) => {
                const v = Number((e.currentTarget as HTMLInputElement).value);
                onPatch({
                  overrides: {
                    ...(system.overrides ?? {}),
                    autofire: {
                      ...(system.overrides?.autofire ?? {}),
                      mode: v >= 0 ? "set" : "none",
                      value: v,
                    },
                  },
                });
              }}
            />
          </SettingRow>
        </>
      );

    case "cpr-cyberware":
      return (
        <>
          <SettingRow label="Cyberware Type">
            <select
              value={system.type ?? "cyberArm"}
              onChange={(e) =>
                onPatch({ type: (e.currentTarget as HTMLSelectElement).value })
              }
            >
              {CPR_CYBERWARE_TYPES.map((ct) => (
                <option key={ct.type} value={ct.type}>
                  {ct.label}
                </option>
              ))}
            </select>
          </SettingRow>
          <SettingRow label="Foundational">
            <CheckboxToggle
              checked={Boolean(system.isFoundational)}
              onToggle={() =>
                onPatch({ isFoundational: !system.isFoundational })
              }
            />
          </SettingRow>
          <SettingRow label="Humanity Loss (Static)">
            <input
              type="number"
              min={0}
              value={Number(system.humanityLoss?.static ?? 0)}
              onChange={(e) =>
                onPatch({
                  humanityLoss: {
                    ...(system.humanityLoss ?? { roll: "0" }),
                    static:
                      Number((e.currentTarget as HTMLInputElement).value) || 0,
                  },
                })
              }
            />
          </SettingRow>
          <SettingRow label="Humanity Loss (Roll)">
            <input
              type="text"
              value={system.humanityLoss?.roll ?? "0"}
              onChange={(e) =>
                onPatch({
                  humanityLoss: {
                    ...(system.humanityLoss ?? { static: 0 }),
                    roll: (e.currentTarget as HTMLInputElement).value,
                  },
                })
              }
            />
          </SettingRow>
          <SettingRow label="Size (Slots)">
            <input
              type="number"
              min={0}
              value={Number(system.size ?? 1)}
              onChange={(e) =>
                onPatch({
                  size: Number((e.currentTarget as HTMLInputElement).value) || 0,
                })
              }
            />
          </SettingRow>
          <SettingRow label="Is Weapon">
            <CheckboxToggle
              checked={Boolean(system.isWeapon)}
              onToggle={() => onPatch({ isWeapon: !system.isWeapon })}
            />
          </SettingRow>
        </>
      );

    case "cpr-cyberdeck":
      return (
        <SettingRow label="Program Slots">
          <input
            type="number"
            min={0}
            value={Number(system.installedItems?.slots ?? 0)}
            onChange={(e) =>
              onPatch({
                installedItems: {
                  ...(system.installedItems ?? { allowed: true, list: [], usedSlots: 0 }),
                  slots: Number((e.currentTarget as HTMLInputElement).value) || 0,
                },
              })
            }
          />
        </SettingRow>
      );

    case "cpr-program":
      return (
        <>
          <SettingRow label="Class">
            <select
              value={system.class ?? "booster"}
              onChange={(e) =>
                onPatch({ class: (e.currentTarget as HTMLSelectElement).value })
              }
            >
              <option value="booster">Booster</option>
              <option value="defender">Defender</option>
              <option value="attacker">Attacker</option>
              <option value="antipersonnel">Anti-Personnel Black ICE</option>
              <option value="antiprogram">Anti-Program Black ICE</option>
            </select>
          </SettingRow>
          <SettingRow label="Size">
            <input
              type="number"
              min={0}
              value={Number(system.size ?? 1)}
              onChange={(e) =>
                onPatch({
                  size: Number((e.currentTarget as HTMLInputElement).value) || 0,
                })
              }
            />
          </SettingRow>
          <SettingRow label="PER / SPD / ATK / DEF">
            <div class="flexrow" style={{ gap: "4px" }}>
              {(["per", "spd", "atk", "def"] as const).map((k) => (
                <input
                  key={k}
                  type="number"
                  title={k.toUpperCase()}
                  value={Number(system[k] ?? 0)}
                  onChange={(e) =>
                    onPatch({
                      [k]: Number((e.currentTarget as HTMLInputElement).value) || 0,
                    })
                  }
                />
              ))}
            </div>
          </SettingRow>
          <SettingRow label="REZ">
            {(() => {
              const rawRez = system.rez as
                | { value?: number; max?: number; transactions?: unknown[] }
                | number
                | undefined;
              const rezObj =
                rawRez && typeof rawRez === "object"
                  ? {
                      value: Number(rawRez.value ?? 0) || 0,
                      max: Number(rawRez.max ?? 0) || 0,
                      transactions: Array.isArray(rawRez.transactions)
                        ? rawRez.transactions
                        : [],
                    }
                  : {
                      value:
                        typeof rawRez === "number" && Number.isFinite(rawRez)
                          ? rawRez
                          : 0,
                      max:
                        typeof rawRez === "number" && Number.isFinite(rawRez)
                          ? rawRez
                          : 0,
                      transactions: [],
                    };
              return (
                <div class="flexrow" style={{ gap: "4px", alignItems: "center" }}>
                  <input
                    type="number"
                    min={0}
                    title="REZ Value"
                    value={rezObj.value}
                    onChange={(e) => {
                      const nextVal = Math.max(
                        0,
                        Number((e.currentTarget as HTMLInputElement).value) || 0,
                      );
                      onPatch({
                        rez: { ...rezObj, value: nextVal },
                      });
                    }}
                  />
                  <span>/</span>
                  <input
                    type="number"
                    min={0}
                    title="REZ Max"
                    value={rezObj.max}
                    onChange={(e) => {
                      const nextMax = Math.max(
                        0,
                        Number((e.currentTarget as HTMLInputElement).value) || 0,
                      );
                      onPatch({
                        rez: {
                          ...rezObj,
                          max: nextMax,
                          value: Math.min(rezObj.value, nextMax),
                        },
                      });
                    }}
                  />
                </div>
              );
            })()}
          </SettingRow>
          <SettingRow label="Damage (Standard)">
            <input
              type="text"
              value={system.damage?.standard ?? "1d6"}
              onChange={(e) =>
                onPatch({
                  damage: {
                    ...(system.damage ?? { blackIce: "" }),
                    standard: (e.currentTarget as HTMLInputElement).value,
                  },
                })
              }
            />
          </SettingRow>
          <SettingRow label="Damage (Black ICE)">
            <input
              type="text"
              value={system.damage?.blackIce ?? ""}
              onChange={(e) =>
                onPatch({
                  damage: {
                    ...(system.damage ?? { standard: "1d6" }),
                    blackIce: (e.currentTarget as HTMLInputElement).value,
                  },
                })
              }
            />
          </SettingRow>
          <SettingRow label="Rezzed">
            <CheckboxToggle
              checked={Boolean(system.isRezzed)}
              onToggle={() => onPatch({ isRezzed: !system.isRezzed })}
            />
          </SettingRow>
        </>
      );

    case "cpr-skill":
      return (
        <>
          <SettingRow label="Category">
            <select
              value={system.category ?? "awarenessSkills"}
              onChange={(e) =>
                onPatch({
                  category: (e.currentTarget as HTMLSelectElement).value,
                })
              }
            >
              {SKILL_CATEGORIES.map((c) => (
                <option key={c} value={c}>
                  {c}
                </option>
              ))}
            </select>
          </SettingRow>
          <SettingRow label="Stat">
            <select
              value={system.stat ?? "int"}
              onChange={(e) =>
                onPatch({ stat: (e.currentTarget as HTMLSelectElement).value })
              }
            >
              {STAT_OPTIONS.map((st) => (
                <option key={st} value={st}>
                  {st.toUpperCase()}
                </option>
              ))}
            </select>
          </SettingRow>
          <SettingRow label="Level">
            <input
              type="number"
              min={0}
              value={Number(system.level ?? 0)}
              onChange={(e) =>
                onPatch({
                  level: Number((e.currentTarget as HTMLInputElement).value) || 0,
                })
              }
            />
          </SettingRow>
          <SettingRow label="Difficulty">
            <select
              value={system.difficulty ?? "typical"}
              onChange={(e) =>
                onPatch({
                  difficulty: (e.currentTarget as HTMLSelectElement).value,
                })
              }
            >
              <option value="typical">Typical (x1)</option>
              <option value="difficult">Difficult (x2)</option>
            </select>
          </SettingRow>
          <SettingRow label="Basic Skill">
            <CheckboxToggle
              checked={Boolean(system.basic)}
              onToggle={() => onPatch({ basic: !system.basic })}
            />
          </SettingRow>
        </>
      );

    case "cpr-role": {
      const abilities: Array<Record<string, any>> = Array.isArray(system.abilities)
        ? system.abilities
        : [];

      const updateAbility = (idx: number, patch: Record<string, unknown>) => {
        const next = abilities.map((ab, i) => (i === idx ? { ...ab, ...patch } : ab));
        onPatch({ abilities: next });
      };

      const addAbility = () => {
        onPatch({
          abilities: [
            ...abilities,
            {
              name: "Nueva sub-habilidad",
              rank: 0,
              multiplier: 1,
              hasRoll: true,
              stat: "--",
              skill: "--",
              bonuses: [],
              universalBonuses: [],
              description: "",
            },
          ],
        });
      };

      const removeAbility = (idx: number) => {
        onPatch({ abilities: abilities.filter((_, i) => i !== idx) });
      };

      return (
        <>
          <SettingRow label="Main Role Ability">
            <input
              type="text"
              value={system.mainRoleAbility ?? ""}
              onChange={(e) =>
                onPatch({
                  mainRoleAbility: (e.currentTarget as HTMLInputElement).value,
                })
              }
            />
          </SettingRow>
          <SettingRow label="Rank">
            <input
              type="number"
              min={0}
              max={10}
              value={Number(system.rank ?? 0)}
              onChange={(e) =>
                onPatch({
                  rank: Number((e.currentTarget as HTMLInputElement).value) || 0,
                })
              }
            />
          </SettingRow>
          <SettingRow label="Has Roll">
            <CheckboxToggle
              checked={Boolean(system.hasRoll)}
              onChange={(v) => onPatch({ hasRoll: v })}
            />
          </SettingRow>
          <SettingRow label="Add Role Ability Rank">
            <CheckboxToggle
              checked={system.addRoleAbilityRank !== false}
              onChange={(v) => onPatch({ addRoleAbilityRank: v })}
            />
          </SettingRow>
          <SettingRow label="Stat">
            <select
              value={system.stat ?? "--"}
              onChange={(e) =>
                onPatch({ stat: (e.currentTarget as HTMLSelectElement).value })
              }
            >
              {ROLE_STAT_OPTIONS.map((st) => (
                <option key={st} value={st}>
                  {st === "--" ? "--" : st.toUpperCase()}
                </option>
              ))}
            </select>
          </SettingRow>
          <SettingRow label="Skill">
            <input
              type="text"
              value={system.skill ?? "--"}
              onChange={(e) =>
                onPatch({ skill: (e.currentTarget as HTMLInputElement).value })
              }
            />
          </SettingRow>
          <SettingRow label="Bonus Ratio">
            <input
              type="number"
              min={0}
              step={0.5}
              value={Number(system.bonusRatio ?? 1)}
              onChange={(e) =>
                onPatch({
                  bonusRatio:
                    Number((e.currentTarget as HTMLInputElement).value) || 0,
                })
              }
            />
          </SettingRow>
          <SettingRow label="Situational">
            <CheckboxToggle
              checked={Boolean(system.isSituational)}
              onChange={(v) => onPatch({ isSituational: v })}
            />
          </SettingRow>
          <SettingRow label="On By Default">
            <CheckboxToggle
              checked={Boolean(system.onByDefault)}
              onChange={(v) => onPatch({ onByDefault: v })}
            />
          </SettingRow>

          <li class="item" style={{ gridColumn: "1 / -1", padding: "0.4rem 0" }}>
            <div
              class="flexrow"
              style={{ justifyContent: "space-between", alignItems: "center", marginBottom: "0.4rem" }}
            >
              <span class="text-semi">Sub-habilidades de Rol ({abilities.length})</span>
              <button
                type="button"
                class="cpr-m3-btn cpr-m3-btn--tonal cpr-m3-btn--sm"
                onClick={addAbility}
              >
                + Añadir sub-habilidad
              </button>
            </div>
            {abilities.map((ab, idx) => (
              <div
                key={idx}
                style={{
                  display: "grid",
                  gridTemplateColumns: "1.4fr 0.6fr 0.6fr 0.7fr 1fr auto",
                  gap: "0.35rem",
                  alignItems: "center",
                  marginBottom: "0.35rem",
                }}
              >
                <input
                  type="text"
                  placeholder="Nombre"
                  value={ab.name ?? ""}
                  onChange={(e) =>
                    updateAbility(idx, { name: (e.currentTarget as HTMLInputElement).value })
                  }
                />
                <input
                  type="number"
                  min={0}
                  title="Rank"
                  value={Number(ab.rank ?? 0)}
                  onChange={(e) =>
                    updateAbility(idx, {
                      rank: Number((e.currentTarget as HTMLInputElement).value) || 0,
                    })
                  }
                />
                <input
                  type="number"
                  min={0}
                  step={0.5}
                  title="Multiplier"
                  value={Number(ab.multiplier ?? 1)}
                  onChange={(e) =>
                    updateAbility(idx, {
                      multiplier: Number((e.currentTarget as HTMLInputElement).value) || 1,
                    })
                  }
                />
                <select
                  value={ab.stat ?? "--"}
                  onChange={(e) =>
                    updateAbility(idx, { stat: (e.currentTarget as HTMLSelectElement).value })
                  }
                >
                  {ROLE_STAT_OPTIONS.map((st) => (
                    <option key={st} value={st}>
                      {st === "--" ? "--" : st.toUpperCase()}
                    </option>
                  ))}
                </select>
                <input
                  type="text"
                  placeholder="Skill"
                  value={ab.skill ?? "--"}
                  onChange={(e) =>
                    updateAbility(idx, { skill: (e.currentTarget as HTMLInputElement).value })
                  }
                />
                <button
                  type="button"
                  class="cpr-m3-btn cpr-m3-btn--danger cpr-m3-btn--sm"
                  title="Eliminar sub-habilidad"
                  onClick={() => removeAbility(idx)}
                >
                  ×
                </button>
              </div>
            ))}
          </li>
        </>
      );
    }

    case "cpr-critical-injury":
      return (
        <>
          <SettingRow label="Location">
            <select
              value={system.location ?? "body"}
              onChange={(e) =>
                onPatch({
                  location: (e.currentTarget as HTMLSelectElement).value,
                })
              }
            >
              <option value="body">Body</option>
              <option value="head">Head</option>
            </select>
          </SettingRow>
          <SettingRow label="Quick Fix (First Aid DV)">
            <input
              type="number"
              min={0}
              value={Number(system.quickFix?.dvFirstAid ?? 0)}
              onChange={(e) =>
                onPatch({
                  quickFix: {
                    ...(system.quickFix ?? { type: "firstAid", dvParamedic: 0 }),
                    dvFirstAid:
                      Number((e.currentTarget as HTMLInputElement).value) || 0,
                  },
                })
              }
            />
          </SettingRow>
          <SettingRow label="Quick Fix (Paramedic DV)">
            <input
              type="number"
              min={0}
              value={Number(system.quickFix?.dvParamedic ?? 0)}
              onChange={(e) =>
                onPatch({
                  quickFix: {
                    ...(system.quickFix ?? { type: "firstAid", dvFirstAid: 0 }),
                    dvParamedic:
                      Number((e.currentTarget as HTMLInputElement).value) || 0,
                  },
                })
              }
            />
          </SettingRow>
          <SettingRow label="Treatment (Paramedic DV)">
            <input
              type="number"
              min={0}
              value={Number(system.treatment?.dvParamedic ?? 0)}
              onChange={(e) =>
                onPatch({
                  treatment: {
                    ...(system.treatment ?? { type: "paramedic", dvSurgery: 0 }),
                    dvParamedic:
                      Number((e.currentTarget as HTMLInputElement).value) || 0,
                  },
                })
              }
            />
          </SettingRow>
          <SettingRow label="Treatment (Surgery DV)">
            <input
              type="number"
              min={0}
              value={Number(system.treatment?.dvSurgery ?? 0)}
              onChange={(e) =>
                onPatch({
                  treatment: {
                    ...(system.treatment ?? { type: "paramedic", dvParamedic: 0 }),
                    dvSurgery:
                      Number((e.currentTarget as HTMLInputElement).value) || 0,
                  },
                })
              }
            />
          </SettingRow>
          <SettingRow label="Death Save Increase">
            <CheckboxToggle
              checked={Boolean(system.deathSaveIncrease)}
              onToggle={() =>
                onPatch({ deathSaveIncrease: !system.deathSaveIncrease })
              }
            />
          </SettingRow>
        </>
      );

    case "cpr-drug":
      return (
        <SettingRow label="Consumed">
          <input
            type="text"
            value={String(system.consumed ?? "None")}
            onChange={(e) =>
              onPatch({ consumed: (e.currentTarget as HTMLInputElement).value })
            }
          />
        </SettingRow>
      );

    case "cpr-gear":
      return (
        <SettingRow label="Gear Type">
          <input
            type="text"
            value={String(system.gearType ?? "general")}
            onChange={(e) =>
              onPatch({ gearType: (e.currentTarget as HTMLInputElement).value })
            }
          />
        </SettingRow>
      );

    case "cpr-clothing":
      return (
        <>
          <SettingRow label="Style">
            <input
              type="text"
              value={system.style ?? ""}
              onChange={(e) =>
                onPatch({ style: (e.currentTarget as HTMLInputElement).value })
              }
            />
          </SettingRow>
          <SettingRow label="Type">
            <input
              type="text"
              value={system.type ?? ""}
              onChange={(e) =>
                onPatch({ type: (e.currentTarget as HTMLInputElement).value })
              }
            />
          </SettingRow>
        </>
      );

    case "cpr-item-upgrade": {
      const modifiers: Record<string, any> = system.modifiers ?? {};
      const patchMod = (modKey: string, modPatch: Record<string, unknown>) => {
        const cur = modifiers[modKey] ?? {
          type: "modifier",
          value: null,
          isSituational: false,
          onByDefault: false,
        };
        onPatch({
          modifiers: {
            ...modifiers,
            [modKey]: { ...cur, ...modPatch },
          },
        });
      };

      return (
        <>
          <SettingRow label="Upgrade Target Type">
            <select
              value={system.type ?? "weapon"}
              onChange={(e) =>
                onPatch({ type: (e.currentTarget as HTMLSelectElement).value })
              }
            >
              <option value="weapon">Weapon</option>
              <option value="armor">Armor</option>
              <option value="cyberware">Cyberware</option>
              <option value="cyberdeck">Cyberdeck</option>
              <option value="clothing">Clothing</option>
              <option value="gear">Gear</option>
              <option value="vehicle">Vehicle</option>
            </select>
          </SettingRow>
          <SettingRow label="Size (Slots)">
            <input
              type="number"
              min={0}
              value={Number(system.size ?? 1)}
              onChange={(e) =>
                onPatch({
                  size: Number((e.currentTarget as HTMLInputElement).value) || 0,
                })
              }
            />
          </SettingRow>
          <SettingRow label="Secondary Weapon Configured">
            <CheckboxToggle
              checked={Boolean(modifiers.secondaryWeapon?.configured)}
              onChange={(v) =>
                onPatch({
                  modifiers: {
                    ...modifiers,
                    secondaryWeapon: { configured: v },
                  },
                })
              }
            />
          </SettingRow>

          <li class="item" style={{ gridColumn: "1 / -1", padding: "0.4rem 0" }}>
            <div class="text-semi" style={{ marginBottom: "0.35rem" }}>
              Modificadores de mejora
            </div>
            <div style={{ display: "flex", flexDirection: "column", gap: "0.3rem" }}>
              {UPGRADE_MODIFIER_KEYS.map(({ key, label }) => {
                const mod = modifiers[key] ?? {
                  type: "modifier",
                  value: null,
                  isSituational: false,
                  onByDefault: false,
                };
                return (
                  <div
                    key={key}
                    style={{
                      display: "grid",
                      gridTemplateColumns: "1.1fr 0.8fr 0.7fr auto auto",
                      gap: "0.35rem",
                      alignItems: "center",
                      fontSize: "0.75rem",
                    }}
                  >
                    <span>{label}</span>
                    <select
                      value={mod.type ?? "modifier"}
                      onChange={(e) =>
                        patchMod(key, {
                          type: (e.currentTarget as HTMLSelectElement).value,
                        })
                      }
                    >
                      <option value="modifier">Modifier (+)</option>
                      <option value="override">Override (=)</option>
                    </select>
                    <input
                      type="number"
                      placeholder="—"
                      value={mod.value === null || mod.value === undefined ? "" : String(mod.value)}
                      onChange={(e) => {
                        const raw = (e.currentTarget as HTMLInputElement).value.trim();
                        patchMod(key, {
                          value: raw === "" ? null : Number(raw) || 0,
                        });
                      }}
                    />
                    <label style={{ display: "inline-flex", alignItems: "center", gap: "0.2rem" }}>
                      <input
                        type="checkbox"
                        checked={Boolean(mod.isSituational)}
                        onChange={(e) =>
                          patchMod(key, {
                            isSituational: (e.currentTarget as HTMLInputElement).checked,
                          })
                        }
                      />
                      <span>Sit.</span>
                    </label>
                    <label style={{ display: "inline-flex", alignItems: "center", gap: "0.2rem" }}>
                      <input
                        type="checkbox"
                        checked={Boolean(mod.onByDefault)}
                        disabled={!mod.isSituational}
                        onChange={(e) =>
                          patchMod(key, {
                            onByDefault: (e.currentTarget as HTMLInputElement).checked,
                          })
                        }
                      />
                      <span>Def.</span>
                    </label>
                  </div>
                );
              })}
            </div>
          </li>
        </>
      );
    }

    case "cpr-vehicle":
      return (
        <>
          <SettingRow label="SDP">
            <input
              type="number"
              min={0}
              value={Number(system.sdp ?? 0)}
              onChange={(e) =>
                onPatch({
                  sdp: Number((e.currentTarget as HTMLInputElement).value) || 0,
                })
              }
            />
          </SettingRow>
          <SettingRow label="Seats">
            <input
              type="number"
              min={0}
              value={Number(system.seats ?? 1)}
              onChange={(e) =>
                onPatch({
                  seats: Number((e.currentTarget as HTMLInputElement).value) || 0,
                })
              }
            />
          </SettingRow>
          <SettingRow label="Combat Speed (MOVE)">
            <input
              type="number"
              min={0}
              value={Number(system.speedCombat ?? 0)}
              onChange={(e) =>
                onPatch({
                  speedCombat:
                    Number((e.currentTarget as HTMLInputElement).value) || 0,
                })
              }
            />
          </SettingRow>
          <SettingRow label="Narrative Speed">
            <input
              type="text"
              value={system.speedNarrative ?? ""}
              onChange={(e) =>
                onPatch({
                  speedNarrative: (e.currentTarget as HTMLInputElement).value,
                })
              }
            />
          </SettingRow>
        </>
      );

    case "cpr-netarch": {
      const floors = Array.isArray(system.floors) ? system.floors : [];
      return (
        <>
          <SettingRow label="Floors">
            <span>{floors.length}</span>
          </SettingRow>
          {floors.map((f: any, idx: number) => (
            <SettingRow key={idx} label={`Floor ${f.floor ?? idx + 1}`}>
              <div class="flexrow" style={{ gap: "4px" }}>
                <input
                  type="text"
                  value={f.content ?? ""}
                  onChange={(e) => {
                    const next = [...floors];
                    next[idx] = {
                      ...f,
                      content: (e.currentTarget as HTMLInputElement).value,
                    };
                    onPatch({ floors: next });
                  }}
                />
                <input
                  type="number"
                  title="DV"
                  style={{ width: "4rem" }}
                  value={Number(f.dv ?? 0)}
                  onChange={(e) => {
                    const next = [...floors];
                    next[idx] = {
                      ...f,
                      dv: Number((e.currentTarget as HTMLInputElement).value) || 0,
                    };
                    onPatch({ floors: next });
                  }}
                />
              </div>
            </SettingRow>
          ))}
          <SettingRow label="Add Floor">
            <a
              onClick={() =>
                onPatch({
                  floors: [
                    ...floors,
                    {
                      floor: String(floors.length + 1),
                      branch: "a",
                      content: "Password",
                      dv: 6,
                      blackice: "",
                      description: "",
                    },
                  ],
                })
              }
            >
              <i class="fas fa-circle-plus text-padding-right" />
              Add Floor
            </a>
          </SettingRow>
        </>
      );
    }
  }
}

export function ItemSettings({
  name,
  type,
  system,
  onRename,
  onPatch,
}: ItemSettingsProps) {
  const sources: Array<{ book: string; page: number }> = Array.isArray(
    system.sources,
  )
    ? system.sources
    : [];

  return (
    <div class="item-settings-tab">
      <div class="item-settings-section">
        <div class="tab item-settings-grid">
          <ol class="items-list">
            <SettingRow label="Name">
              <input
                type="text"
                value={name}
                onChange={(e) =>
                  onRename((e.currentTarget as HTMLInputElement).value)
                }
              />
            </SettingRow>

            {sources.map((src, index) => (
              <div key={index}>
                <SettingRow label="Source Book">
                  <input
                    type="text"
                    value={src.book ?? ""}
                    placeholder="CP:R"
                    onChange={(e) => {
                      const next = [...sources];
                      next[index] = {
                        ...src,
                        book: (e.currentTarget as HTMLInputElement).value,
                      };
                      onPatch({ sources: next });
                    }}
                  />
                </SettingRow>
                <SettingRow label="Source Page">
                  <div class="flexrow" style={{ gap: "6px", alignItems: "center" }}>
                    <input
                      type="number"
                      value={Number(src.page ?? 0)}
                      placeholder="123"
                      onChange={(e) => {
                        const next = [...sources];
                        next[index] = {
                          ...src,
                          page:
                            Number((e.currentTarget as HTMLInputElement).value) || 0,
                        };
                        onPatch({ sources: next });
                      }}
                    />
                    <a
                      onClick={() =>
                        onPatch({
                          sources: sources.filter((_, i) => i !== index),
                        })
                      }
                    >
                      <i class="fas fa-trash-can" />
                    </a>
                  </div>
                </SettingRow>
              </div>
            ))}

            <li class="item flexrow">
              <div class="item flexrow setting-value text-nowrap">
                <a
                  onClick={() =>
                    onPatch({ sources: [...sources, { book: "", page: 0 }] })
                  }
                >
                  <i class="fas fa-circle-plus text-padding-right" />
                  Add Source
                </a>
              </div>
            </li>

            {"quality" in system ? (
              <SettingRow label="Quality">
                <select
                  value={system.quality ?? "standard"}
                  onChange={(e) =>
                    onPatch({
                      quality: (e.currentTarget as HTMLSelectElement).value,
                    })
                  }
                >
                  <option value="poor">Poor</option>
                  <option value="standard">Standard</option>
                  <option value="excellent">Excellent</option>
                </select>
              </SettingRow>
            ) : null}

            <SettingRow label="Ignored by Browser">
              <CheckboxToggle
                checked={Boolean(system.ignoredByBrowser)}
                onToggle={() =>
                  onPatch({ ignoredByBrowser: !system.ignoredByBrowser })
                }
              />
            </SettingRow>

            <ItemMixinFields type={type} system={system} onPatch={onPatch} />
            <TypeSpecificSettings type={type} system={system} onPatch={onPatch} />
          </ol>
        </div>
      </div>
    </div>
  );
}
