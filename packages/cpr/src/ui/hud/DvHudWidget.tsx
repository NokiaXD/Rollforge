import type { ClientSceneToken } from "@rollforge/extension-api";
import { getApi, h, useState } from "../../host";
import { CPR_DV_RANGE_BANDS, CPR_DV_TABLES, getDvBandIndex, getDvTable } from "../../shared/dvTables";

function readTokenDvTable(token: ClientSceneToken): string {
  const cprFlags = token.flags?.["cpr"];
  const raw = cprFlags?.["dvTable"];
  return typeof raw === "string" ? raw : "";
}

export function DvHudWidget({ token }: { token: ClientSceneToken }) {
  const api = getApi();
  const initialTable = readTokenDvTable(token);
  const [open, setOpen] = useState(false);
  const [selectedTable, setSelectedTable] = useState<string>(
    initialTable || (CPR_DV_TABLES[0]?.name ?? ""),
  );
  const [distanceInput, setDistanceInput] = useState<string>("12");
  const [saving, setSaving] = useState(false);

  const parsedDistance = Number(distanceInput);
  const activeBandIdx =
    distanceInput.trim() !== "" && Number.isFinite(parsedDistance)
      ? getDvBandIndex(parsedDistance)
      : -1;
  const activeTable = getDvTable(selectedTable);
  const activeDv = activeBandIdx >= 0 && activeTable ? activeTable.values[activeBandIdx] ?? null : null;
  const iconUrl = api.assets?.url("icons/hud/dv-icon.svg") ?? "";
  const assignedLabel = readTokenDvTable(token);

  async function handleTableChange(nextTable: string) {
    setSelectedTable(nextTable);
    const sceneId = api.context.sceneId;
    if (!sceneId || !api.rpc) return;
    setSaving(true);
    try {
      await api.rpc.call("cpr:setTokenDvTable", {
        sceneId,
        tokenId: token.id,
        dvTable: nextTable,
      });
    } catch (err) {
      api.ui.notify(err instanceof Error ? err.message : "No se pudo guardar la tabla DV.");
    } finally {
      setSaving(false);
    }
  }

  return (
    <div class="cpr-dv-hud">
      <button
        type="button"
        class={`cpr-dv-hud-btn${open ? " is-active" : ""}`}
        title={assignedLabel ? `Tabla DV (${assignedLabel})` : "Tabla de DV"}
        onClick={() => setOpen((v) => !v)}
      >
        {iconUrl ? (
          <img src={iconUrl} alt="DV" class="cpr-dv-hud-icon" />
        ) : (
          <span class="cpr-dv-hud-fallback">DV</span>
        )}
        <span class="cpr-dv-hud-label">{assignedLabel ? assignedLabel.replace(/^DV\s+/, "") : "DV"}</span>
      </button>

      {open && (
        <div class="cpr-dv-hud-popover cpr-root" onClick={(e) => e.stopPropagation()}>
          <div class="cpr-dv-hud-header">
            <span class="cpr-dv-hud-title">Tabla de DV</span>
            <button
              type="button"
              class="cpr-dv-hud-close"
              onClick={() => setOpen(false)}
              title="Cerrar"
            >
              ×
            </button>
          </div>

          <div class="cpr-dv-hud-controls">
            <select
              class="cpr-dv-hud-select"
              value={selectedTable}
              disabled={saving}
              onChange={(e) => handleTableChange((e.currentTarget as HTMLSelectElement).value)}
            >
              <option value="">(Sin tabla)</option>
              {CPR_DV_TABLES.map((t) => (
                <option key={t.name} value={t.name}>
                  {t.name}
                </option>
              ))}
            </select>

            <label class="cpr-dv-hud-dist">
              <span>Dist (m)</span>
              <input
                type="number"
                min="0"
                max="800"
                step="1"
                value={distanceInput}
                onInput={(e) => setDistanceInput((e.currentTarget as HTMLInputElement).value)}
              />
            </label>
          </div>

          {activeTable ? (
            <div class="cpr-dv-hud-grid">
              {CPR_DV_RANGE_BANDS.map((band, idx) => {
                const dv = activeTable.values[idx] ?? null;
                const isHit = idx === activeBandIdx;
                return (
                  <div
                    key={band.label}
                    class={`cpr-dv-hud-cell${isHit ? " is-hit" : ""}${dv === null ? " is-na" : ""}`}
                  >
                    <span class="cpr-dv-hud-range">{band.label}</span>
                    <strong class="cpr-dv-hud-val">{dv === null ? "N/A" : String(dv)}</strong>
                  </div>
                );
              })}
            </div>
          ) : (
            <div class="cpr-dv-hud-empty">Selecciona una tabla de arma para ver los DVs.</div>
          )}

          {activeTable && activeBandIdx >= 0 && (
            <div class="cpr-dv-hud-summary">
              <span>{activeTable.name}</span>
              <strong>{activeDv === null ? "Fuera de alcance" : `DV ${activeDv}`}</strong>
            </div>
          )}
        </div>
      )}
    </div>
  );
}
