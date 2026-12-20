import { h } from "../../host";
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
  const hasPhysical =
    "weight" in system && "concealable" in system && "brand" in system;
  const hasValuable = "price" in system && typeof system.price === "object";
  const hasEquippable = "equipped" in system;
  const hasElectronic = "isElectronic" in system;
  const hasInstallable = "isInstalled" in system && "installedItems" in system;
  const hasLoadable =
    "magazine" in system &&
    typeof system.magazine === "object" &&
    "ammoData" in system;
  const hasStackable = "amount" in system && !("max" in (system.amount ?? {}));
  const hasUpgradable = "isUpgraded" in system && "upgrades" in system;
  const hasAttackable =
    "attackmod" in system &&
    "damage" in system &&
    !(type === "cpr-cyberware" && !system.isWeapon) &&
    !(type === "cpr-item-upgrade" && !system.modifiers?.attackable);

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
          <SettingRow label="Weight">
            <input
              type="number"
              value={Number(system.weight ?? 0)}
              onChange={(e) =>
                onPatch({
                  weight: Number((e.currentTarget as HTMLInputElement).value) || 0,
                })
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

      {hasUpgradable ? (
        <SettingRow label="Upgradable Slots">
          <input
            type="number"
            min={0}
            value={Number(system.slots ?? 0)}
            onChange={(e) =>
              onPatch({
                slots: Number((e.currentTarget as HTMLInputElement).value) || 0,
              })
            }
          />
        </SettingRow>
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
          <SettingRow label="Can Hold">
            <CheckboxToggle
              checked={Boolean(system.canHold)}
              onToggle={() => onPatch({ canHold: !system.canHold })}
            />
          </SettingRow>
          <SettingRow label="Ranged">
            <CheckboxToggle
              checked={Boolean(system.isRanged)}
              onToggle={() => onPatch({ isRanged: !system.isRanged })}
            />
          </SettingRow>
          <SettingRow label="Ignore Armor (SP)">
            <CheckboxToggle
              checked={Boolean(system.ignoresArmor)}
              onToggle={() => onPatch({ ignoresArmor: !system.ignoresArmor })}
            />
          </SettingRow>
        </>
      ) : null}
    </>
  );
}
