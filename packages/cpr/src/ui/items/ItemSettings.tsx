import { h } from "../../host";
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

const CYBERWARE_TYPES = [
  "cyberAudioSuite",
  "cyberEye",
  "neuralWare",
  "cyberArm",
  "cyberLeg",
  "internalCyberware",
  "externalCyberware",
  "fashionware",
  "borgware",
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
              {CYBERWARE_TYPES.map((ct) => (
                <option key={ct} value={ct}>
                  {ct}
                </option>
              ))}
            </select>
          </SettingRow>
          <SettingRow label="Install Category">
            <select
              value={system.cyberwareType ?? "cyberarm"}
              onChange={(e) =>
                onPatch({
                  cyberwareType: (e.currentTarget as HTMLSelectElement).value,
                })
              }
            >
              <option value="cyberaudio">Cyberaudio</option>
              <option value="cyberoptic">Cyberoptic</option>
              <option value="neuralware">Neuralware</option>
              <option value="cyberarm">Cyberarm</option>
              <option value="cyberleg">Cyberleg</option>
              <option value="internal">Internal</option>
              <option value="external">External</option>
              <option value="fashionware">Fashionware</option>
              <option value="borgware">Borgware</option>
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
            <input
              type="number"
              min={0}
              value={Number(system.rez ?? 0)}
              onChange={(e) =>
                onPatch({
                  rez: Number((e.currentTarget as HTMLInputElement).value) || 0,
                })
              }
            />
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

    case "cpr-role":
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
              value={Number(system.rank ?? 0)}
              onChange={(e) =>
                onPatch({
                  rank: Number((e.currentTarget as HTMLInputElement).value) || 0,
                })
              }
            />
          </SettingRow>
          <SettingRow label="Stat">
            <select
              value={system.stat ?? "cool"}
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
          <SettingRow label="Multiplier">
            <input
              type="number"
              min={0.5}
              step={0.5}
              value={Number(system.multiplier ?? 1)}
              onChange={(e) =>
                onPatch({
                  multiplier:
                    Number((e.currentTarget as HTMLInputElement).value) || 1,
                })
              }
            />
          </SettingRow>
        </>
      );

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

    case "cpr-item-upgrade":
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
              <option value="cyberdeck">Cyberdeck</option>
              <option value="clothing">Clothing</option>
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
        </>
      );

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
