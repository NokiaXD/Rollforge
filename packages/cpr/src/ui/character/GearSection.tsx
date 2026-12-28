import type { Document } from "@rollforge/protocol";
import { h, useMemo, useState } from "../../host";
import type { CprItemType } from "../../shared/datamodels";
import { CprIcon } from "./CprIcon";

const GEAR_GROUPS: Array<{ type: CprItemType; label: string; equippable: boolean }> = [
  { type: "cpr-weapon", label: "Armas", equippable: true },
  { type: "cpr-armor", label: "Armaduras", equippable: true },
  { type: "cpr-ammo", label: "Munición", equippable: false },
  { type: "cpr-cyberdeck", label: "Cyberdecks", equippable: true },
  { type: "cpr-program", label: "Programas", equippable: false },
  { type: "cpr-gear", label: "Equipo", equippable: true },
  { type: "cpr-drug", label: "Drogas", equippable: false },
  { type: "cpr-clothing", label: "Ropa", equippable: true },
  { type: "cpr-item-upgrade", label: "Mejoras", equippable: false },
  { type: "cpr-vehicle", label: "Vehículos", equippable: false },
];

const EQUIP_LABELS: Record<"owned" | "carried" | "equipped", string> = {
  owned: "Guardado",
  carried: "Llevado",
  equipped: "Equipado",
};

const NEXT_EQUIP: Record<"owned" | "carried" | "equipped", "owned" | "carried" | "equipped"> = {
  owned: "carried",
  carried: "equipped",
  equipped: "owned",
};

const STACKABLE_TYPES: ReadonlySet<CprItemType> = new Set([
  "cpr-ammo",
  "cpr-drug",
  "cpr-gear",
  "cpr-clothing",
]);

type GearFilter = "all" | "equipped" | CprItemType;

export interface GearSectionProps {
  itemsByType: Record<string, readonly Document[]>;
  filterText: string;
  onFilterChange: (value: string) => void;
  onCreateItem: (type: CprItemType) => Promise<void>;
  onUpdateItem: (itemId: string, systemPatch: Record<string, unknown>) => Promise<void>;
  onDeleteItem: (itemId: string) => Promise<void>;
  onEquipItem: (itemId: string, equipped: "owned" | "carried" | "equipped") => Promise<void>;
  onManageInstalled: (targetId: string) => void;
  onSnortDrug: (item: Document) => Promise<void>;
  onSplitItem: (item: Document) => Promise<void>;
  onToggleFavorite: (item: Document) => Promise<void>;
  onOpenItem: (itemId: string) => void;
}

function QtyControl({
  amount,
  onCommit,
}: {
  amount: number;
  onCommit: (next: number) => void;
}) {
  const [draft, setDraft] = useState(String(amount));
  const [editing, setEditing] = useState(false);

  const commit = (raw: string) => {
    setEditing(false);
    const parsed = Number.parseInt(raw, 10);
    if (Number.isFinite(parsed) && parsed >= 0 && parsed !== amount) {
      onCommit(parsed);
    }
    setDraft(String(amount));
  };

  return (
    <div class="cpr-m3-stepper" aria-label="Cantidad">
      <button
        type="button"
        class="cpr-m3-icon-btn cpr-m3-icon-btn--xs"
        title="Restar 1"
        aria-label="Restar 1"
        disabled={amount <= 0}
        onClick={() => onCommit(Math.max(0, amount - 1))}
      >
        <CprIcon name="minus" size={11} />
      </button>
      <input
        type="number"
        min={0}
        max={9999}
        class="cpr-m3-stepper-input"
        value={editing ? draft : String(amount)}
        aria-label="Cantidad exacta"
        onFocus={() => {
          setDraft(String(amount));
          setEditing(true);
        }}
        onInput={(e) => setDraft((e.currentTarget as HTMLInputElement).value)}
        onBlur={(e) => commit((e.currentTarget as HTMLInputElement).value)}
        onKeyDown={(e) => {
          if (e.key === "Enter") {
            (e.currentTarget as HTMLInputElement).blur();
          } else if (e.key === "Escape") {
            setEditing(false);
            setDraft(String(amount));
          }
        }}
      />
      <button
        type="button"
        class="cpr-m3-icon-btn cpr-m3-icon-btn--xs"
        title="Sumar 1"
        aria-label="Sumar 1"
        onClick={() => onCommit(amount + 1)}
      >
        <CprIcon name="plus" size={11} />
      </button>
    </div>
  );
}

export function GearSection({
  itemsByType,
  filterText,
  onFilterChange,
  onCreateItem,
  onUpdateItem,
  onDeleteItem,
  onEquipItem,
  onManageInstalled,
  onSnortDrug,
  onSplitItem,
  onToggleFavorite,
  onOpenItem,
}: GearSectionProps) {
  const [categoryFilter, setCategoryFilter] = useState<GearFilter>("all");
  const [newType, setNewType] = useState<CprItemType>("cpr-weapon");
  const query = filterText.trim().toLowerCase();

  const totalGearCount = useMemo(
    () =>
      GEAR_GROUPS.reduce(
        (sum, g) => sum + (itemsByType[g.type]?.length ?? 0),
        0,
      ),
    [itemsByType],
  );

  const visibleGroups = useMemo(() => {
    return GEAR_GROUPS.map((group) => {
      if (
        categoryFilter !== "all" &&
        categoryFilter !== "equipped" &&
        categoryFilter !== group.type
      ) {
        return { group, list: [] as Document[] };
      }
      const rawList = itemsByType[group.type] ?? [];
      const list = rawList
        .filter((item) => {
          if (categoryFilter === "equipped") {
            const eq = (item.system as { equipped?: string }).equipped;
            if (eq !== "equipped") return false;
          }
          if (query && !item.name.toLowerCase().includes(query)) return false;
          return true;
        })
        .sort((a, b) => {
          const favA = Number(Boolean((a.system as { favorite?: boolean }).favorite));
          const favB = Number(Boolean((b.system as { favorite?: boolean }).favorite));
          return favB - favA || a.name.localeCompare(b.name);
        });
      return { group, list };
    }).filter((entry) => entry.list.length > 0);
  }, [itemsByType, categoryFilter, query]);

  const effectiveAddType: CprItemType =
    categoryFilter !== "all" && categoryFilter !== "equipped"
      ? categoryFilter
      : newType;

  return (
    <div class="cpr-m3-stack">
      <div class="cpr-m3-toolbar">
        <div class="cpr-m3-search">
          <input
            type="search"
            class="cpr-m3-input"
            placeholder="Buscar en el inventario…"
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

        {categoryFilter === "all" || categoryFilter === "equipped" ? (
          <select
            class="cpr-m3-select"
            style={{ width: "auto", minWidth: "128px" }}
            aria-label="Tipo de ítem a añadir"
            value={newType}
            onChange={(e) =>
              setNewType((e.currentTarget as HTMLSelectElement).value as CprItemType)
            }
          >
            {GEAR_GROUPS.map((g) => (
              <option key={g.type} value={g.type}>
                {g.label}
              </option>
            ))}
          </select>
        ) : null}

        <button
          type="button"
          class="cpr-m3-btn cpr-m3-btn--primary cpr-m3-btn--sm"
          onClick={() => void onCreateItem(effectiveAddType)}
        >
          <CprIcon name="plus" size={12} />
          <span>Añadir</span>
        </button>
      </div>

      <div class="cpr-m3-chips-scroll" role="tablist" aria-label="Filtro de inventario">
        <button
          type="button"
          class={categoryFilter === "all" ? "cpr-m3-filter-chip is-active" : "cpr-m3-filter-chip"}
          onClick={() => setCategoryFilter("all")}
        >
          Todo ({totalGearCount})
        </button>
        <button
          type="button"
          class={
            categoryFilter === "equipped"
              ? "cpr-m3-filter-chip is-active"
              : "cpr-m3-filter-chip"
          }
          onClick={() => setCategoryFilter("equipped")}
        >
          Equipado
        </button>
        {GEAR_GROUPS.map((g) => {
          const count = itemsByType[g.type]?.length ?? 0;
          return (
            <button
              key={g.type}
              type="button"
              class={
                categoryFilter === g.type
                  ? "cpr-m3-filter-chip is-active"
                  : "cpr-m3-filter-chip"
              }
              onClick={() => setCategoryFilter(g.type)}
            >
              {g.label} ({count})
            </button>
          );
        })}
      </div>

      {visibleGroups.length === 0 ? (
        <div class="cpr-m3-empty">
          {query || categoryFilter !== "all"
            ? "No hay ítems que coincidan con el filtro actual."
            : "Tu inventario está vacío. Pulsa Añadir para importar del compendio o crear equipo."}
        </div>
      ) : (
        visibleGroups.map(({ group, list }) => (
          <section key={group.type} class="cpr-m3-section">
            <div class="cpr-m3-section-head">
              <h3 class="cpr-m3-eyebrow">
                {group.label} ({list.length})
              </h3>
              <button
                type="button"
                class="cpr-m3-btn cpr-m3-btn--ghost cpr-m3-btn--sm"
                onClick={() => void onCreateItem(group.type)}
              >
                <CprIcon name="plus" size={12} />
                <span>{group.label}</span>
              </button>
            </div>

            <div class="cpr-m3-list-card">
              {list.map((item) => {
                const sys = item.system as {
                  equipped?: "owned" | "carried" | "equipped";
                  amount?: number;
                  variety?: string;
                  favorite?: boolean;
                  price?: { market?: number };
                  installedItems?: { allowed?: boolean; list?: string[] };
                };
                const isStackable = STACKABLE_TYPES.has(group.type);
                const eqState = sys.equipped ?? "owned";
                const amount = typeof sys.amount === "number" ? sys.amount : 1;
                const canSplit = isStackable && amount > 1;
                const canManageInstalled = Boolean(sys.installedItems?.allowed);
                const installedCount = sys.installedItems?.list?.length ?? 0;

                return (
                  <div key={item.id} class="cpr-m3-list-row">
                    <div class="cpr-m3-row-main">
                      {item.img ? (
                        <div class="cpr-m3-thumb">
                          <img src={item.img} alt={item.name} />
                        </div>
                      ) : null}
                      <div class="cpr-m3-row-info">
                        <button
                          type="button"
                          class="cpr-m3-title-btn"
                          onClick={() => onOpenItem(item.id)}
                        >
                          {item.name}
                        </button>
                        <div class="cpr-m3-badges">
                          {group.type === "cpr-ammo" && sys.variety ? (
                            <span class="cpr-m3-badge cpr-m3-badge--secondary">
                              {sys.variety}
                            </span>
                          ) : null}
                          {!isStackable && amount > 1 ? (
                            <span class="cpr-m3-badge">×{amount}</span>
                          ) : null}
                          {installedCount > 0 ? (
                            <span class="cpr-m3-badge cpr-m3-badge--primary">
                              {installedCount} mej.
                            </span>
                          ) : null}
                          {typeof sys.price?.market === "number" ? (
                            <span class="cpr-m3-sub">{sys.price.market} eb</span>
                          ) : null}
                        </div>
                      </div>
                    </div>

                    <div class="cpr-m3-row-actions">
                      {isStackable ? (
                        <QtyControl
                          amount={amount}
                          onCommit={(next) => void onUpdateItem(item.id, { amount: next })}
                        />
                      ) : null}

                      {group.equippable ? (
                        <button
                          type="button"
                          class={
                            eqState === "equipped"
                              ? "cpr-m3-btn cpr-m3-btn--primary cpr-m3-btn--sm"
                              : eqState === "carried"
                                ? "cpr-m3-btn cpr-m3-btn--secondary cpr-m3-btn--sm"
                                : "cpr-m3-btn cpr-m3-btn--low cpr-m3-btn--sm"
                          }
                          title="Cambiar estado (Guardado / Llevado / Equipado)"
                          onClick={() => void onEquipItem(item.id, NEXT_EQUIP[eqState])}
                        >
                          <CprIcon name={eqState === "equipped" ? "check" : "equip"} size={12} />
                          <span>{EQUIP_LABELS[eqState]}</span>
                        </button>
                      ) : null}

                      {group.type === "cpr-drug" ? (
                        <button
                          type="button"
                          class="cpr-m3-btn cpr-m3-btn--tonal cpr-m3-btn--sm"
                          onClick={() => void onSnortDrug(item)}
                        >
                          <span>Consumir</span>
                        </button>
                      ) : null}

                      {canManageInstalled ? (
                        <button
                          type="button"
                          class={
                            installedCount > 0
                              ? "cpr-m3-icon-btn cpr-m3-icon-btn--active"
                              : "cpr-m3-icon-btn"
                          }
                          title="Gestionar mejoras instaladas"
                          aria-label={`Mejoras de ${item.name}`}
                          onClick={() => onManageInstalled(item.id)}
                        >
                          <CprIcon name="wrench" size={14} />
                        </button>
                      ) : null}

                      {canSplit ? (
                        <button
                          type="button"
                          class="cpr-m3-icon-btn"
                          title="Dividir pila a la mitad"
                          aria-label={`Dividir ${item.name}`}
                          onClick={() => void onSplitItem(item)}
                        >
                          <CprIcon name="copy" size={13} />
                        </button>
                      ) : null}

                      <button
                        type="button"
                        class={
                          sys.favorite
                            ? "cpr-m3-icon-btn cpr-m3-icon-btn--active"
                            : "cpr-m3-icon-btn"
                        }
                        title={sys.favorite ? "Quitar favorito" : "Marcar favorito"}
                        aria-label="Favorito"
                        onClick={() => void onToggleFavorite(item)}
                      >
                        <span>{sys.favorite ? "★" : "☆"}</span>
                      </button>

                      <button
                        type="button"
                        class="cpr-m3-icon-btn cpr-m3-icon-btn--danger"
                        title={`Eliminar ${item.name}`}
                        aria-label={`Eliminar ${item.name}`}
                        onClick={() => void onDeleteItem(item.id)}
                      >
                        <CprIcon name="trash" size={14} />
                      </button>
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
