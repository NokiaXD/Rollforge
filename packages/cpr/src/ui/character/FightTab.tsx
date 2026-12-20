import type { Document } from "@rollforge/protocol";
import { h } from "../../host";
import type {
  CprArmorSystem,
  CprCharacterSystem,
  CprCriticalInjurySystem,
  CprWeaponSystem,
} from "../../shared/datamodels";
import { CprIcon } from "./CprIcon";

export interface FightTabProps {
  actor: Document<CprCharacterSystem>;
  fightState: "Meatspace" | "Netspace";
  weapons: readonly Document<CprWeaponSystem>[];
  armors: readonly Document<CprArmorSystem>[];
  criticalInjuries: readonly Document<CprCriticalInjurySystem>[];
  cyberdecks: readonly Document[];
  programs: readonly Document[];
  onCreateInjury: () => Promise<void>;
  onDeleteItem: (itemId: string) => Promise<void>;
  onUpdateItem: (itemId: string, systemPatch: Record<string, unknown>) => Promise<void>;
  onSetActiveArmor: (location: "head" | "body" | "shield", armorId: string) => Promise<void>;
  onOpenItem: (itemId: string) => void;
  onRollPreview: (title: string, formula: string) => void;
}

export function FightTab({
  actor,
  fightState,
  weapons,
  armors,
  criticalInjuries,
  cyberdecks,
  programs,
  onCreateInjury,
  onDeleteItem,
  onUpdateItem,
  onSetActiveArmor,
  onOpenItem,
  onRollPreview,
}: FightTabProps) {
  const equippedWeapons = weapons.filter((w) => w.system.equipped === "equipped");
  const rangedWeapons = equippedWeapons
    .filter((w) => w.system.isRanged)
    .sort((a, b) => a.name.localeCompare(b.name));
  const meleeWeapons = equippedWeapons
    .filter((w) => !w.system.isRanged)
    .sort((a, b) => a.name.localeCompare(b.name));
  const equippedArmors = armors
    .filter((a) => a.system.equipped === "equipped")
    .sort((a, b) => a.name.localeCompare(b.name));

  if (fightState === "Netspace") {
    const equippedDecks = cyberdecks.filter(
      (d) => (d.system as { equipped?: string }).equipped === "equipped",
    );
    return (
      <div class="fight-tab-grid">
        <div class="injuries-section">
          <li class="items-header flexrow">
            <span class="item-name section-name text-nowrap text-padding-left-smallest">
              Cyberdecks ({equippedDecks.length})
            </span>
          </li>
          <div class="injuries-content">
            {equippedDecks.length === 0 ? (
              <div class="cpr-panel-empty">Equip a Cyberdeck in Gear to netrun.</div>
            ) : (
              equippedDecks.map((deck) => (
                <div key={deck.id} class="item flexrow cpr-net-row">
                  <a class="item-edit text-semi" onClick={() => onOpenItem(deck.id)}>
                    {deck.name}
                  </a>
                </div>
              ))
            )}
          </div>
        </div>
        <div class="armor-section">
          <li class="items-header flexrow">
            <span class="item-name section-name text-nowrap text-padding-left-smallest">
              Programs ({programs.length})
            </span>
          </li>
          <div class="armor-content">
            {programs.map((prog) => (
              <div key={prog.id} class="item flexrow cpr-net-row">
                <a class="item-edit text-semi" onClick={() => onOpenItem(prog.id)}>
                  {prog.name}
                </a>
              </div>
            ))}
          </div>
        </div>
        <div class="weapon-section">
          <li class="items-header flexrow">
            <span class="text-padding-left-smallest">Net Actions</span>
          </li>
          <div class="weapon-content cpr-net-actions">
            <button
              type="button"
              class="cpr-panel-btn"
              onClick={() => onRollPreview("Interface Check", "1d10 + Interface")}
            >
              Interface Check
            </button>
          </div>
        </div>
      </div>
    );
  }

  const ablateArmor = async (
    armor: Document<CprArmorSystem>,
    location: "head" | "body" | "shield",
    delta: number,
  ) => {
    if (location === "head") {
      const maxSp = armor.system.headLocation.sp;
      const nextAblation = Math.max(0, Math.min(maxSp, armor.system.headLocation.ablation + delta));
      await onUpdateItem(armor.id, {
        headLocation: { ...armor.system.headLocation, ablation: nextAblation },
      });
    } else if (location === "body") {
      const maxSp = armor.system.bodyLocation.sp;
      const nextAblation = Math.max(0, Math.min(maxSp, armor.system.bodyLocation.ablation + delta));
      await onUpdateItem(armor.id, {
        bodyLocation: { ...armor.system.bodyLocation, ablation: nextAblation },
      });
    } else {
      const maxHp = armor.system.shieldHitPoints.max;
      const nextVal = Math.max(0, Math.min(maxHp, armor.system.shieldHitPoints.value - delta));
      await onUpdateItem(armor.id, {
        shieldHitPoints: { ...armor.system.shieldHitPoints, value: nextVal },
      });
    }
  };

  const renderWeaponCard = (weapon: Document<CprWeaponSystem>) => {
    const mod = weapon.system.attackmod;
    return (
      <div key={weapon.id} class="item weapon-grid" data-item-id={weapon.id}>
        <div class="weapon-image">
          {weapon.img ? <img alt={weapon.name} src={weapon.img} /> : null}
        </div>
        <div class="weapon-name">
          <a class="name item-edit text-semi" onClick={() => onOpenItem(weapon.id)}>
            {weapon.name}
          </a>
        </div>
        <div class="weapon-ammo">
          {weapon.system.isRanged
            ? `${weapon.system.magazine.value}/${weapon.system.magazine.max}`
            : "Melee"}
        </div>
        <div class="weapon-info">
          <span class="text-pill">ROF {weapon.system.rof}</span>
          {mod !== 0 ? (
            <span class="text-pill">
              {mod > 0 ? `+${mod}` : mod} Attack
            </span>
          ) : null}
          <span class="text-pill">Dmg {weapon.system.damage}</span>
        </div>
        <div class="weapon-actions">
          <a
            title={`Attack with ${weapon.name}`}
            onClick={() =>
              onRollPreview(
                `Attack: ${weapon.name}`,
                `1d10 + ${weapon.system.weaponSkill || "Weapon"}${mod ? ` + ${mod}` : ""}`,
              )
            }
          >
            <CprIcon name="crosshair" size={14} />
          </a>
          <a
            title={`Roll Damage (${weapon.system.damage})`}
            onClick={() => onRollPreview(`Damage: ${weapon.name}`, weapon.system.damage)}
          >
            <CprIcon name="bolt" size={14} />
          </a>
        </div>
      </div>
    );
  };

  const renderArmorLocation = (
    armor: Document<CprArmorSystem>,
    cssLoc: 1 | 2,
    location: "head" | "body" | "shield",
    label: string,
    cur: number,
    max: number,
    activeId: string | null,
  ) => {
    const isActive = activeId === armor.id;
    return (
      <div class={`armor-loc-${cssLoc}`}>
        <span class="text-semi">{label}:</span>{" "}
        <span>
          {cur}/{max} {location === "shield" ? "HP" : "SP"}
        </span>{" "}
        <a
          title="Ablate (-1)"
          onClick={() => void ablateArmor(armor, location, 1)}
        >
          <CprIcon name="minus" size={10} />
        </a>{" "}
        <a
          title="Repair (+1)"
          onClick={() => void ablateArmor(armor, location, -1)}
        >
          <CprIcon name="plus" size={10} />
        </a>{" "}
        <a
          title={isActive ? "Active armor" : "Set as active armor"}
          class={isActive ? "cpr-action-active" : ""}
          onClick={() => void onSetActiveArmor(location, armor.id)}
        >
          <CprIcon name="shield" size={11} />
        </a>
      </div>
    );
  };

  return (
    <div class="fight-tab-grid">
      {/* Critical Injuries */}
      <div class="injuries-section">
        <li class="items-header flexrow">
          <span class="item-name section-name text-nowrap text-padding-left-smallest">
            Critical Injuries
            <span class="item-detail gear-actions text-nowrap text-float-right text-padding-right-smallest">
              <a
                class="roll-critical-injury"
                title="Roll Critical Injury (2d6)"
                onClick={() => onRollPreview("Critical Injury", "2d6")}
              >
                <CprIcon name="dice" size={12} />
              </a>{" "}
              <a
                class="item-create"
                title="Add Critical Injury"
                onClick={() => void onCreateInjury()}
              >
                <CprIcon name="circle-plus" size={12} />
              </a>
            </span>
          </span>
        </li>
        <div class="injuries-content">
          {criticalInjuries
            .slice()
            .sort((a, b) => a.name.localeCompare(b.name))
            .map((inj) => (
              <div key={inj.id} class="injuries-grid">
                <div class="injuries-image">
                  {inj.img ? <img alt={inj.name} src={inj.img} /> : null}
                </div>
                <div class="injuries-actions">
                  <div class="item-detail gear-actions text-nowrap">
                    <a
                      class="item-action"
                      title="Delete Critical Injury"
                      onClick={() => void onDeleteItem(inj.id)}
                    >
                      <CprIcon name="trash" size={12} />
                    </a>
                  </div>
                </div>
                <div class="injuries-name">
                  <a class="name item-edit text-semi" onClick={() => onOpenItem(inj.id)}>
                    {inj.name}
                  </a>
                </div>
                <div class="injuries-desc">
                  {inj.system.deathSaveIncrease ? <span>Death Save +1</span> : null}
                </div>
              </div>
            ))}
        </div>
      </div>

      {/* Armor */}
      <div class="armor-section">
        <li class="items-header flexrow">
          <span class="item-name section-name text-nowrap text-padding-left-smallest">
            Armor
          </span>
        </li>
        <div class="armor-content">
          {equippedArmors.map((armor) => {
            const headCur = Math.max(
              0,
              armor.system.headLocation.sp - armor.system.headLocation.ablation,
            );
            const bodyCur = Math.max(
              0,
              armor.system.bodyLocation.sp - armor.system.bodyLocation.ablation,
            );
            return (
              <div key={armor.id} class="item armor-grid" data-item-id={armor.id}>
                <div class="armor-image">
                  {armor.img ? <img alt={armor.name} src={armor.img} /> : null}
                </div>
                <div class="armor-name">
                  <a class="name item-edit text-semi" onClick={() => onOpenItem(armor.id)}>
                    {armor.name}
                  </a>
                </div>
                {armor.system.isHeadLocation && armor.system.isBodyLocation ? (
                  [
                    renderArmorLocation(
                      armor,
                      1,
                      "head",
                      "Head",
                      headCur,
                      armor.system.headLocation.sp,
                      actor.system.externalData.currentArmorHead.id,
                    ),
                    renderArmorLocation(
                      armor,
                      2,
                      "body",
                      "Body",
                      bodyCur,
                      armor.system.bodyLocation.sp,
                      actor.system.externalData.currentArmorBody.id,
                    ),
                  ]
                ) : armor.system.isHeadLocation ? (
                  renderArmorLocation(
                    armor,
                    1,
                    "head",
                    "Head",
                    headCur,
                    armor.system.headLocation.sp,
                    actor.system.externalData.currentArmorHead.id,
                  )
                ) : armor.system.isBodyLocation ? (
                  renderArmorLocation(
                    armor,
                    1,
                    "body",
                    "Body",
                    bodyCur,
                    armor.system.bodyLocation.sp,
                    actor.system.externalData.currentArmorBody.id,
                  )
                ) : armor.system.isShield ? (
                  renderArmorLocation(
                    armor,
                    1,
                    "shield",
                    "Shield",
                    armor.system.shieldHitPoints.value,
                    armor.system.shieldHitPoints.max,
                    actor.system.externalData.currentArmorShield.id,
                  )
                ) : null}
              </div>
            );
          })}
        </div>
      </div>

      {/* Weapons */}
      <div class="weapon-section">
        {equippedWeapons.length === 0 ? (
          <li class="items-header flexrow">
            <span class="text-padding-left-smallest">Weapons</span>
          </li>
        ) : null}
        <div class="weapon-content">
          {rangedWeapons.length > 0 ? (
            <li class="items-header flexrow">
              <span class="text-padding-left-smallest">Ranged</span>
            </li>
          ) : null}
          {rangedWeapons.map(renderWeaponCard)}

          {meleeWeapons.length > 0 ? (
            <li class="items-header flexrow">
              <span class="text-padding-left-smallest">Melee</span>
            </li>
          ) : null}
          {meleeWeapons.map(renderWeaponCard)}
        </div>
      </div>
    </div>
  );
}
