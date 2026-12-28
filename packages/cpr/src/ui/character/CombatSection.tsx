import type { Document } from "@rollforge/protocol";
import { h, useState } from "../../host";
import { computeAttack } from "../../shared/combat";
import type {
  CprArmorSystem,
  CprCharacterSystem,
  CprCriticalInjurySystem,
  CprCyberwareSystem,
  CprWeaponSystem,
} from "../../shared/datamodels";
import type { CprDerivedComputation } from "../../shared/derived";
import {
  getEffectiveArmorStats,
  getEffectiveInstallSlots,
  getEffectiveWeaponStats,
  getUsedInstallSlots,
  isInstalledInActor,
} from "../../shared/items";
import { type CprFireMode, getFireModeLabel } from "../../shared/rolls";
import { CprIcon } from "./CprIcon";

function pct(val: number, max: number): number {
  if (max <= 0) return 0;
  return Math.max(0, Math.min(100, Math.round((val / max) * 100)));
}

interface WeaponCardEntry {
  doc: Document;
  id: string;
  name: string;
  img?: string;
  isCyberware: boolean;
  isRanged: boolean;
  handsReq: number;
  rof: number;
  attackmod: number;
  damage: string;
  weaponSkill: string;
  magValue: number;
  magMax: number;
  loadedAmmoName?: string;
  loadedAmmoReserve?: number;
  hasLoadedAmmo: boolean;
  dvTable: string;
  fireMode: CprFireMode;
  allowedFireModes: CprFireMode[];
  favorite: boolean;
}

export interface CombatSectionProps {
  actor: Document<CprCharacterSystem>;
  derived: CprDerivedComputation;
  allItems: readonly Document[];
  weapons: readonly Document<CprWeaponSystem>[];
  armors: readonly Document<CprArmorSystem>[];
  criticalInjuries: readonly Document<CprCriticalInjurySystem>[];
  cyberdecks: readonly Document[];
  programs: readonly Document[];
  onUpdateActor: (
    patch: Partial<Document<CprCharacterSystem>>,
    recalculateDerived?: boolean,
  ) => Promise<void>;
  onCreateInjury: () => Promise<void>;
  onDeleteItem: (itemId: string) => Promise<void>;
  onUpdateItem: (itemId: string, systemPatch: Record<string, unknown>) => Promise<void>;
  onSetActiveArmor: (
    location: "head" | "body" | "shield",
    armorId: string,
  ) => Promise<void>;
  onAblateArmor: (
    location: "head" | "body" | "shield",
    delta?: number,
  ) => Promise<void>;
  onRepairArmor: (itemId: string) => Promise<void>;
  onLoadAmmo: (weaponId: string) => void;
  onReloadWeapon: (weaponId: string) => Promise<void>;
  onRezProgram: (programId: string, rezzed: boolean) => Promise<void>;
  onOpenItem: (itemId: string) => void;
  onRollPreview: (title: string, formula: string) => void;
  onAttackRoll: (weapon: Document) => void;
  onDamageRoll: (weapon: Document) => void;
  onSetFireMode: (weaponId: string, mode: CprFireMode) => Promise<void>;
  onSetWeaponDvTable: (weapon: Document, mode: CprFireMode) => Promise<void>;
  onToggleFavorite: (item: Document) => Promise<void>;
}

export function CombatSection({
  actor,
  derived,
  allItems,
  weapons,
  armors,
  criticalInjuries,
  cyberdecks,
  programs,
  onUpdateActor,
  onCreateInjury,
  onDeleteItem,
  onUpdateItem,
  onSetActiveArmor,
  onAblateArmor,
  onRepairArmor,
  onLoadAmmo,
  onReloadWeapon,
  onRezProgram,
  onOpenItem,
  onRollPreview,
  onAttackRoll,
  onDamageRoll,
  onSetFireMode,
  onSetWeaponDvTable,
  onToggleFavorite,
}: CombatSectionProps) {
  const [mode, setMode] = useState<"meatspace" | "netspace">("meatspace");
  const [reloadingId, setReloadingId] = useState<string | null>(null);

  const sys = actor.system;
  const allDocs = [actor, ...allItems];
  const equippedDecks = cyberdecks.filter(
    (d) => (d.system as { equipped?: string }).equipped === "equipped",
  );
  const effectiveMode = equippedDecks.length > 0 ? mode : "meatspace";

  const initMod = derived.effectiveStats.ref + derived.bonuses.initiative;
  const deathSave = derived.deathSave;
  const isMortallyWounded = derived.currentWoundState === "mortallyWounded";

  const adjustDeathSavePenalty = (delta: number | "reset") => {
    const nextPenalty = delta === "reset" ? 0 : Math.max(0, deathSave.penalty + delta);
    if (nextPenalty === deathSave.penalty) return;
    void onUpdateActor(
      {
        system: {
          ...sys,
          derivedStats: {
            ...sys.derivedStats,
            deathSave: {
              ...sys.derivedStats.deathSave,
              penalty: nextPenalty,
              value: nextPenalty + deathSave.basePenalty,
            },
          },
        },
      },
      true,
    );
  };

  const cyberWeapons: WeaponCardEntry[] = allItems
    .filter(
      (d): d is Document<CprCyberwareSystem> =>
        d.type === "cpr-cyberware" &&
        Boolean((d.system as Partial<CprCyberwareSystem>).isWeapon) &&
        isInstalledInActor(d.id, actor.id, allDocs),
    )
    .map((cw) => {
      const atk = computeAttack(actor, cw, allItems);
      return {
        doc: cw,
        id: cw.id,
        name: cw.name,
        ...(cw.img ? { img: cw.img } : {}),
        isCyberware: true,
        isRanged: Boolean(cw.system.isRanged),
        handsReq: 0,
        rof: cw.system.rof ?? 1,
        attackmod: cw.system.attackmod ?? 0,
        damage: atk.damageFormula,
        weaponSkill: atk.skillName,
        magValue: cw.system.magazine?.value ?? 0,
        magMax: cw.system.magazine?.max ?? 0,
        hasLoadedAmmo: false,
        dvTable: cw.system.dvTable ?? "",
        fireMode: atk.fireMode,
        allowedFireModes: atk.allowedFireModes,
        favorite: Boolean(cw.system.favorite),
      };
    });

  const equippedWeapons: WeaponCardEntry[] = [
    ...weapons
      .filter((w) => w.system.equipped === "equipped")
      .map((w) => {
        const eff = getEffectiveWeaponStats(w, allItems);
        const atk = computeAttack(actor, w, allItems);
        return {
          doc: w,
          id: w.id,
          name: w.name,
          ...(w.img ? { img: w.img } : {}),
          isCyberware: false,
          isRanged: Boolean(w.system.isRanged),
          handsReq: w.system.handsReq ?? 1,
          rof: eff.rof,
          attackmod: eff.attackmod,
          damage: eff.damage,
          weaponSkill: atk.skillName,
          magValue: w.system.magazine?.value ?? 0,
          magMax: eff.magazineMax,
          hasLoadedAmmo: Boolean(eff.loadedAmmo),
          ...(eff.loadedAmmo ? { loadedAmmoName: eff.loadedAmmo.name } : {}),
          ...(eff.loadedAmmo
            ? { loadedAmmoReserve: Math.max(0, eff.loadedAmmo.system.amount ?? 0) }
            : {}),
          dvTable: w.system.dvTable ?? "",
          fireMode: atk.fireMode,
          allowedFireModes: atk.allowedFireModes,
          favorite: Boolean(w.system.favorite),
        };
      }),
    ...cyberWeapons,
  ].sort((a, b) => Number(b.favorite) - Number(a.favorite) || a.name.localeCompare(b.name));

  const rangedWeapons = equippedWeapons.filter((w) => w.isRanged);
  const meleeWeapons = equippedWeapons.filter((w) => !w.isRanged);
  const equippedArmors = armors
    .filter((a) => a.system.equipped === "equipped")
    .sort((a, b) => a.name.localeCompare(b.name));

  const handleReloadClick = async (weaponId: string) => {
    setReloadingId(weaponId);
    try {
      await onReloadWeapon(weaponId);
    } finally {
      setReloadingId((cur) => (cur === weaponId ? null : cur));
    }
  };

  const adjustMag = async (entry: WeaponCardEntry, delta: number) => {
    if (entry.isCyberware) return;
    const w = entry.doc as Document<CprWeaponSystem>;
    const nextVal = Math.max(
      0,
      Math.min(Math.max(entry.magMax, entry.magValue), entry.magValue + delta),
    );
    if (nextVal === entry.magValue) return;
    await onUpdateItem(entry.id, {
      magazine: {
        ...w.system.magazine,
        value: nextVal,
      },
    });
  };

  const renderQuickBar = () => (
    <div class="cpr-m3-quick-bar">
      <div class="cpr-m3-flex-wrap">
        <button
          type="button"
          class="cpr-m3-btn cpr-m3-btn--tonal cpr-m3-btn--sm"
          onClick={() => onRollPreview("Iniciativa", `1d10 + ${initMod}`)}
        >
          <CprIcon name="bolt" size={13} />
          <span>Iniciativa ({initMod >= 0 ? `+${initMod}` : initMod})</span>
        </button>

        <div class="cpr-m3-stepper" title="Tirada de muerte y penalizador acumulado">
          <button
            type="button"
            class={
              isMortallyWounded
                ? "cpr-m3-btn cpr-m3-btn--danger cpr-m3-btn--sm"
                : "cpr-m3-btn cpr-m3-btn--low cpr-m3-btn--sm"
            }
            onClick={() => onRollPreview("Death Save", `1d10 + ${deathSave.value}`)}
          >
            <CprIcon name="dice" size={13} />
            <span>Muerte (+{deathSave.value})</span>
          </button>
          <button
            type="button"
            class="cpr-m3-icon-btn cpr-m3-icon-btn--xs"
            title="Restar 1 al penalizador de muerte"
            aria-label="Restar 1 penalizador de muerte"
            disabled={deathSave.penalty <= 0}
            onClick={() => adjustDeathSavePenalty(-1)}
          >
            <CprIcon name="minus" size={11} />
          </button>
          <button
            type="button"
            class="cpr-m3-icon-btn cpr-m3-icon-btn--xs"
            title="Sumar 1 al penalizador de muerte"
            aria-label="Sumar 1 penalizador de muerte"
            onClick={() => adjustDeathSavePenalty(1)}
          >
            <CprIcon name="plus" size={11} />
          </button>
          {deathSave.penalty > 0 ? (
            <button
              type="button"
              class="cpr-m3-icon-btn cpr-m3-icon-btn--xs"
              title="Reiniciar penalizador acumulado"
              aria-label="Reiniciar penalizador de muerte"
              onClick={() => adjustDeathSavePenalty("reset")}
            >
              <CprIcon name="rotate-left" size={11} />
            </button>
          ) : null}
        </div>
      </div>

      {equippedDecks.length > 0 ? (
        <div class="cpr-m3-seg" role="tablist" aria-label="Modo de combate">
          <button
            type="button"
            class={effectiveMode === "meatspace" ? "cpr-m3-seg-btn is-active" : "cpr-m3-seg-btn"}
            onClick={() => setMode("meatspace")}
          >
            Meatspace
          </button>
          <button
            type="button"
            class={effectiveMode === "netspace" ? "cpr-m3-seg-btn is-active" : "cpr-m3-seg-btn"}
            onClick={() => setMode("netspace")}
          >
            Netspace
          </button>
        </div>
      ) : null}
    </div>
  );

  const renderWeaponCard = (w: WeaponCardEntry) => {
    const isEmpty = w.isRanged && w.magMax > 0 && w.magValue <= 0;
    const isFull = w.magMax > 0 && w.magValue >= w.magMax;
    const isReloading = reloadingId === w.id;

    return (
      <article key={w.id} class="cpr-m3-card">
        <div class="cpr-m3-flex-between" style={{ alignItems: "flex-start" }}>
          <div class="cpr-m3-row-main">
            <div class="cpr-m3-thumb">
              {w.img ? <img src={w.img} alt={w.name} /> : <CprIcon name="crosshair" size={18} />}
            </div>
            <div class="cpr-m3-row-info">
              <button
                type="button"
                class="cpr-m3-title-btn cpr-m3-title-btn--display"
                onClick={() => onOpenItem(w.id)}
              >
                {w.name}
              </button>
              <div class="cpr-m3-badges">
                <span class="cpr-m3-badge cpr-m3-badge--primary">{w.damage}</span>
                <span class="cpr-m3-badge">ROF {w.rof}</span>
                <span class="cpr-m3-badge">{w.isCyberware ? "Cyber" : `${w.handsReq}M`}</span>
                {w.weaponSkill ? <span class="cpr-m3-badge">{w.weaponSkill}</span> : null}
                {w.attackmod !== 0 ? (
                  <span class="cpr-m3-badge cpr-m3-badge--secondary">
                    {w.attackmod > 0 ? `+${w.attackmod}` : w.attackmod} ATQ
                  </span>
                ) : null}
              </div>
            </div>
          </div>

          <div class="cpr-m3-row-actions">
            <button
              type="button"
              class={
                w.favorite
                  ? "cpr-m3-icon-btn cpr-m3-icon-btn--active"
                  : "cpr-m3-icon-btn"
              }
              title={w.favorite ? "Quitar favorito" : "Marcar favorito"}
              aria-label={w.favorite ? "Quitar favorito" : "Marcar favorito"}
              onClick={() => void onToggleFavorite(w.doc)}
            >
              <span>{w.favorite ? "★" : "☆"}</span>
            </button>
            <button
              type="button"
              class="cpr-m3-icon-btn"
              title={`Editar ${w.name}`}
              aria-label={`Editar ${w.name}`}
              onClick={() => onOpenItem(w.id)}
            >
              <CprIcon name="edit" size={14} />
            </button>
          </div>
        </div>

        {w.isRanged && !w.isCyberware ? (
          <div class="cpr-m3-ammo-box">
            <div class="cpr-m3-flex-between">
              <div class="cpr-m3-flex-wrap">
                <strong
                  style={{
                    fontFamily: "var(--rf-font-mono)",
                    fontVariantNumeric: "tabular-nums",
                    color: isEmpty ? "var(--rf-error)" : "var(--rf-on-surface)",
                  }}
                >
                  {w.magValue}/{w.magMax}
                </strong>
                <span class="cpr-m3-sub">
                  {w.hasLoadedAmmo
                    ? `${w.loadedAmmoName ?? "Munición"} (${w.loadedAmmoReserve ?? 0} res.)`
                    : "Sin munición"}
                </span>
              </div>
              <div class="cpr-m3-row-actions">
                <button
                  type="button"
                  class="cpr-m3-icon-btn cpr-m3-icon-btn--xs cpr-m3-icon-btn--tonal"
                  title="Gastar 1 bala"
                  aria-label="Restar 1 bala"
                  disabled={w.magValue <= 0}
                  onClick={() => void adjustMag(w, -1)}
                >
                  <CprIcon name="minus" size={11} />
                </button>
                <button
                  type="button"
                  class="cpr-m3-icon-btn cpr-m3-icon-btn--xs cpr-m3-icon-btn--tonal"
                  title="Sumar 1 bala"
                  aria-label="Sumar 1 bala"
                  onClick={() => void adjustMag(w, 1)}
                >
                  <CprIcon name="plus" size={11} />
                </button>
                <button
                  type="button"
                  class={
                    isEmpty
                      ? "cpr-m3-btn cpr-m3-btn--primary cpr-m3-btn--sm"
                      : "cpr-m3-btn cpr-m3-btn--secondary cpr-m3-btn--sm"
                  }
                  disabled={isReloading || (w.hasLoadedAmmo && isFull)}
                  onClick={() => void handleReloadClick(w.id)}
                >
                  <CprIcon name="rotate-left" size={12} />
                  <span>{isReloading ? "…" : w.hasLoadedAmmo ? "Recargar" : "Cargar"}</span>
                </button>
                <button
                  type="button"
                  class="cpr-m3-btn cpr-m3-btn--sm"
                  onClick={() => onLoadAmmo(w.id)}
                >
                  <span>Tipo</span>
                </button>
              </div>
            </div>
            <div class="cpr-m3-track">
              <div
                class={
                  isEmpty
                    ? "cpr-m3-track-fill cpr-m3-track-fill--danger"
                    : "cpr-m3-track-fill cpr-m3-track-fill--ammo"
                }
                style={{ width: `${pct(w.magValue, w.magMax)}%` }}
              />
            </div>
          </div>
        ) : null}

        {w.allowedFireModes.length > 1 ? (
          <div class="cpr-m3-seg" role="radiogroup" aria-label={`Modo de fuego de ${w.name}`}>
            {w.allowedFireModes.map((fm) => (
              <button
                key={fm}
                type="button"
                role="radio"
                aria-checked={w.fireMode === fm}
                class={w.fireMode === fm ? "cpr-m3-seg-btn is-active" : "cpr-m3-seg-btn"}
                onClick={() => void onSetFireMode(w.id, fm)}
              >
                {getFireModeLabel(fm)}
              </button>
            ))}
          </div>
        ) : null}

        <div class="cpr-m3-flex-wrap">
          <button
            type="button"
            class="cpr-m3-btn cpr-m3-btn--primary cpr-m3-btn--sm"
            onClick={() => onAttackRoll(w.doc)}
          >
            <CprIcon name="crosshair" size={13} />
            <span>Atacar</span>
          </button>
          <button
            type="button"
            class="cpr-m3-btn cpr-m3-btn--tonal cpr-m3-btn--sm"
            onClick={() => onDamageRoll(w.doc)}
          >
            <CprIcon name="bolt" size={13} />
            <span>Daño</span>
          </button>
          {w.isRanged && w.dvTable ? (
            <button
              type="button"
              class="cpr-m3-btn cpr-m3-btn--low cpr-m3-btn--sm"
              title={`Aplicar tabla DV (${w.dvTable}) al token`}
              onClick={() => void onSetWeaponDvTable(w.doc, w.fireMode)}
            >
              <span>DV</span>
            </button>
          ) : null}
        </div>
      </article>
    );
  };

  if (effectiveMode === "netspace") {
    return (
      <div class="cpr-m3-stack">
        {renderQuickBar()}

        <section class="cpr-m3-section">
          <div class="cpr-m3-section-head">
            <h3 class="cpr-m3-eyebrow">Cyberdecks equipados ({equippedDecks.length})</h3>
          </div>
          <div class="cpr-m3-list-card">
            {equippedDecks.map((deck) => {
              const used = getUsedInstallSlots(deck, allDocs);
              const max = getEffectiveInstallSlots(deck, allDocs);
              return (
                <div key={deck.id} class="cpr-m3-list-row">
                  <div class="cpr-m3-row-main">
                    <button
                      type="button"
                      class="cpr-m3-title-btn"
                      onClick={() => onOpenItem(deck.id)}
                    >
                      {deck.name}
                    </button>
                  </div>
                  <span class="cpr-m3-badge cpr-m3-badge--primary">
                    {used}/{max} ranuras
                  </span>
                </div>
              );
            })}
          </div>
        </section>

        <section class="cpr-m3-section">
          <div class="cpr-m3-section-head">
            <h3 class="cpr-m3-eyebrow">Programas ({programs.length})</h3>
            <button
              type="button"
              class="cpr-m3-btn cpr-m3-btn--primary cpr-m3-btn--sm"
              onClick={() => {
                const netRole = allItems.find((d) => {
                  if (d.type !== "cpr-role") return false;
                  const rSys = d.system as { mainRoleAbility?: string; abilities?: Array<{ name?: string }> };
                  return (
                    rSys.mainRoleAbility?.toLowerCase().includes("interface") ||
                    d.name.toLowerCase().includes("netrunner") ||
                    Boolean(rSys.abilities?.some((a) => a.name?.toLowerCase().includes("interface")))
                  );
                });
                const interfaceRank = netRole
                  ? Number((netRole.system as { rank?: number }).rank ?? 0)
                  : 0;
                const totalInterface = interfaceRank + derived.woundStateMod + derived.bonuses.allActions;
                onRollPreview(
                  "Interface Check",
                  `1d10 ${totalInterface >= 0 ? "+" : "-"} ${Math.abs(totalInterface)}`,
                );
              }}
            >
              <CprIcon name="dice" size={13} />
              <span>Tirada Interface</span>
            </button>
          </div>
          {programs.length === 0 ? (
            <div class="cpr-m3-empty">No hay programas en el inventario.</div>
          ) : (
            <div class="cpr-m3-list-card">
              {programs.map((prog) => {
                const isRezzed = Boolean((prog.system as { isRezzed?: boolean }).isRezzed);
                const inEquippedDeck = equippedDecks.some((deck) => {
                  const list =
                    (deck.system as { installedItems?: { list?: string[] } }).installedItems
                      ?.list ?? [];
                  return list.includes(prog.id);
                });
                return (
                  <div key={prog.id} class="cpr-m3-list-row">
                    <div class="cpr-m3-row-main">
                      <button
                        type="button"
                        class="cpr-m3-title-btn"
                        onClick={() => onOpenItem(prog.id)}
                      >
                        {prog.name}
                      </button>
                      {isRezzed ? (
                        <span class="cpr-m3-badge cpr-m3-badge--success">Rezzed</span>
                      ) : null}
                    </div>
                    {inEquippedDeck ? (
                      <button
                        type="button"
                        class={
                          isRezzed
                            ? "cpr-m3-btn cpr-m3-btn--secondary cpr-m3-btn--sm"
                            : "cpr-m3-btn cpr-m3-btn--tonal cpr-m3-btn--sm"
                        }
                        onClick={() => void onRezProgram(prog.id, !isRezzed)}
                      >
                        <span>{isRezzed ? "Derez" : "Rez"}</span>
                      </button>
                    ) : null}
                  </div>
                );
              })}
            </div>
          )}
        </section>
      </div>
    );
  }

  const renderArmorRow = (
    armor: Document<CprArmorSystem>,
    loc: "head" | "body" | "shield",
    label: string,
    cur: number,
    max: number,
    activeId: string | null | undefined,
  ) => {
    const isActive = activeId === armor.id;
    const unit = loc === "shield" ? "HP" : "SP";
    return (
      <div key={`${armor.id}-${loc}`} class="cpr-m3-flex-between">
        <div class="cpr-m3-flex-wrap">
          <span class="cpr-m3-badge">{label}</span>
          <strong
            style={{
              fontFamily: "var(--rf-font-mono)",
              fontVariantNumeric: "tabular-nums",
            }}
          >
            {cur}/{max} {unit}
          </strong>
        </div>
        <div class="cpr-m3-row-actions">
          <button
            type="button"
            class="cpr-m3-icon-btn cpr-m3-icon-btn--xs cpr-m3-icon-btn--tonal"
            title={`Ablacionar ${label} (−1)`}
            aria-label={`Dañar ${label}`}
            disabled={cur <= 0}
            onClick={() => void onAblateArmor(loc, 1)}
          >
            <CprIcon name="minus" size={11} />
          </button>
          <button
            type="button"
            class="cpr-m3-icon-btn cpr-m3-icon-btn--xs cpr-m3-icon-btn--tonal"
            title={`Restaurar ${label} (+1)`}
            aria-label={`Reparar ${label}`}
            disabled={cur >= max}
            onClick={() => void onAblateArmor(loc, -1)}
          >
            <CprIcon name="plus" size={11} />
          </button>
          <button
            type="button"
            class={
              isActive
                ? "cpr-m3-btn cpr-m3-btn--primary cpr-m3-btn--sm"
                : "cpr-m3-btn cpr-m3-btn--low cpr-m3-btn--sm"
            }
            onClick={() => void onSetActiveArmor(loc, armor.id)}
          >
            <CprIcon name="shield" size={12} />
            <span>{isActive ? "Activa" : "Usar"}</span>
          </button>
        </div>
      </div>
    );
  };

  return (
    <div class="cpr-m3-stack">
      {renderQuickBar()}

      {equippedWeapons.length === 0 ? (
        <div class="cpr-m3-empty">
          No tienes armas equipadas. Equipa armas desde <strong>Inventario</strong> o instala cyberarmas.
        </div>
      ) : (
        <div class="cpr-m3-stack">
          {rangedWeapons.length > 0 ? (
            <section class="cpr-m3-section">
              <h3 class="cpr-m3-eyebrow">Armas a distancia ({rangedWeapons.length})</h3>
              <div class="cpr-m3-grid-weapons">{rangedWeapons.map(renderWeaponCard)}</div>
            </section>
          ) : null}

          {meleeWeapons.length > 0 ? (
            <section class="cpr-m3-section">
              <h3 class="cpr-m3-eyebrow">Cuerpo a cuerpo ({meleeWeapons.length})</h3>
              <div class="cpr-m3-grid-weapons">{meleeWeapons.map(renderWeaponCard)}</div>
            </section>
          ) : null}
        </div>
      )}

      <div class="cpr-m3-grid-2">
        <section class="cpr-m3-section">
          <div class="cpr-m3-section-head">
            <h3 class="cpr-m3-eyebrow">Armadura equipada ({equippedArmors.length})</h3>
          </div>
          {equippedArmors.length === 0 ? (
            <div class="cpr-m3-empty">Sin armadura equipada.</div>
          ) : (
            <div class="cpr-m3-stack" style={{ gap: "0.5rem" }}>
              {equippedArmors.map((armor) => {
                const eff = getEffectiveArmorStats(armor, allItems);
                const headCur = Math.max(0, eff.headSp - armor.system.headLocation.ablation);
                const bodyCur = Math.max(0, eff.bodySp - armor.system.bodyLocation.ablation);
                const shieldCur = Math.max(0, armor.system.shieldHitPoints.value);
                return (
                  <div key={armor.id} class="cpr-m3-card cpr-m3-card--compact">
                    <div class="cpr-m3-flex-between">
                      <div class="cpr-m3-flex-wrap">
                        <button
                          type="button"
                          class="cpr-m3-title-btn"
                          onClick={() => onOpenItem(armor.id)}
                        >
                          {armor.name}
                        </button>
                        {eff.penalty > 0 ? (
                          <span class="cpr-m3-badge cpr-m3-badge--warning">
                            −{eff.penalty} PEN
                          </span>
                        ) : null}
                      </div>
                      <button
                        type="button"
                        class="cpr-m3-btn cpr-m3-btn--low cpr-m3-btn--sm"
                        onClick={() => void onRepairArmor(armor.id)}
                      >
                        <CprIcon name="wrench" size={12} />
                        <span>Reparar</span>
                      </button>
                    </div>
                    {armor.system.isHeadLocation
                      ? renderArmorRow(
                          armor,
                          "head",
                          "Cabeza",
                          headCur,
                          eff.headSp,
                          sys.externalData.currentArmorHead.id,
                        )
                      : null}
                    {armor.system.isBodyLocation
                      ? renderArmorRow(
                          armor,
                          "body",
                          "Cuerpo",
                          bodyCur,
                          eff.bodySp,
                          sys.externalData.currentArmorBody.id,
                        )
                      : null}
                    {armor.system.isShield
                      ? renderArmorRow(
                          armor,
                          "shield",
                          "Escudo",
                          shieldCur,
                          eff.shieldMax,
                          sys.externalData.currentArmorShield.id,
                        )
                      : null}
                  </div>
                );
              })}
            </div>
          )}
        </section>

        <section class="cpr-m3-section">
          <div class="cpr-m3-section-head">
            <h3 class="cpr-m3-eyebrow">Lesiones críticas ({criticalInjuries.length})</h3>
            <button
              type="button"
              class="cpr-m3-btn cpr-m3-btn--tonal cpr-m3-btn--sm"
              onClick={() => void onCreateInjury()}
            >
              <CprIcon name="plus" size={12} />
              <span>Añadir</span>
            </button>
          </div>
          {criticalInjuries.length === 0 ? (
            <div class="cpr-m3-empty">Sin lesiones críticas activas.</div>
          ) : (
            <div class="cpr-m3-list-card">
              {criticalInjuries.map((inj) => (
                <div key={inj.id} class="cpr-m3-list-row">
                  <div class="cpr-m3-row-main">
                    <div class="cpr-m3-row-info">
                      <button
                        type="button"
                        class="cpr-m3-title-btn"
                        onClick={() => onOpenItem(inj.id)}
                      >
                        {inj.name}
                      </button>
                      <div class="cpr-m3-badges">
                        <span class="cpr-m3-badge">
                          {inj.system.location === "head" ? "Cabeza" : "Cuerpo"}
                        </span>
                        {inj.system.deathSaveIncrease ? (
                          <span class="cpr-m3-badge cpr-m3-badge--danger">+1 Muerte</span>
                        ) : null}
                      </div>
                    </div>
                  </div>
                  <div class="cpr-m3-row-actions">
                    <button
                      type="button"
                      class="cpr-m3-icon-btn"
                      title="Editar lesión"
                      aria-label="Editar lesión"
                      onClick={() => onOpenItem(inj.id)}
                    >
                      <CprIcon name="edit" size={14} />
                    </button>
                    <button
                      type="button"
                      class="cpr-m3-icon-btn cpr-m3-icon-btn--danger"
                      title="Eliminar lesión"
                      aria-label="Eliminar lesión"
                      onClick={() => void onDeleteItem(inj.id)}
                    >
                      <CprIcon name="trash" size={14} />
                    </button>
                  </div>
                </div>
              ))}
            </div>
          )}
        </section>
      </div>
    </div>
  );
}
