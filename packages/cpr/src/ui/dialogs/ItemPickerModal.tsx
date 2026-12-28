import type { ClientModalProps } from "@rollforge/extension-api";
import { h, useCallback, useEffect, useMemo, useState } from "../../host";
import type { CprItemType } from "../../shared/datamodels";
import { CprIcon } from "../character/CprIcon";

const STACKABLE_TYPES: readonly CprItemType[] = [
  "cpr-ammo",
  "cpr-drug",
  "cpr-gear",
  "cpr-clothing",
];

const AMMO_PRESETS = [1, 10, 20, 50];

interface CatalogEntry {
  id: string;
  type: string;
  source: "compendium" | "world";
  name: string;
  img?: string;
  summary: string;
  defaultAmount?: number;
}

export interface ItemPickerModalProps {
  actorId: string;
  type: CprItemType;
  label: string;
  onImported: (name: string, amount?: number, stacked?: boolean) => Promise<void> | void;
  onCreateBlank: (name?: string, amount?: number) => Promise<void> | void;
}

export function ItemPickerModal({
  api,
  close,
  actorId,
  type,
  label,
  onImported,
  onCreateBlank,
}: ClientModalProps & ItemPickerModalProps) {
  const isStackable = STACKABLE_TYPES.includes(type);
  const [entries, setEntries] = useState<CatalogEntry[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [query, setQuery] = useState("");
  const [sourceFilter, setSourceFilter] = useState<"all" | "compendium" | "world">("all");
  const [quantity, setQuantity] = useState<number>(1);
  const [busyId, setBusyId] = useState<string | null>(null);

  const clampQty = (val: number): number =>
    Number.isFinite(val) ? Math.max(1, Math.min(9999, Math.floor(val))) : 1;

  const loadCatalog = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      if (api.rpc) {
        const res = (await api.rpc.call("cpr:listCatalog", { type })) as {
          items?: CatalogEntry[];
        };
        setEntries(res?.items ?? []);
      } else {
        // Fallback: read from local client cache if RPC is unavailable
        const compType = type.replace(/^cpr-/, "cpr-compendium-");
        const compDocs = api.documents.list(compType);
        const worldDocs = api.documents.list(type).filter((d) => !d.parentId);
        const list: CatalogEntry[] = [
          ...worldDocs.map((d) => ({
            id: d.id,
            type: d.type,
            source: "world" as const,
            name: d.name,
            ...(d.img ? { img: d.img } : {}),
            summary: "",
          })),
          ...compDocs.map((d) => ({
            id: d.id,
            type: d.type,
            source: "compendium" as const,
            name: d.name,
            ...(d.img ? { img: d.img } : {}),
            summary: "",
          })),
        ].sort((a, b) => a.name.localeCompare(b.name));
        setEntries(list);
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : "No se pudo cargar el catálogo.");
    } finally {
      setLoading(false);
    }
  }, [api, type]);

  useEffect(() => {
    void loadCatalog();
  }, [loadCatalog]);

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    return entries.filter((entry) => {
      if (sourceFilter !== "all" && entry.source !== sourceFilter) return false;
      if (q && !entry.name.toLowerCase().includes(q) && !entry.summary.toLowerCase().includes(q)) {
        return false;
      }
      return true;
    });
  }, [entries, query, sourceFilter]);

  const compCount = useMemo(
    () => entries.filter((e) => e.source === "compendium").length,
    [entries],
  );
  const worldCount = useMemo(
    () => entries.filter((e) => e.source === "world").length,
    [entries],
  );

  const handleImport = async (entry: CatalogEntry) => {
    setBusyId(entry.id);
    setError(null);
    const qty = isStackable ? clampQty(quantity) : undefined;
    try {
      let stacked = false;
      if (api.rpc) {
        const res = (await api.rpc.call("cpr:importItem", {
          actorId,
          sourceId: entry.id,
          targetType: type,
          ...(qty !== undefined ? { amount: qty } : {}),
        })) as { stacked?: boolean };
        stacked = Boolean(res?.stacked);
      } else {
        const src = api.documents.get(entry.id);
        if (!src) throw new Error("Ítem no encontrado.");
        const rawSys =
          src.system && typeof src.system === "object"
            ? (structuredClone(src.system) as Record<string, unknown>)
            : {};
        delete rawSys["folder"];
        if (qty !== undefined) {
          rawSys["amount"] = qty;
        }
        const suffix = Math.random().toString(36).slice(2, 10);
        await api.documents.create({
          id: `${type}-${suffix}`,
          type,
          name: src.name,
          parentId: actorId,
          ...(src.img ? { img: src.img } : {}),
          system: rawSys,
        });
      }
      await onImported(entry.name, qty, stacked);
      close();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Error al añadir el ítem.");
    } finally {
      setBusyId(null);
    }
  };

  const handleCreateNew = async () => {
    const trimmed = query.trim();
    const qty = isStackable ? clampQty(quantity) : undefined;
    setBusyId("__new__");
    setError(null);
    try {
      await onCreateBlank(trimmed || undefined, qty);
      close();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Error al crear el ítem.");
    } finally {
      setBusyId(null);
    }
  };

  return (
    <div class="cpr-m3-dialog">
      <div class="cpr-m3-stack">
        <div class="cpr-m3-search" style={{ maxWidth: "none" }}>
          <input
            type="search"
            class="cpr-m3-input"
            placeholder={`Buscar ${label.toLowerCase()} en el compendio o la partida…`}
            value={query}
            autoFocus
            onInput={(e) => setQuery((e.currentTarget as HTMLInputElement).value)}
          />
          {query ? (
            <button
              type="button"
              class="cpr-m3-icon-btn cpr-m3-icon-btn--xs cpr-m3-search-clear"
              aria-label="Limpiar búsqueda"
              onClick={() => setQuery("")}
            >
              <CprIcon name="xmark" size={14} />
            </button>
          ) : null}
        </div>

        <div class="cpr-m3-seg" role="tablist" aria-label="Origen de ítems">
          <button
            type="button"
            class={sourceFilter === "all" ? "cpr-m3-seg-btn is-active" : "cpr-m3-seg-btn"}
            onClick={() => setSourceFilter("all")}
          >
            Todos ({entries.length})
          </button>
          <button
            type="button"
            class={sourceFilter === "compendium" ? "cpr-m3-seg-btn is-active" : "cpr-m3-seg-btn"}
            onClick={() => setSourceFilter("compendium")}
          >
            Compendio ({compCount})
          </button>
          <button
            type="button"
            class={sourceFilter === "world" ? "cpr-m3-seg-btn is-active" : "cpr-m3-seg-btn"}
            onClick={() => setSourceFilter("world")}
          >
            Partida ({worldCount})
          </button>
        </div>

        {isStackable ? (
          <div class="cpr-m3-flex-wrap">
            <span class="cpr-m3-field-label">Cantidad</span>
            <div class="cpr-m3-stepper">
              <button
                type="button"
                class="cpr-m3-icon-btn"
                aria-label="Restar cantidad"
                disabled={quantity <= 1}
                onClick={() => setQuantity((q) => clampQty(q - 1))}
              >
                −
              </button>
              <input
                type="number"
                min={1}
                max={9999}
                class="cpr-m3-stepper-input"
                value={quantity}
                aria-label="Cantidad a añadir"
                onInput={(e) => {
                  const v = Number.parseInt((e.currentTarget as HTMLInputElement).value, 10);
                  if (Number.isFinite(v)) setQuantity(clampQty(v));
                }}
              />
              <button
                type="button"
                class="cpr-m3-icon-btn cpr-m3-icon-btn--tonal"
                aria-label="Sumar cantidad"
                onClick={() => setQuantity((q) => clampQty(q + 1))}
              >
                +
              </button>
            </div>
            {type === "cpr-ammo" ? (
              <div class="cpr-m3-flex-wrap" style={{ gap: "0.3rem" }}>
                {AMMO_PRESETS.map((preset) => (
                  <button
                    key={preset}
                    type="button"
                    class={
                      quantity === preset
                        ? "cpr-m3-btn cpr-m3-btn--primary cpr-m3-btn--sm"
                        : "cpr-m3-btn cpr-m3-btn--ghost cpr-m3-btn--sm"
                    }
                    style={{ minWidth: "38px", padding: "0 0.55rem" }}
                    onClick={() => setQuantity(preset)}
                  >
                    {preset}
                  </button>
                ))}
              </div>
            ) : null}
          </div>
        ) : null}
      </div>

      {error ? (
        <div class="cpr-m3-banner cpr-m3-banner--error" style={{ borderRadius: "var(--rf-r-sm)" }}>
          {error}
        </div>
      ) : null}

      <div class="cpr-m3-dialog-scroll">
        {loading ? (
          <div class="cpr-m3-empty">Cargando catálogo…</div>
        ) : filtered.length === 0 ? (
          <div class="cpr-m3-empty">
            {query.trim()
              ? `No se encontró "${query.trim()}" en el compendio ni en la partida.`
              : `No hay ítems de tipo "${label}" disponibles todavía.`}
          </div>
        ) : (
          filtered.map((entry) => (
            <div key={entry.id} class="cpr-m3-list-row">
              <div class="cpr-m3-row-main">
                {entry.img ? (
                  <div class="cpr-m3-thumb" style={{ width: "38px", height: "38px", flex: "0 0 38px" }}>
                    <img src={entry.img} alt={entry.name} />
                  </div>
                ) : null}
                <div class="cpr-m3-row-info">
                  <strong style={{ fontSize: "0.92rem" }}>{entry.name}</strong>
                  <div class="cpr-m3-badges">
                    <span
                      class={
                        entry.source === "compendium"
                          ? "cpr-m3-badge cpr-m3-badge--primary"
                          : "cpr-m3-badge cpr-m3-badge--secondary"
                      }
                    >
                      {entry.source === "compendium" ? "Compendio" : "Partida"}
                    </span>
                    {entry.summary ? (
                      <span class="cpr-m3-badge">{entry.summary}</span>
                    ) : null}
                  </div>
                </div>
              </div>
              <button
                type="button"
                class="cpr-m3-btn cpr-m3-btn--primary cpr-m3-btn--sm"
                disabled={busyId !== null}
                onClick={() => void handleImport(entry)}
              >
                <CprIcon name="plus" size={14} />
                <span>
                  {busyId === entry.id
                    ? "Añadiendo…"
                    : isStackable && quantity > 1
                      ? `Añadir (${quantity})`
                      : "Añadir"}
                </span>
              </button>
            </div>
          ))
        )}
      </div>

      <div class="cpr-m3-dialog-footer">
        <span style={{ fontSize: "0.78rem", color: "var(--rf-on-surface-variant)" }}>
          ¿No encuentras lo que buscas?
        </span>
        <div class="cpr-m3-flex-wrap">
          <button
            type="button"
            class="cpr-m3-btn cpr-m3-btn--tonal cpr-m3-btn--sm"
            disabled={busyId !== null}
            onClick={() => void handleCreateNew()}
          >
            <CprIcon name="plus" size={13} />
            <span>
              {query.trim() ? `Crear "${query.trim()}"` : "Crear nuevo desde cero"}
            </span>
          </button>
          <button
            type="button"
            class="cpr-m3-btn cpr-m3-btn--low cpr-m3-btn--sm"
            disabled={busyId !== null}
            onClick={close}
          >
            Cancelar
          </button>
        </div>
      </div>
    </div>
  );
}
