import { Fragment, h } from "../../host";
import type { CprItemType } from "../../shared/datamodels";

export interface ItemFieldProps {
  type: CprItemType;
  system: Record<string, any>;
  onPatch: (patch: Record<string, unknown>) => void;
}

export function SettingRow({
  label,
  children,
}: {
  label: string;
  children: unknown;
}) {
  return (
    <li class="item flexrow">
      <div class="item flexrow setting-name text-nowrap">{label}</div>
      <div class="item flexrow setting-value text-nowrap item-end">{children}</div>
    </li>
  );
}

export function CheckboxToggle({
  checked,
  onToggle,
}: {
  checked: boolean;
  onToggle: () => void;
}) {
  return (
    <a class="item-checkbox" onClick={onToggle}>
      <i class={`far ${checked ? "fa-check-circle" : "fa-circle"}`} />
    </a>
  );
}

export function ItemMixinFields({ type, system, onPatch }: ItemFieldProps) {
  const hasPhysical = "brand" in system && "concealable" in system;
  const hasValuable = "price" in system && typeof system.price === "object";
  const hasEquippable = "equipped" in system;
  const hasElectronic = "isElectronic" in system;
  const hasInstallable =
    "installedItems" in system && typeof system.installedItems === "object";
  const hasLoadable =
    "magazine" in system && typeof system.magazine === "object";
  const hasStackable = "amount" in system && typeof system.amount === "number";
  const hasAttackable =
    "attackmod" in system &&
    "damage" in system &&
    !(type === "cpr-cyberware" && !system.isWeapon) &&
    !(type === "cpr-item-upgrade" && !system.modifiers?.attackmod);

  return (
    <>
      {hasPhysical ? (
        <>
          <SettingRow label="Brand">
            <input
              type="text"
              value={system.brand ?? ""}
              onChange={(e) =>
                onPatch({ brand: (e.currentTarget as HTMLInputElement).value })
              }
            />
          </SettingRow>
          <SettingRow label="Concealable">
            <CheckboxToggle
              checked={Boolean(system.concealable?.concealable)}
              onToggle={() =>
                onPatch({
                  concealable: {
                    ...(system.concealable ?? {}),
                    concealable: !system.concealable?.concealable,
                  },
                })
              }
            />
          </SettingRow>
        </>
      ) : null}

      {hasValuable ? (
        <SettingRow label="Price (eb)">
          <input
            type="number"
            value={Number(system.price?.market ?? 0)}
            onChange={(e) =>
              onPatch({
                price: {
                  ...(system.price ?? {}),
                  market: Number((e.currentTarget as HTMLInputElement).value) || 0,
                },
              })
            }
          />
        </SettingRow>
      ) : null}

      {hasEquippable ? (
        <SettingRow label="Equipped">
          <select
            value={system.equipped ?? "owned"}
            onChange={(e) =>
              onPatch({
                equipped: (e.currentTarget as HTMLSelectElement).value,
              })
            }
          >
            <option value="owned">Owned</option>
            <option value="carried">Carried</option>
            <option value="equipped">Equipped</option>
          </select>
        </SettingRow>
      ) : null}

      {hasStackable ? (
        <SettingRow label="Amount">
          <input
            type="number"
            min={0}
            value={Number(system.amount ?? 1)}
            onChange={(e) =>
              onPatch({
                amount: Number((e.currentTarget as HTMLInputElement).value) || 0,
              })
            }
          />
        </SettingRow>
      ) : null}

      {hasElectronic ? (
        <SettingRow label="Electronic">
          <CheckboxToggle
            checked={Boolean(system.isElectronic)}
            onToggle={() =>
              onPatch({ isElectronic: !system.isElectronic })
            }
          />
        </SettingRow>
      ) : null}

      {hasInstallable ? (
        <>
          <SettingRow label="Install Slots">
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
          <SettingRow label="Allows Installed Items">
            <CheckboxToggle
              checked={Boolean(system.installedItems?.allowed)}
              onToggle={() =>
                onPatch({
                  installedItems: {
                    ...(system.installedItems ?? { list: [], slots: 0, usedSlots: 0 }),
                    allowed: !system.installedItems?.allowed,
                  },
                })
              }
            />
          </SettingRow>
        </>
      ) : null}

      {hasLoadable ? (
        <>
          <SettingRow label="Magazine">
            <div class="flexrow" style={{ gap: "4px", alignItems: "center" }}>
              <input
                type="number"
                min={0}
                value={Number(system.magazine?.value ?? 0)}
                onChange={(e) =>
                  onPatch({
                    magazine: {
                      ...(system.magazine ?? {}),
                      value: Number((e.currentTarget as HTMLInputElement).value) || 0,
                    },
                  })
                }
              />
              <span>/</span>
              <input
                type="number"
                min={0}
                value={Number(system.magazine?.max ?? 0)}
                onChange={(e) =>
                  onPatch({
                    magazine: {
                      ...(system.magazine ?? {}),
                      max: Number((e.currentTarget as HTMLInputElement).value) || 0,
                    },
                  })
                }
              />
            </div>
          </SettingRow>
          <SettingRow label="Ammo Type">
            <input
              type="text"
              value={system.ammoVariety?.join(", ") ?? ""}
              onChange={(e) =>
                onPatch({
                  ammoVariety: (e.currentTarget as HTMLInputElement).value
                    .split(",")
                    .map((s) => s.trim())
                    .filter(Boolean),
                })
              }
            />
          </SettingRow>
        </>
      ) : null}

      {hasAttackable ? (
        <>
          <SettingRow label="Attack Mod">
            <input
              type="number"
              value={Number(system.attackmod ?? 0)}
              onChange={(e) =>
                onPatch({
                  attackmod: Number((e.currentTarget as HTMLInputElement).value) || 0,
                })
              }
            />
          </SettingRow>
          <SettingRow label="Damage">
            <input
              type="text"
              value={system.damage ?? "1d6"}
              onChange={(e) =>
                onPatch({ damage: (e.currentTarget as HTMLInputElement).value })
              }
            />
          </SettingRow>
          <SettingRow label="ROF">
            <input
              type="number"
              min={1}
              value={Number(system.rof ?? 1)}
              onChange={(e) =>
                onPatch({
                  rof: Number((e.currentTarget as HTMLInputElement).value) || 1,
                })
              }
            />
          </SettingRow>
          <SettingRow label="Weapon Skill">
            <input
              type="text"
              value={system.weaponSkill ?? ""}
              onChange={(e) =>
                onPatch({ weaponSkill: (e.currentTarget as HTMLInputElement).value })
              }
            />
          </SettingRow>
          <SettingRow label="Weapon Type">
            <input
              type="text"
              value={system.weaponType ?? ""}
              onChange={(e) =>
                onPatch({ weaponType: (e.currentTarget as HTMLInputElement).value })
              }
            />
          </SettingRow>
          {"handsReq" in system ? (
            <SettingRow label="Hands Required">
              <input
                type="number"
                min={0}
                max={2}
                value={Number(system.handsReq ?? 1)}
                onChange={(e) =>
                  onPatch({
                    handsReq: Number((e.currentTarget as HTMLInputElement).value) || 0,
                  })
                }
              />
            </SettingRow>
          ) : null}
          <SettingRow label="Ranged">
            <CheckboxToggle
              checked={Boolean(system.isRanged)}
              onToggle={() => onPatch({ isRanged: !system.isRanged })}
            />
          </SettingRow>
          <SettingRow label="Can Ignore Armor">
            <CheckboxToggle
              checked={Boolean(system.canIgnoreArmor)}
              onToggle={() =>
                onPatch({ canIgnoreArmor: !system.canIgnoreArmor })
              }
            />
          </SettingRow>
          {system.canIgnoreArmor ? (
            <>
              <SettingRow label="Ignore Armor %">
                <input
                  type="number"
                  min={0}
                  max={100}
                  value={Number(system.ignoreArmorPercent ?? 0)}
                  onChange={(e) =>
                    onPatch({
                      ignoreArmorPercent:
                        Number((e.currentTarget as HTMLInputElement).value) || 0,
                    })
                  }
                />
              </SettingRow>
              <SettingRow label="Ignore Below SP">
                <input
                  type="number"
                  min={0}
                  value={Number(system.ignoreBelowSP ?? 0)}
                  onChange={(e) =>
                    onPatch({
                      ignoreBelowSP:
                        Number((e.currentTarget as HTMLInputElement).value) || 0,
                    })
                  }
                />
              </SettingRow>
            </>
          ) : null}
        </>
      ) : null}
    </>
  );
}
